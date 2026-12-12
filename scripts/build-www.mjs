// Collects the files the phone app ships into www/, the folder Capacitor packages.
// The site has no build step; this is a copy, with js/config.js replaced by mobile/config.js.
// It also writes the version in js/version.js into the Android and iOS projects.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { VERSION } from '../js/version.js';

const root = new URL('../', import.meta.url);
const out = new URL('www/', root);

await rm(out, { recursive: true, force: true });
await mkdir(out);
for (const name of ['index.html', 'manifest.webmanifest', 'assets', 'css', 'js']) {
  await cp(new URL(name, root), new URL(name, out), { recursive: true });
}
await cp(new URL('mobile/config.js', root), new URL('js/config.js', out));

// In the app, pages do not zoom (pinch or double-tap), like any phone app. The website keeps zoom.
const indexFile = new URL('index.html', out);
const index = await readFile(indexFile, 'utf8');
const viewport = '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">';
if (!index.includes(viewport)) throw new Error('index.html: viewport meta tag not found');
await writeFile(indexFile, index.replace(viewport, viewport.replace('viewport-fit=cover', 'viewport-fit=cover, maximum-scale=1, user-scalable=no')));

const [major, minor, patch] = VERSION.split('.').map(Number);
const gradleFile = new URL('android/app/build.gradle', root);
const gradle = (await readFile(gradleFile, 'utf8'))
  .replace(/versionCode \d+/, `versionCode ${major * 10000 + minor * 100 + patch}`)
  .replace(/versionName "[^"]*"/, `versionName "${VERSION}"`);
await writeFile(gradleFile, gradle);

// iOS: the version people see. The build number (CURRENT_PROJECT_VERSION) is set by the CI build,
// because every TestFlight upload needs a new one.
const pbxFile = new URL('ios/App/App.xcodeproj/project.pbxproj', root);
const pbx = (await readFile(pbxFile, 'utf8')).replace(/MARKETING_VERSION = [^;]*;/g, `MARKETING_VERSION = ${VERSION};`);
await writeFile(pbxFile, pbx);
console.log(`www/ is ready (version ${VERSION})`);
