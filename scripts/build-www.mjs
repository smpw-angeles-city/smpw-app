// Collects the files the phone app ships into www/, the folder Capacitor packages.
// The site has no build step; this is a copy, with js/config.js replaced by mobile/config.js.
import { cp, mkdir, rm } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const out = new URL('www/', root);

await rm(out, { recursive: true, force: true });
await mkdir(out);
for (const name of ['index.html', 'manifest.webmanifest', 'assets', 'css', 'js']) {
  await cp(new URL(name, root), new URL(name, out), { recursive: true });
}
await cp(new URL('mobile/config.js', root), new URL('js/config.js', out));
console.log('www/ is ready');
