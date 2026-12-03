# SMPW Angeles City scheduler

Volunteer scheduling for Special Metropolitan Public Witnessing (cart witnessing), Angeles City, Pampanga.

The same code runs in two modes, chosen by `js/config.js`:

- Demo: sample data kept in each viewer's browser, no sign-in. This is what the repository serves as-is (for example on GitHub Pages), for coordinators and key persons to review.
- Live: real sign-in with a one-time code sent by e-mail, and one shared database on AWS. Not deployed yet; see "Deploying to AWS".

## What it does

- Sign-in: in the demo, pick any coordinator, key person or volunteer profile to see the app from their point of view. Live, enter an e-mail address and the code sent to it.
- Volunteer sign-up: first name, last name, Philippine mobile number, e-mail, congregation and data privacy consent (RA 10173). New sign-ups are "pending" until a key person approves them.
- Volunteer profile: gender, serving as (Publisher, Regular Pioneer (RP), Elder) and availability, filled in after sign-up.
- Key persons can also add approved volunteers directly.
- Schedule: weekly grid per location, colour-coded by staffing (full, staffed, needs more, empty).
    - Key persons and coordinators assign and remove volunteers, with a ✓ on people whose availability matches the shift.
    - Volunteers see the schedule and can cancel their own shifts. They book for themselves only if a coordinator turns that on in Settings; it is off by default.
    - Team list can be shared to WhatsApp or copied for group chats.
- Booking rules (Settings): whether volunteers may book for themselves, home-location restriction, weekly shift limit, booking window, self-cancel cut-off.
    - With self-booking on, volunteers can book their congregation's location and New Clark City (open to TL3, TL4 and TL5).
    - No double-booking across locations; shift capacity and minimum team size per location.
- My Shifts: upcoming and past shifts, add to phone calendar (.ics with a 12-hour reminder), share.
- Notifications (in-app): assignment, removal, cancellation, approval, new sign-ups, next-day reminders.
- Locations: days, time slots, capacity, key persons, congregations, closed dates (closing a day cancels and notifies its bookings).
- Reports: monthly coverage per location, hours per publisher and congregation, CSV export, print.
- Directory: each location with its key persons and their contact numbers.
- Data: export, import and reset of the sample data (Settings, coordinators only, demo only).

## Data and privacy

- Sign-up records data privacy consent and when it was given, in line with the Data Privacy Act of 2012 (RA 10173).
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

Not done yet. `infra/` is a Terraform configuration that has been validated but never applied. It creates:

- An S3 bucket for the site files and a CloudFront distribution in front of it. CloudFront also forwards `/api/*` to the API, so the browser uses one address.
- A Cognito user pool for the e-mailed sign-in code, sending through Amazon SES.
- An API Gateway HTTP API that checks the sign-in token, and one Lambda function (`backend/src/lambda.js`).
- One DynamoDB table with point-in-time recovery.

Steps, once an AWS account is chosen:

1. Copy `infra/example.tfvars` to `infra/terraform.tfvars` and fill in the sender address.
2. `npm run build:api`, then `terraform init` and `terraform apply` in `infra/`. Terraform uploads the site and writes the live `js/config.js`.
3. Verify the sender in SES (click the e-mailed link, or add the DNS records for a domain), and ask AWS to move SES out of its sandbox. Until then codes are delivered only to addresses verified in SES.
4. Put the coordinators' and key persons' e-mail addresses in `backend/seed/production.json`, then `TABLE_NAME=smpw AWS_REGION=ap-southeast-1 npm run seed -- backend/seed/production.json`. At least one coordinator needs an address; they can add everyone else from the app.

Later changes are the same `npm run build:api` and `terraform apply`. Open pages pick up a new version within about five minutes.

Not yet tested against real AWS: the Cognito calls in `js/auth.js` (written from the AWS documentation), and the Terraform apply itself.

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
    - `memory-repo.js`: storage over a plain object (demo, local server, tests).
- `js/demo-backend.js`, `js/seed.js`: the demo's storage and sample data.
- `js/utils.js`: HTML escaping template, modal, toast, CSV and calendar export.
- `js/views/`: one module per screen; `forms.js` holds the volunteer form, `shift.js` the shift dialog.
- `backend/src/`: `lambda.js` (entry point), `api.js` (who is calling, which action), `dynamo-repo.js` (storage over DynamoDB; the table layout is described at the top).
- `backend/dev-server.mjs`: the local server. `backend/scripts/seed.mjs`: loads starting data into the live table.
- `infra/`: Terraform. `test/`: tests.

Roles:

| Role | Can do |
| --- | --- |
| Volunteer | Book/cancel own shifts, edit own profile and availability |
| Key person | Everything a volunteer can, plus manage volunteers, schedules, closed dates and reports for their locations |
| Coordinator | Everything, for all locations, plus roles, booking rules and data |

## Not built yet

- Notifications outside the app (e-mail, SMS or push), including shift reminders. Reminders currently appear in the app the next time the volunteer opens it.
- A privacy notice and consent wording reviewed against the Philippine Data Privacy Act of 2012.
