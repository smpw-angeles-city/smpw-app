# SMPW checklist

Last updated 2026-12-13.

## Open

| # | Item | Status |
| --- | --- | --- |
| A1 | Test on a real Android phone (on-screen keyboard, sign-in, push) | In progress |
| A3 | Google Play: confirm account, release build, signing key, store listing | Open |
| A4 | Confirm app ID `dev.zealient.smpw` before the first store upload (cannot change after) | Open |
| A5 | Privacy notice and consent wording, reviewed against the Philippine Data Privacy Act of 2012. Since A16 volunteers are added for them and no longer tick the consent in the app: decide how consent is obtained (on paper with the S-73, or a notice at first sign-in) | Open |
| A6 | Update the README: "Not built yet" section (push and e-mail notifications are built); roles table says "Key person" instead of "Location Keyman" | Open |
| A7 | iOS app. Decided 2026-12-11: the user's own Apple Developer account (enrolled); builds on GitHub Actions macOS runners; the user creates the APNs key; API calls go native; first release to TestFlight. APNs key uploaded to Firebase (2026-12-11). Pushed and merged to main 2026-12-11 (app name now "SMPW Angeles City" on iOS and Android): `ios/` project with Firebase Messaging (FCM token, same backend path as Android), native API calls on iOS (CapacitorHttp in `js/store.js`), iOS sound in `backend/src/fcm.js` (needs an API deploy), workflow `.github/workflows/ios-testflight.yml`. First TestFlight upload succeeded 2026-12-11 (version 1.2.0, build 4; push entitlement = production). Build 5 (2026-12-12): logo icon and start-up screen, built with Xcode 27.2 (clears the ITMS-90725 SDK warning). Next: add internal testers in App Store Connect, install via TestFlight, test sign-in, API calls and push on an iPhone; deploy the API for the iOS notification sound | End of December |
| A8 | Distribution: TestFlight then unlisted App Store app; Play Store link | After A3 and A7 |
| A9 | Version 1.2.0 (includes 1.1.0): app version shown and reported (Volunteers > App), Under 18 flag, shift confirmation, official congregation list (number and e-mail for coordinators on Settings), On-site Training and SMPW Orientation questions (sign-up, profile, prompt) | Live 2026-12-08. Next: send testers https://smpw.zealient.dev/app/smpw-scheduler-1.2.0.apk, then check Volunteers > App shows "Android 1.2.0" |
| A10 | Sample locations (Tarlac, Capas, Concepcion, PSAU) still list old Tarlac congregation names; replace them with real SMPW locations and tick their congregations. Until then everyone's home location is New Clark City (open to all) | Open |
| A11 | Version 1.3.0: share buttons open the phone's share menu (Messenger, Viber, SMS) instead of WhatsApp; phone app layout phase 1 (bottom tab bar with More sheet, pop-ups as bottom sheets with buttons pinned at the bottom, folded form sections, 16px form text so iOS does not zoom, no zoom in the app). Live 2026-12-13: site and API deployed (API adds the iOS notification sound), TestFlight build 6, testers' APK https://smpw.zealient.dev/app/smpw-scheduler-1.3.0.apk. Next: test on iPhone and Android, check Volunteers > App shows 1.3.0 | Live |
| A12 | Phone layout phase 2: tables as cards (Volunteers, Directory, Reports), filters under one Filters button, collapsible dashboard lists, location cards and report sections, Schedule one day at a time | Open, after testing 1.3.0 |
| A13 | Version 1.3.1: e-mail links open the app instead of the browser. E-mails link to https://smpw.zealient.dev/open?to=<route>; iOS Universal Links (Team ID YDPPUZB2SP, Associated Domains), Android App Links (debug-key fingerprint in links/assetlinks.json; add the Play signing key for a store release), fallback page /open with an smpw:// "Open the app" button. Tested on the Android emulator with smpw:// (app closed and open). Live 2026-12-13: site, API and link files deployed (Google and Apple read them), testers' APK https://smpw.zealient.dev/app/smpw-scheduler-1.3.1.apk, TestFlight build 7. Next: tap an e-mail link on an iPhone and an Android phone with 1.3.1 | Live |
| A14 | Version 1.4.0 (asked by Andre): roles Circuit Overseer (CO) and Coordinator Assistant (coordinator access) and Location Keyman Assistant (Location Keyman access), stored as a title next to the role; Congregations page for coordinators (add, edit, rename, hide from sign-up, remove when empty, set the location; number and e-mail moved there from Settings). The live congregation list fills itself from the starting list and the stored numbers on first use. Saving a location now moves its volunteers to their new home location. Live 2026-12-13: site and API deployed, testers' APK https://smpw.zealient.dev/app/smpw-scheduler-1.4.0.apk, TestFlight build started. Next: Andre sets the CO and assistants in Volunteers, checks Congregations | Live |
| A15 | App Store review account appreview@zealient.dev signs in with a password (1.4.1; the only password account, list in `js/auth.js`; password set 2026-12-14). Beta App Review asked for access to all features (Guideline 2.1(a)), so from 1.4.2 that sign-in opens the sample-data demo (every role, fictional people, no live session) instead of live data, which would have exposed volunteers' personal data and let the reviewer message real people. 1.4.2 live 2026-12-14: site deployed, testers' APK https://smpw.zealient.dev/app/smpw-scheduler-1.4.2.apk. Next: TestFlight build, reply to Apple; remove the account and its password path after the App Store review (its live record u-app-reviewer is no longer used) | Open |
| A16 | No self sign-up: the first screen is sign-in for volunteers a coordinator or Location Keyman has already added (Volunteers > Add volunteer). An e-mail address nobody has added sees "Not added yet" after entering its code; the sign-up form and its API action are removed; a newly added volunteer is e-mailed that they can sign in. Needs a site and API deploy and new app builds | Not released |
| A17 | Add/Edit location: a search box above the congregation ticks (name, city or section), with a count of how many are selected; it stays in view while the list scrolls. Ticks on congregations hidden by the search are kept | Not released |
| A18 | Shift Keyman removed: no "Make Shift Keyman" button or tag, no line in the shared team message; its API action is gone. Reports on a duty are read by the writer, the Location Keyman and the coordinators; teammates see each other's first name and last initial only. Marks already stored on old shifts are ignored | Not released |

## Done

| # | Item |
| --- | --- |
| D1 | Site at https://smpw.zealient.dev and API at https://api.smpw.zealient.dev on AWS (Zealient account) |
| D2 | Sign-in by one-time e-mail code; SES out of the sandbox |
| D3 | First coordinator account (mac@zealient.dev) |
| D4 | Android app with push; reminder push received on the emulator |
| D5 | Special event locations, duty report categories, removing a location |
| D6 | Domain decided: smpw.zealient.dev stays (the app is the main entry point; the site is a fallback) |
| D7 | Key persons: they register themselves, then a coordinator makes them Coordinator or Location Keyman (no seed e-mails needed). Shift Keyman was picked per duty by a Location Keyman or Coordinator; removed in A18 |
| D8 | E-mail reminders and notifications (was A2): reminders at 18:00 Manila, new shifts, removals, cancellations, approval; sign-in codes and notifications from "SMPW Angeles City <SMPW_Angeles_City_No_Reply@zealient.dev>". Tested 2026-12-08: both arrived, not in spam |
