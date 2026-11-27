# SMPW Angeles City scheduler

Volunteer scheduling for Special Metropolitan Public Witnessing (cart witnessing), Angeles City, Pampanga.

This is the concept build for coordinators and key persons to review. It runs entirely on GitHub Pages with sample data stored in each viewer's browser.

## What it does

- Sign-in (demo): pick any coordinator, key person or volunteer profile to see the app from their point of view.
- Volunteer sign-up: first name, middle initial, last name, Philippine mobile number, e-mail, congregation and data privacy consent (RA 10173). New sign-ups are "pending" until a key person approves them.
- Volunteer profile: S-73 application details from page 1 of the S-73-E (S-73 status, availability, serving as, and so on), filled in after sign-up.
- Key persons can also add approved volunteers directly.
- Schedule: weekly grid per location, colour-coded by staffing (full, staffed, needs more, empty).
    - Volunteers book and cancel their own shifts.
    - Key persons assign and remove volunteers, with a ✓ on people whose S-73 availability matches the shift.
    - Team list can be shared to WhatsApp or copied for group chats.
- Booking rules (Settings): home-location restriction, weekly shift limit, booking window, self-cancel cut-off.
    - Volunteers can self-book their congregation's location and New Clark City (open to TL3, TL4 and TL5).
    - No double-booking across locations; shift capacity and minimum team size per location.
- My Shifts: upcoming and past shifts, add to phone calendar (.ics with a 12-hour reminder), share.
- Notifications (in-app): assignment, removal, cancellation, approval, new sign-ups, next-day reminders.
- Locations: days, time slots, capacity, key persons, congregations, closed dates (closing a day cancels and notifies its bookings).
- Reports: monthly coverage per location, hours per publisher and congregation, CSV export, print.
- Directory: key persons, areas and committee from the SMPW key-person sheet.
- Data: export, import and reset (Settings, coordinators only).

## Data and privacy

- Sign-up records data privacy consent and when it was given, in line with the Data Privacy Act of 2012 (RA 10173).
- The S-73 has two parts. Only page 1 details needed for scheduling are collected, in the volunteer's profile.
- Date of birth, date of baptism and the service committee's evaluation (page 2) are deliberately not stored. They stay on the paper form handled by the elders and circuit overseer; the app only records that the S-73 was approved and when.
- In this concept build, all data lives in the viewer's browser (localStorage). Nothing is sent to a server.
- The real key-person, committee and congregation names from the key-person sheet are in `js/seed.js` and are visible to anyone who opens the public site. All volunteers are fictional.

## Running locally

Any static file server works, for example:

```
python -m http.server 8000
```

Then open http://localhost:8000.

## Publishing on GitHub Pages

1. Push this folder to `main` of `smpw-angeles-city/smpw-app`.
2. In the repository: Settings → Pages → Build and deployment → Source: "Deploy from a branch", Branch: `main`, folder `/ (root)`.
3. The site appears at https://smpw-angeles-city.github.io/smpw-app/ after a minute or two.

There is no build step. `.nojekyll` stops GitHub from processing the files.

## Code layout

- `index.html`: entry page.
- `css/styles.css`: all styles; brand colours at the top.
- `js/app.js`: app shell, navigation and route permissions.
- `js/router.js`: hash router (`#/schedule?loc=tdm&week=2026-11-23`).
- `js/store.js`: data layer. Views only call `store.*`, so this is the one file to replace when moving to a hosted backend.
- `js/seed.js`: locations, congregations, committee, default rules and sample data.
- `js/utils.js`: HTML escaping template, dates, modal, toast, CSV and calendar export.
- `js/views/`: one module per screen; `forms.js` holds the volunteer form, `shift.js` the shift dialog.

Roles:

| Role | Can do |
| --- | --- |
| Volunteer | Book/cancel own shifts, edit own profile and availability |
| Key person | Everything a volunteer can, plus manage volunteers, schedules, closed dates and reports for their locations |
| Coordinator | Everything, for all locations, plus roles, booking rules and data |

## Moving to production

The concept has no real sign-in and no shared data. Suggested next phase, keeping GitHub Pages for hosting:

- Firebase Authentication with e-mail link or phone (SMS) sign-in.
- Cloud Firestore for shared data, with security rules matching the roles above (key persons limited to their locations).
- Cloud Functions for e-mail/SMS/push notifications and shift reminders.
- Replace `js/store.js` with a Firestore-backed version exposing the same methods.
- Privacy notice and consent wording reviewed against the Philippine Data Privacy Act of 2012.
