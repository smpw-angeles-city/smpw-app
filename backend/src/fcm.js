// Sends push notifications through Firebase Cloud Messaging (HTTP v1), which delivers to Android directly
// and to iPhones through Apple. Needs a Firebase service-account key: { project_id, client_email, private_key }.
import { createSign } from 'node:crypto';

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

export function createFcm(loadKey, { title = 'SMPW Scheduler' } = {}) {
  let key = null;
  let access = { token: '', expires: 0 };

  async function accessToken() {
    if (access.token && Date.now() < access.expires - 60e3) return access.token;
    key ||= await loadKey();
    const now = Math.floor(Date.now() / 1000);
    const claim = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
      iss: key.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
    })}`;
    const assertion = `${claim}.${createSign('RSA-SHA256').update(claim).sign(key.private_key, 'base64url')}`;
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    });
    if (!res.ok) throw new Error(`FCM sign-in failed: ${res.status}`);
    const body = await res.json();
    access = { token: body.access_token, expires: Date.now() + body.expires_in * 1000 };
    return access.token;
  }

  // Resolves to the tokens Firebase says no longer exist (app removed, or the token was replaced).
  return async function push(tokens, { body, link = '' }) {
    const authorization = `Bearer ${await accessToken()}`;
    const gone = [];
    await Promise.all(tokens.map(async (token) => {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${key.project_id}/messages:send`, {
        method: 'POST',
        headers: { authorization, 'content-type': 'application/json' },
        body: JSON.stringify({ message: { token, notification: { title, body }, data: { link }, android: { priority: 'HIGH' }, apns: { payload: { aps: { sound: 'default' } } } } }),
      });
      if (res.status === 404) gone.push(token);
      else if (!res.ok) console.error('FCM send', res.status, (await res.text()).slice(0, 300));
    }));
    return gone;
  };
}
