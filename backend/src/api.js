// The API in one function: who is calling (a verified e-mail address), which action, with what arguments.
// The Lambda handler and the local development server both call this.
import { createService } from '../../js/shared/service.js';

const ACTIONS = new Set(['sync', 'book', 'cancel', 'saveUser', 'setStatus', 'removeUser',
  'saveLocation', 'removeLocation', 'saveCongregation', 'removeCongregation', 'addClosure', 'addEvent', 'removeEvent', 'removeClosure', 'updateSettings', 'markAllRead', 'registerDevice', 'unregisterDevice', 'saveExperience', 'addReport', 'savePlacements', 'savePhoto', 'getPhoto',
  'confirmBooking', 'declineBooking', 'reportClient', 'saveTraining', 'giveConsent']);

export function createApi(repo, options) {
  const service = createService(repo, options);
  return async function handle({ email, action, args }) {
    if (!email) return { status: 401, body: { ok: false, error: 'Please sign in again.' } };
    if (!ACTIONS.has(action)) return { status: 404, body: { ok: false, error: 'Unknown action.' } };
    try {
      const actor = await repo.getUserByEmail(email);
      return { status: 200, body: await service[action]({ actor, email }, args && typeof args === 'object' ? args : {}) };
    } catch (e) {
      console.error(action, e);
      return { status: 500, body: { ok: false, error: 'Something went wrong. Please try again.' } };
    }
  };
}
