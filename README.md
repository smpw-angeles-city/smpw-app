# SMPW Angeles City scheduler

Volunteer scheduling for Special Metropolitan Public Witnessing (cart witnessing), Angeles City, Pampanga.

The same code runs in two modes, chosen by `js/config.js`:

- Demo: sample data kept in each viewer's browser, no sign-in. This is what the repository serves as-is (for example on GitHub Pages), for coordinators and key persons to review.
- Live: real sign-in with a one-time code sent by e-mail, and one shared database on AWS. Not deployed yet; see "Deploying to AWS".

## What it does

- Sign-in: in the demo, pick any coordinator, key person or volunteer profile to see the app from their point of view. Live, enter an e-mail address and the code sent to it.
- Volunteers are added by a coordinator or Location Keyman (Volunteers > Add volunteer): name, Philippine mobile number, e-mail and congregation. There is no self sign-up: the sign-in page is only for people already added, and an e-mail address nobody has added is told to ask their Location Keyman or a coordinator. A volunteer added with an e-mail address is e-mailed that they can sign in.
- Volunteer profile: gender, serving as (Publisher, Regular Pioneer (RP), Elder, Ministerial Servant (MS)) and availability, filled in by the volunteer or the Location Keyman.
- Key persons can also add approved volunteers directly.
- Schedule: weekly grid per location, colour-coded by staffing (full, staffed, needs more, empty).
    - Key persons and coordinators assign and remove volunteers, with a ✓ on people whose availability matches the shift.
    - Volunteers see the schedule and can cancel their own shifts. They book for themselves only if a coordinator turns that on in Settings; it is off by default.
    - Team list can be shared through the phone's share menu (Messenger, Viber, SMS...) or copied for group chats.
- Booking rules (Settings): whether volunteers may book for themselves, restriction to their congregation's locations, weekly shift limit, booking window, self-cancel cut-off.
    - With self-booking on, volunteers can book their congregation's locations and New Clark City (open to TL3, TL4 and TL5).
    - No double-booking across locations; shift capacity and minimum team size per location.
- My Shifts: upcoming and past shifts, add to phone calendar (.ics with a 12-hour reminder), share.
- Notifications (in-app): assignment, removal, cancellation, approval, next-day reminders.
- Locations: days, time slots (a weekday can have its own), capacity, key persons, congregations, closed dates (closing a day cancels and notifies its bookings). Changing a location's days or times moves the shifts already booked to the new time and notifies the volunteers, or cancels them when there is no matching time.
- Congregations (coordinators): add, edit, rename and remove congregations, set each one's locations, number and e-mail, or hide one from the congregation list.
    - A congregation can be assigned to several locations. Its volunteers serve at every one of them, all the same: there is no main or home location. A congregation on no location belongs to the open-to-all location.
    - Renaming moves its people with it; a congregation people still belong to cannot be removed.
    - The list starts from `js/shared/congregations.js` the first time a database is used.
- Roles: Volunteer, Location Keyman and Coordinator. Titles within a role give the same access as the role: Location Keyman Assistant (a Location Keyman), Coordinator Assistant and Circuit Overseer (CO) (both coordinators). One exception: only the app owners (`OWNER_EMAILS` on the server, `owner_emails` in Terraform) can delete a Coordinator or change a Coordinator's role, status or e-mail.
- Reports: monthly coverage per location, hours per publisher and congregation, CSV export, print.
- Directory: each location with its key persons and their contact numbers.
- Data: export, import and reset of the sample data (Settings, coordinators only, demo only).

## Data and privacy

