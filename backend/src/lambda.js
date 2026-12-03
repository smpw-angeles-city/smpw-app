// AWS Lambda entry point behind API Gateway (HTTP API, payload format 2.0, Cognito JWT authorizer).
// API Gateway has already verified the token's signature, issuer, audience and expiry.
import { createApi } from './api.js';
import { createDynamoRepo } from './dynamo-repo.js';

const handle = createApi(createDynamoRepo({ tableName: process.env.TABLE_NAME }));

const reply = (status, body) => ({
  statusCode: status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});

export async function handler(event) {
  const claims = event.requestContext?.authorizer?.jwt?.claims || {};
  // Only an ID token carries the e-mail address, and only a confirmed address identifies a person.
  const verified = claims.token_use === 'id' && String(claims.email_verified) === 'true';
  const email = verified ? String(claims.email || '').toLowerCase() : '';
  let args = {};
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : event.body;
    if (raw) args = JSON.parse(raw);
  } catch {
    return reply(400, { ok: false, error: 'Invalid request.' });
  }
  const r = await handle({ email, action: event.pathParameters?.action || '', args });
  return reply(r.status, r.body);
}
