// Deletes the sign-in account (Cognito) that goes with an e-mail address, when a person is deleted.
// An address that never signed in has none, which is fine. Anything else that goes wrong is thrown, so the
// caller can say that the account is still there.
import { AdminDeleteUserCommand, CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';

export function createDeleteSignIn({ userPoolId, client = new CognitoIdentityProviderClient({}) }) {
  return async function deleteSignIn(email) {
    if (!userPoolId) throw new Error('USER_POOL_ID is not set');
    try {
      await client.send(new AdminDeleteUserCommand({ UserPoolId: userPoolId, Username: email }));
    } catch (e) {
      if (e?.name !== 'UserNotFoundException') throw e;
    }
  };
}