- Data privacy (RA 10173): after signing in, everyone who has not agreed to the current privacy notice sees the consent screen before any other screen or prompt (`js/views/consent.js`). The server records when they agreed and to which version of the notice; nobody can agree for someone else. Consent recorded at the old self sign-up does not count. Apps older than 1.8.1 do not ask and keep working.
- The notice is `links/privacy.html`. A small correction changes only its date. When it changes in an important way, raise `NOTICE_VERSION` in `js/shared/privacy.js` and the version at the top of the notice together: everyone is then asked again, without an app update.
- Deleting a person deletes their record, photo, shifts, reports, notifications, phone tokens and sign-in account. The sign-in account goes first: if that fails nothing is deleted, the app says so, and it can be tried again. Backups keep the data for 35 days. A sign-in account under an address the person used before is not found this way.
- Anyone who types an e-mail address on the sign-in page gets a sign-in account, also when nobody has added them. It gives access to nothing.
- The font (Inter, SIL Open Font License, `assets/fonts/`) comes with the site and the apps; nothing is fetched from Google Fonts.
- The S-73 application itself is not collected. It stays on the paper form handled by the elders and circuit overseer; the app only records that it was approved and when.
- Other volunteers see only a person's first name and last initial, and only on shifts they can see. Contact details, availability and notes are sent only to coordinators and to the key persons of that person's location. The server applies this, not the screens.
- Key persons' names and mobile numbers are shown to every signed-in volunteer, in the directory.
- In the demo, all data lives in the viewer's browser (localStorage) and nothing is sent to a server. Every person in the sample data is fictional.
- The real key-person and coordinator names are loaded into the live database from `backend/seed/production.json`, which is not committed. They were in `js/seed.js` in the first two commits, so they remain in the public git history.

## Running locally

Needs Node.js 22 or later. `npm install` once, then:

- `npm run dev`: the site in live mode at http://localhost:8000, with the real server code over sample data in `backend/.data/`. Sign-in is faked: enter any sample address (shown on the sign-in page) and any code. Add `-- --reset` to start from fresh sample data.
- `npm test`: the rules and permissions, against in-memory storage. Set `DYNAMO_ENDPOINT` to run the same tests against DynamoDB as well, for example DynamoDB Local in Docker:

```
docker run -d -p 8001:8000 amazon/dynamodb-local
DYNAMO_ENDPOINT=http://localhost:8001 npm test
```

- Demo mode needs no install: any static file server works, for example `python -m http.server 8002`, then open http://localhost:8002.

## Deploying to AWS

Deployed to the Zealient AWS account (CLI profile `zealient`, region ap-southeast-1) at https://smpw.zealient.dev. That address is temporary while the app is under construction.

The Terraform configuration is in the Zealient infrastructure repository, `zealient.infra.aws`, under `terraform/accounts/smpw`. It reads the site files and the built API function from a checkout of this repository (`app_path` in its `terraform.tfvars`). It creates:

