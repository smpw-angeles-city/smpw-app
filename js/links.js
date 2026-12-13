// Links that open the phone app: e-mail buttons point to https://smpw.zealient.dev/open?to=<route>, which
// the phone gives to the installed app (iOS Universal Links, Android App Links), and the fallback page
// offers smpw://open?to=<route>. Either way the app shows that screen. In a browser this does nothing.
// See links/README.md.
const ROUTE = /^[a-z-]+(\?[\w=&%.-]*)?$/;

// Matched as text: older Android web views do not read the host of smpw:// addresses with new URL().
const OPEN = /^(?:https:\/\/[^/?#]+\/open|smpw:\/\/open)\/?(?:\?([^#]*))?(?:#.*)?$/;

function open(url) {
  const m = OPEN.exec(url || '');
  if (!m) return;
  const to = new URLSearchParams(m[1] || '').get('to') || '';
  location.hash = `#/${ROUTE.test(to) ? to : 'dashboard'}`;
}

export async function startLinks() {
  const app = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.App : null;
  if (!app) return;
  await app.addListener('appUrlOpen', ({ url }) => open(url));
  const launch = await app.getLaunchUrl(); // the link that started the app, if any
  if (launch?.url) open(launch.url);
}
