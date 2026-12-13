// Loads the starting data into the live table: locations and the first people (at least one coordinator,
// who can then add everyone else from the app).
//
//   TABLE_NAME=smpw AWS_REGION=ap-southeast-1 npm run seed -- backend/seed/production.json
//
// Safe to run again: locations and people that already exist are left alone, so changes made in the app
// are never overwritten.
import { readFileSync } from 'node:fs';
import { createDynamoRepo } from '../src/dynamo-repo.js';
import { homeLocationFor, validTitle } from '../../js/shared/rules.js';

const file = process.argv[2];
if (!file || !process.env.TABLE_NAME) {
  console.error('Usage: TABLE_NAME=<table> npm run seed -- <file.json>   (see backend/seed/example.json)');
  process.exit(1);
}
const seed = JSON.parse(readFileSync(file, 'utf8'));
const people = (seed.people || []).map((p) => ({ ...p, email: String(p.email || '').trim().toLowerCase() }));
if (!people.some((p) => p.role === 'admin' && p.email)) {
  console.error('The file needs at least one person with "role": "admin" and an e-mail address, or nobody can manage the app.');
  process.exit(1);
}

const repo = createDynamoRepo({ tableName: process.env.TABLE_NAME });
const now = new Date().toISOString();
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

for (const l of seed.locations || []) {
  const id = l.id || slug(l.name);
  if (await repo.getLocation(id)) {
    console.log(`location ${id}: already exists, left alone`);
    continue;
  }
  await repo.putLocation({
    address: '', notes: '', active: true, days: [1, 2, 3, 4, 5, 6], capacity: 3, minPerShift: 2, keyPersons: [],
    slots: ['07:00-09:00', '09:00-11:00', '14:00-16:00', '16:00-18:00'], congregations: [], closures: [], ...l, id,
  });
  console.log(`location ${id}: added`);
}

const locations = await repo.listLocations();
for (const p of people) {
  const name = `${p.firstName} ${p.lastName}`.trim();
  if (!p.email) {
    console.log(`person ${name}: skipped, no e-mail address (add them in the app, or fill in the address and run again)`);
    continue;
  }
  if (await repo.getUserByEmail(p.email)) {
    console.log(`person ${name}: already exists, left alone`);
    continue;
  }
  const role = p.role || 'volunteer';
  const locationIds = (p.locationIds || []).filter((id) => locations.some((l) => l.id === id));
  const user = {
    id: `u-${slug(name)}-${Math.random().toString(36).slice(2, 8)}`, name, firstName: p.firstName, lastName: p.lastName,
    email: p.email, mobile: p.mobile || '', congregation: p.congregation || '', role, title: validTitle(role, p.title || ''), status: 'approved', locationIds,
    homeLocationId: p.congregation ? homeLocationFor(p.congregation, locations) : (role === 'keyman' ? locationIds[0] ?? null : null),
    source: 'seed', createdAt: now, approvedAt: now,
  };
  const r = await repo.putUser(user, '');
  console.log(`person ${name} (${role}): ${r.ok ? 'added' : 'NOT added, e-mail already in use'}`);
}
