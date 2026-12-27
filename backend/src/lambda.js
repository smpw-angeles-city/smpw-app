// AWS Lambda entry point. Two callers:
// - API Gateway (HTTP API, payload format 2.0, Cognito JWT authorizer), which has already verified the
//   token's signature, issuer, audience and expiry;
// - the reminder schedule, which sends { task: 'reminders' }.
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { createService } from '../../js/shared/service.js';
import { createApi } from './api.js';
import { createDynamoRepo } from './dynamo-repo.js';
import { createFcm } from './fcm.js';
import { createSes } from './ses.js';
import { createDeleteSignIn } from './sign-ins.js';

const repo = createDynamoRepo({ tableName: process.env.TABLE_NAME });
// Push is on only when the Firebase key's parameter is configured; the key itself is read on first use.
const push = process.env.FCM_KEY_PARAMETER
  ? createFcm(async () => JSON.parse((await new SSMClient({}).send(
    new GetParameterCommand({ Name: process.env.FCM_KEY_PARAMETER, WithDecryption: true }))).Parameter.Value))
  : null;
// E-mail is on only when the sending address is configured.
const mail = process.env.SES_FROM ? createSes({ from: process.env.SES_FROM, siteUrl: process.env.SITE_URL }) : null;
// Who may delete a Coordinator. Empty when not configured: then nobody can.
const owners = (process.env.OWNER_EMAILS || '').split(',');
// Deleting a person also deletes their sign-in account. Without USER_POOL_ID deleting fails and says so.
const deleteSignIn = createDeleteSignIn({ userPoolId: process.env.USER_POOL_ID });
const handle = createApi(repo, { push, mail, owners, deleteSignIn });

const reply = (status, body) => ({
  statusCode: status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});

export async function handler(event) {
  if (event.task === 'reminders') return createService(repo, { push, mail }).sendReminders();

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
