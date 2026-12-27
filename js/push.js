// Push notifications in the phone app. In a browser this does nothing.
// The app is not bundled, so the plugin is reached through the object Capacitor puts on the page.
import { store } from './store.js';
import { config } from './config.js';

const TOKEN_KEY = 'smpw-app-push-token';
// config.push is false in an Android build made without the Firebase config, where asking the plugin to
// register would crash the app.
const plugin = () => (config.push !== false && window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.PushNotifications : null);
let listening = false;
let registeredFor = ''; // the person this phone's token was last reported for

async function listen(push) {
  if (listening) return;
  listening = true;
  await push.addListener('registration', async ({ value }) => {
    const me = store.current();
    if (!me || !value) return;
    localStorage.setItem(TOKEN_KEY, value);
    const r = await store.registerDevice(value, window.Capacitor.getPlatform());
    if (!r.ok) registeredFor = ''; // try again on the next refresh
  });
  await push.addListener('registrationError', (e) => console.error('push registration', e));
  // Arrived while the app is open: show the new message in the list and the badge.
  await push.addListener('pushNotificationReceived', () => store.sync());
  // Tapped: open the screen the message is about.
  await push.addListener('pushNotificationActionPerformed', ({ notification }) => {
    const link = notification?.data?.link;
    store.sync();
    location.hash = `#/${link || 'notifications'}`;
  });
}

async function register() {
  const push = plugin();
  const me = store.current();
  // The phone's own question about notifications waits until the person has agreed to the privacy notice.
  if (!push || !me || store.consentDue() || registeredFor === me.id) return;
  registeredFor = me.id; // one attempt per sign-in; cleared at sign-out
  try {
    await listen(push);
    let permission = await push.checkPermissions();
    if (permission.receive !== 'granted' && permission.receive !== 'denied') permission = await push.requestPermissions();
    if (permission.receive === 'granted') await push.register();
  } catch (e) {
    console.error('push', e);
  }
}

export function startPush() {
  if (!plugin()) return;
  store.beforeLogout = async () => {
    registeredFor = '';
    const token = localStorage.getItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
    if (token) await store.unregisterDevice(token);
  };
  store.subscribe(register);
  register();
}
