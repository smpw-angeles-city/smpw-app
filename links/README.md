# Links that open or install the app

Notification e-mails link to `https://smpw.zealient.dev/open?to=<route>` (for example `to=my-shifts`).

- With the app installed, the phone opens the app at that screen instead of the browser (iOS Universal Links, Android App Links). The app handles it in `js/links.js`.
- Otherwise the page `open.html` (served at `/open`) offers an "Open the app" button using the app's own `smpw://open?to=<route>` address, and on a computer a link to the website. "No app yet?" leads to `/get`.

The welcome e-mail, sent when someone is added, links to `https://smpw.zealient.dev/get` instead:

- An iPhone or iPad is sent to the App Store and an Android phone to Google Play. Two buttons lead to the same places. A computer is not redirected.
- The page leads to the two stores only, never to the website.
- The store links are in `STORES` at the top of `get.html`. While a link is empty, its button is grey, that phone is not redirected, and the page says "Coming soon".
- `/get` is not in the two `.well-known` files on purpose: it must open in the browser even when the app is installed.

The site serves these files; Terraform in `zealient.infra.aws/terraform/accounts/smpw` uploads them with their content types:

| File | Served at |
| --- | --- |
| `open.html` | `/open` |
| `get.html` | `/get` |
| `privacy.html` | `/privacy` (the privacy notice; App Store Connect links to it) |
| `apple-app-site-association.json` | `/.well-known/apple-app-site-association` |
| `assetlinks.json` | `/.well-known/assetlinks.json` |

- `apple-app-site-association.json` names the iOS app by Team ID and bundle ID (`YDPPUZB2SP.dev.zealient.smpw`).
- `assetlinks.json` lists the SHA-256 fingerprints of the Android signing keys. The current one is the debug key that signs the tester APKs. A Play Store release adds Google's app signing key (Play Console > App integrity).
