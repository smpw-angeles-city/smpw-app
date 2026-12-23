// Sign-in with a one-time code sent by e-mail (Amazon Cognito, choice-based USER_AUTH flow with EMAIL_OTP).
// Talks to the Cognito public API directly, so the site needs no build step or SDK.
import { config } from './config.js';

const KEY = 'smpw-app-auth';
const dev = config.auth === 'dev';

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
}
function save(s) {
  session = s;
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch { /* storage unavailable: signed in for this page only */ }
}

// Accounts that sign in with a password instead of an e-mailed code: only the account Apple's reviewers
// use for TestFlight and App Store review, who cannot read our mailbox. The password is set on the
// Cognito user by hand (admin-set-user-password); nobody else has one. Signing in with it opens the
// sample-data demo instead of the live data, so reviewers can try every role without seeing real
// volunteers or messaging them; it never gets a live session.
const PASSWORD_ACCOUNTS = ['appreview@zealient.dev'];
const REVIEW_KEY = 'smpw-app-review-demo';
export const reviewDemo = () => {
  try { return localStorage.getItem(REVIEW_KEY) === '1'; } catch { return false; }
};
export function endReviewDemo() {
  try { localStorage.removeItem(REVIEW_KEY); } catch { /* nothing stored */ }
  signOut();
}

let session = load(); // { email, idToken, refreshToken, exp }
let pending = null; // { email, kind: 'signup' | 'signin', session }

const MESSAGES = {
  CodeMismatchException: 'That code is not correct. Please check the e-mail and try again.',
  ExpiredCodeException: 'That code has expired. Please request a new one.',
  NotAuthorizedException: 'That code can no longer be used. Please request a new one.',
  LimitExceededException: 'Too many attempts. Please wait a few minutes and try again.',
  TooManyRequestsException: 'Too many attempts. Please wait a few minutes and try again.',
  InvalidParameterException: 'Please enter a valid e-mail address.',
};

async function cognito(target, body) {
  let res;
  try {
    res = await fetch(`https://cognito-idp.${config.region}.amazonaws.com/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-amz-json-1.1', 'X-Amz-Target': `AWSCognitoIdentityProviderService.${target}` },
      body: JSON.stringify({ ClientId: config.userPoolClientId, ...body }),
    });
  } catch {
    throw new Error('Could not reach the sign-in service. Check your connection and try again.');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = String(json.__type || '').split('#').pop();
    const e = new Error(MESSAGES[code] || json.message || 'Sign-in failed. Please try again.');
    e.code = code;
    throw e;
  }
  return json;
}

const expiryOf = (jwt) => {
  try { return JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000; } catch { return 0; }
};
function accept(email, result, refreshToken) {
  save({ email, idToken: result.IdToken, refreshToken: result.RefreshToken || refreshToken, exp: expiryOf(result.IdToken) });
}

async function beginSignIn(email) {
  try {
    let r = await cognito('InitiateAuth', { AuthFlow: 'USER_AUTH', AuthParameters: { USERNAME: email, PREFERRED_CHALLENGE: 'EMAIL_OTP' } });
    if (r.ChallengeName !== 'EMAIL_OTP') {
      // The pool offered a choice of methods instead of sending the code straight away.
      r = await cognito('RespondToAuthChallenge', {
        ChallengeName: 'SELECT_CHALLENGE', Session: r.Session, ChallengeResponses: { USERNAME: email, ANSWER: 'EMAIL_OTP' },
      });
    }
    pending = { email, kind: 'signin', session: r.Session };
  } catch (e) {
    if (e.code !== 'UserNotConfirmedException') throw e;
    // They started signing up earlier but never entered the code.
    await cognito('ResendConfirmationCode', { Username: email });
    pending = { email, kind: 'signup' };
  }
}

export const signedIn = () => !!session;
export const email = () => session?.email || '';

// Sends a code to the address, creating the sign-in identity on first use. Returns 'password' when this
// address signs in with a password instead, and nothing is sent.
export async function start(address) {
  const addr = String(address || '').trim().toLowerCase();
  if (dev) {
    pending = { email: addr, kind: 'dev' };
    return 'code';
  }
  if (PASSWORD_ACCOUNTS.includes(addr)) {
    pending = { email: addr, kind: 'password' };
    return 'password';
  }
  try {
    const r = await cognito('SignUp', { Username: addr, UserAttributes: [{ Name: 'email', Value: addr }] });
    pending = { email: addr, kind: 'signup', session: r.Session };
  } catch (e) {
    if (e.code !== 'UsernameExistsException') throw e;
    await beginSignIn(addr);
  }
  return 'code';
}

// Returns true when signed in; false when a fresh code was sent and must be entered.
export async function confirm(code) {
  if (!pending) throw new Error('Please request a code first.');
  const { email: addr } = pending;
  const otp = String(code || '').trim();
  if (pending.kind === 'dev') {
    save({ email: addr, idToken: '', refreshToken: '', exp: Infinity });
  } else if (pending.kind === 'password') {
    let r;
    try {
      r = await cognito('InitiateAuth', {
        AuthFlow: 'USER_AUTH', AuthParameters: { USERNAME: addr, PREFERRED_CHALLENGE: 'PASSWORD', PASSWORD: String(code || '') },
      });
    } catch (e) {
      throw e.code === 'NotAuthorizedException' ? new Error('That password is not correct.') : e;
    }
    if (!r.AuthenticationResult) throw new Error('Sign-in could not be completed. Please try again.');
    localStorage.setItem(REVIEW_KEY, '1'); // the password was right: open the demo, keep no live session
  } else if (pending.kind === 'signup') {
    const c = await cognito('ConfirmSignUp', { Username: addr, ConfirmationCode: otp, ...(pending.session ? { Session: pending.session } : {}) });
    const r = c.Session ? await cognito('InitiateAuth', { AuthFlow: 'USER_AUTH', AuthParameters: { USERNAME: addr }, Session: c.Session }) : {};
    if (!r.AuthenticationResult) {
      await beginSignIn(addr);
      return false;
    }
    accept(addr, r.AuthenticationResult);
  } else {
    const r = await cognito('RespondToAuthChallenge', {
      ChallengeName: 'EMAIL_OTP', Session: pending.session, ChallengeResponses: { USERNAME: addr, EMAIL_OTP_CODE: otp },
    });
    if (!r.AuthenticationResult) throw new Error('Sign-in could not be completed. Please request a new code.');
    accept(addr, r.AuthenticationResult);
  }
  pending = null;
  return true;
}

// The Authorization header value for API calls, refreshed when close to expiry. Null when signed out.
// Throws when the refresh could not be made (no connection, or the sign-in service is busy): the person
// stays signed in and the call is retried later. Only a refusal of the session itself signs them out.
const SESSION_ENDED = ['NotAuthorizedException', 'UserNotFoundException'];
export async function token() {
  if (!session) return null;
  if (dev) return `Dev ${session.email}`;
  if (session.exp - Date.now() < 60e3) {
    try {
      const r = await cognito('InitiateAuth', { AuthFlow: 'REFRESH_TOKEN_AUTH', AuthParameters: { REFRESH_TOKEN: session.refreshToken } });
      accept(session.email, r.AuthenticationResult, session.refreshToken);
    } catch (e) {
      if (!SESSION_ENDED.includes(e.code)) throw e;
      save(null);
      return null;
    }
  }
  return `Bearer ${session.idToken}`;
}

export function signOut() {
  pending = null;
  save(null);
}