- An S3 bucket for the site files and a CloudFront distribution in front of it.
- A certificate and DNS records for the custom domain, in a Route 53 zone in the same account.
- A Cognito user pool for the e-mailed sign-in code, sending through Amazon SES.
- An API Gateway HTTP API that checks the sign-in token, and one Lambda function (`backend/src/lambda.js`). The API has its own address, `api.<domain_name>` (https://api.smpw.zealient.dev), which the site and the phone apps both call.
- One DynamoDB table with point-in-time recovery.

To release a change:

```
npm run build:api
cd <zealient.infra.aws>/terraform/accounts/smpw
terraform plan -out release.tfplan
terraform apply release.tfplan
```

Terraform uploads the site and writes the live `js/config.js`. Open pages pick up a new version within about five minutes.

Things to know:

- Settings are in that folder's `terraform.tfvars` (not committed; `terraform.tfvars.example` shows the shape). To change the domain, edit `domain_name` there and apply: the certificates, the DNS records and the API's address are replaced.
- The Terraform state is in the Zealient state bucket, like the other stacks in that repository.
- The API accepts browser calls only from the site and from `https://localhost` (the Android app's pages). API Gateway does not accept the iOS app's `capacitor://localhost` as an origin, so the iOS app has to make its calls natively.
- SES in this account is in the AWS sandbox: sign-in codes are delivered only to addresses on a domain or address verified in SES (currently `zealient.dev`). Volunteers with other addresses cannot sign in until AWS grants production access.
- People are loaded with `AWS_PROFILE=zealient AWS_REGION=ap-southeast-1 TABLE_NAME=smpw npm run seed -- backend/seed/production.json`. It skips anyone without an e-mail address and anyone already loaded.

## Phone app (Android)

The phone app is the same screens packaged with Capacitor; it always uses the live sign-in and API (`mobile/config.js`). App ID `dev.zealient.smpw`, name "SMPW Scheduler" (`capacitor.config.json`).

- `npm run android:sync` copies the site into `www/` and updates the Android project in `android/`. Run it after any change to the screens.
- Build with JDK 21 (Java 25 is too new for the Android build) and the Android SDK:

```
export JAVA_HOME="/c/Program Files/Android/openjdk/jdk-21.0.8" ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"
cd android && ./gradlew assembleDebug
```

- The debug app is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

### Google Play release

Google Play takes a signed bundle (`.aab`). It is signed with the upload key, which stays outside this repository together with its passwords. Google signs what phones receive with its own app signing key.

Once, in PowerShell (keytool asks for a password and your name; keep a copy of the key and the password somewhere safe):

```
mkdir $HOME\.smpw
& "C:\Program Files\Android\openjdk\jdk-21.0.8\bin\keytool.exe" -genkeypair -keystore $HOME\.smpw\smpw-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
notepad $HOME\.smpw\android-signing.properties
```

The file `android-signing.properties` has four lines. Use `/` in the path, and write a `\` in a password as `\\`. Both passwords are the one typed above:

```
storeFile=C:/Users/<you>/.smpw/smpw-upload.jks
storePassword=
keyAlias=upload
keyPassword=
```

For each release:

- Raise the version in `js/version.js`: Google Play refuses a version code it already has.
- Run `npm run android:sync`, then `cd android && ./gradlew bundleRelease`. The build stops with the reason when the signing file, the key or `google-services.json` is missing.
- Upload `android/app/build/outputs/bundle/release/app-release.aab`.

To keep the signing file elsewhere, name it in the environment variable `SMPW_SIGNING_FILE`.

E-mail links open the Play version only after the SHA-256 fingerprint of Google's app signing key (Play Console, Play app signing page) is added to `links/assetlinks.json` and the site is deployed. The debug fingerprint stays for the testers' APK. A phone with the testers' APK must uninstall it before installing from Google Play, because the two are signed with different keys.

## Code layout

- `index.html`, `css/styles.css`: entry page and styles; brand colours at the top of the stylesheet.
- `js/config.js`: demo or live. Terraform generates the live copy.
- `js/app.js`, `js/router.js`: app shell, navigation, route permissions, hash router (`#/schedule?loc=tdm&week=2026-11-23`).
- `js/store.js`: what the views read and call. Reads come from the last snapshot the backend sent; changes go to the backend.
- `js/auth.js`: sign-in with an e-mailed code, calling Cognito directly.
- `js/shared/`: code that runs in both the browser and the server.
    - `service.js`: every action, with its permission checks.
    - `rules.js`: booking and visibility rules.
    - `dates.js`: dates and times, always Asia/Manila.
    - `privacy.js`: the version of the privacy notice people agree to.
    - `memory-repo.js`: storage over a plain object (demo, local server, tests).
- `js/demo-backend.js`, `js/seed.js`: the demo's storage and sample data.
- `js/utils.js`: HTML escaping template, modal, toast, CSV and calendar export.
- `js/views/`: one module per screen; `forms.js` holds the volunteer form, `shift.js` the shift dialog.
- `backend/src/`: `lambda.js` (entry point), `api.js` (who is calling, which action), `dynamo-repo.js` (storage over DynamoDB; the table layout is described at the top), `sign-ins.js` (deletes a person's sign-in account).
- `backend/dev-server.mjs`: the local server. `backend/scripts/seed.mjs`: loads starting data into the live table.
- `test/`: tests.

Roles:

| Role | Can do |
| --- | --- |
| Volunteer | Book/cancel own shifts, edit own profile and availability |
| Key person | Everything a volunteer can, plus manage volunteers, schedules, closed dates and reports for their locations |
| Coordinator | Everything, for all locations, plus roles, booking rules and data |

## Not built yet

- Notifications outside the app (e-mail, SMS or push), including shift reminders. Reminders currently appear in the app the next time the volunteer opens it.
- Consent for volunteers who never sign in, and a parent's or guardian's consent for volunteers under 18 (checklist A5).
