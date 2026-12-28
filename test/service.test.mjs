// Runs the service against the in-memory storage, and against DynamoDB as well when DYNAMO_ENDPOINT is set
// (e.g. DynamoDB Local in Docker: docker run -p 8001:8000 amazon/dynamodb-local).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRepo } from '../js/shared/memory-repo.js';
import { createService } from '../js/shared/service.js';
import { addDaysISO, dayOfWeek, slotStartMs, todayManila } from '../js/shared/dates.js';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createApi } from '../backend/src/api.js';
import { renderMail } from '../backend/src/ses.js';
import { createDeleteSignIn } from '../backend/src/sign-ins.js';
import { NOTICE_VERSION, hasAgreed } from '../js/shared/privacy.js';

// Two congregations from the official list, standing in for the two home locations' congregations.
const MOLAVE = 'Belen Homesite - Angeles City PAM';
const BAYAN = 'South Maimpis - San Fernando City PAM';
const SLOT = '09:00-11:00';
const NOW = Date.parse('2026-12-07T00:00:00Z'); // Monday 08:00 in Manila
const TODAY = todayManila(NOW);
const NEXT = addDaysISO(TODAY, 2);

async function memory() {
  const db = { settings: null, committee: [], locations: [], users: [], bookings: [], notifications: [] };
  return createMemoryRepo(() => db);
}

async function dynamo() {
  const { DynamoDBClient, CreateTableCommand } = await import('@aws-sdk/client-dynamodb');
  const { createDynamoRepo } = await import('../backend/src/dynamo-repo.js');
  const client = new DynamoDBClient({
    endpoint: process.env.DYNAMO_ENDPOINT, region: 'local', credentials: { accessKeyId: 'x', secretAccessKey: 'x' },
  });
  const tableName = `smpw-test-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await client.send(new CreateTableCommand({
    TableName: tableName, BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: ['pk', 'sk', 'gsi1pk', 'gsi1sk'].map((AttributeName) => ({ AttributeName, AttributeType: 'S' })),
    KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }],
    GlobalSecondaryIndexes: [{
      IndexName: 'gsi1', Projection: { ProjectionType: 'ALL' },
      KeySchema: [{ AttributeName: 'gsi1pk', KeyType: 'HASH' }, { AttributeName: 'gsi1sk', KeyType: 'RANGE' }],
    }],
  }));
  return createDynamoRepo({ tableName, client });
}

const person = (id, extra = {}) => ({
  id, firstName: id, lastName: 'Santos', name: `${id} Santos`, email: `${id}@example.com`, mobile: '0917 000 0000',
  role: 'volunteer', status: 'approved', congregation: MOLAVE, homeLocationId: 'tdm', locationIds: [], notes: 'private note', ...extra,
});

async function world(makeRepo, { selfBooking = true, push = null, mail = null, deleteSignIn = null, owners = [] } = {}) {
  const repo = await makeRepo();
  let now = NOW;
  const svc = createService(repo, { clock: () => now, push, mail, deleteSignIn, owners });
  const days = [0, 1, 2, 3, 4, 5, 6];
  const loc = (id, extra = {}) => ({ id, name: id.toUpperCase(), days, slots: ['07:00-09:00', SLOT, '10:00-12:00'], capacity: 2, minPerShift: 2, congregations: [], keyPersons: [], closures: [], active: true, ...extra });
  await repo.putSettings({ selfBooking });
  await repo.putLocation(loc('tdm', { congregations: [MOLAVE] }));
  await repo.putLocation(loc('cpm', { congregations: [BAYAN] }));
  await repo.putLocation(loc('ncc', { openToAll: true }));
  const people = {
    admin: person('admin', { role: 'admin', congregation: '', homeLocationId: null }),
    key: person('key', { role: 'keyman', congregation: '', homeLocationId: 'tdm', locationIds: ['tdm'] }),
    ana: person('ana'), ben: person('ben'), cora: person('cora'),
    dan: person('dan', { congregation: BAYAN, homeLocationId: 'cpm' }),
    pat: person('pat', { status: 'pending' }),
  };
  for (const u of Object.values(people)) assert.deepEqual(await repo.putUser(u, ''), { ok: true });
  const as = async (id) => ({ actor: await repo.getUser(id), email: `${id}@example.com` });
  return { repo, svc, as, setNow: (t) => { now = t; } };
}

const backends = [['memory', memory]];
if (process.env.DYNAMO_ENDPOINT) backends.push(['dynamodb', dynamo]);

for (const [name, makeRepo] of backends) {
  test(`${name}: only the owners can delete or demote a Coordinator`, async () => {
    const { repo, as } = await world(makeRepo);
    const svc = createService(repo, { clock: () => NOW, owners: ['Owner@example.com'] });
    const base = { role: 'admin', congregation: '', homeLocationId: null };
    for (const u of [person('helper', { ...base, title: 'assistant' }), person('owner', { ...base, title: 'assistant' })]) await repo.putUser(u, '');
    const edit = async (who, changes) => svc.saveUser(await as(who), { user: { id: 'admin', firstName: 'admin', lastName: 'Santos', ...changes } });

    assert.match((await svc.removeUser(await as('helper'), { userId: 'admin' })).error, /app owners/);
    assert.match((await svc.removeUser(await as('helper'), { userId: 'owner' })).error, /app owners/, 'nor an owner');
    for (const changes of [{ role: 'volunteer', congregation: MOLAVE }, { title: 'assistant' }, { status: 'inactive' }, { email: 'x@example.com' }]) {
      assert.match((await edit('helper', changes)).error, /app owners/, JSON.stringify(changes));
    }
    assert.match((await svc.setStatus(await as('helper'), { userId: 'admin', status: 'inactive' })).error, /app owners/);
    assert.equal((await edit('helper', { role: 'admin', title: '', status: 'approved', mobile: '0918 000 0000' })).ok, true, 'other details may be edited');
    assert.match((await svc.saveUser(await as('helper'), { user: { id: 'ana', firstName: 'ana', lastName: 'Santos', email: 'owner@example.com' } })).error, /reserved|already uses/);
    assert.equal((await svc.sync(await as('helper'))).users.find((u) => u.id === 'admin').locked, true);
    assert.equal((await svc.sync(await as('owner'))).users.find((u) => u.id === 'admin').locked, undefined);
    assert.equal((await svc.removeUser(await as('helper'), { userId: 'ana' })).ok, true, 'volunteers may still be deleted');
    assert.equal((await svc.removeUser(await as('owner'), { userId: 'admin' })).ok, true);
  });

  test(`${name}: booking rules`, async () => {
    const { svc, as } = await world(makeRepo);
    const shift = { locationId: 'tdm', date: NEXT, slot: SLOT };
    assert.equal(dayOfWeek(NEXT), 3);

    assert.equal((await svc.book(await as('ana'), { ...shift, userId: 'ana' })).ok, true);
    assert.match((await svc.book(await as('ana'), { ...shift, userId: 'ana' })).error, /already on this shift/);
    assert.match((await svc.book(await as('ana'), { ...shift, slot: '10:00-12:00', userId: 'ana' })).error, /already has a shift/);
    assert.match((await svc.book(await as('ana'), { ...shift, userId: 'ben' })).error, /Only the Location Keyman/);
    assert.match((await svc.book(await as('dan'), { ...shift, userId: 'dan' })).error, /other congregations/);
    assert.match((await svc.book(await as('pat'), { ...shift, userId: 'pat' })).error, /not yet approved/);
    assert.equal((await svc.book(await as('dan'), { ...shift, locationId: 'ncc', userId: 'dan' })).ok, true, 'open-to-all location');
    assert.equal((await svc.book(await as('key'), { ...shift, userId: 'ben' })).ok, true, 'key person assigns');
    assert.match((await svc.book(await as('cora'), { ...shift, userId: 'cora' })).error, /full/);
    assert.match((await svc.book(await as('ana'), { ...shift, date: addDaysISO(TODAY, 90), userId: 'ana' })).error, /days ahead/);
    assert.match((await svc.book(await as('ana'), { ...shift, date: addDaysISO(TODAY, -1), userId: 'ana' })).error, /already started/);

    const ben = await svc.sync(await as('ben'));
    assert.ok(ben.notifications.some((n) => /key Santos assigned you/.test(n.text) && !n.read));
    assert.equal((await svc.markAllRead(await as('ben'))).ok, true);
    assert.ok((await svc.sync(await as('ben'))).notifications.every((n) => n.read));
  });

  test(`${name}: by default only key persons schedule, and everyone gets their contact numbers`, async () => {
    const { svc, as } = await world(makeRepo, { selfBooking: false });
    const shift = { locationId: 'tdm', date: NEXT, slot: SLOT };
    assert.match((await svc.book(await as('ana'), { ...shift, userId: 'ana' })).error, /arranged by your Location Keyman/);
    assert.equal((await svc.book(await as('key'), { ...shift, userId: 'ana' })).ok, true);
    assert.equal((await svc.book(await as('key'), { ...shift, userId: 'key' })).ok, true, 'a key person may book themselves');
    const ana = await svc.sync(await as('ana'));
    assert.equal(ana.settings.selfBooking, false);
    assert.deepEqual(ana.locations.find((l) => l.id === 'tdm').contacts, [{ name: 'key Santos', mobile: '0917 000 0000' }]);
    assert.deepEqual(ana.locations.find((l) => l.id === 'ncc').contacts, []);
    const r = await svc.saveUser(await as('ana'), { user: { id: 'ana', firstName: 'ana', lastName: 'Santos', congregation: MOLAVE, servingAs: ['Elder', 'Bethel family member'], languages: 'x' } });
    assert.deepEqual([r.user.servingAs, r.user.languages], [['Elder'], undefined], 'only the listed ways of serving; removed fields are not stored');
  });

  test(`${name}: capacity holds when two people book the last place at once`, async () => {
    const { svc, as, repo } = await world(makeRepo);
    const shift = { locationId: 'tdm', date: NEXT, slot: SLOT };
    await svc.book(await as('ana'), { ...shift, userId: 'ana' });
    const results = await Promise.all([
      svc.book(await as('ben'), { ...shift, userId: 'ben' }), svc.book(await as('cora'), { ...shift, userId: 'cora' }),
    ]);
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal((await repo.listBookings(NEXT, NEXT)).length, 2);
  });

  test(`${name}: cancelling`, async () => {
    const { svc, as, setNow } = await world(makeRepo);
    const shift = { locationId: 'tdm', date: NEXT, slot: SLOT };
    const { booking } = await svc.book(await as('ana'), { ...shift, userId: 'ana' });
    assert.match((await svc.cancel(await as('ben'), { id: booking.id })).error, /cannot cancel/);
    setNow(slotStartMs(NEXT, SLOT) - 3600e3);
    assert.match((await svc.cancel(await as('ana'), { id: booking.id })).error, /within 12 hours/);
    assert.equal((await svc.cancel(await as('key'), { id: booking.id })).ok, true, 'key person may still remove');
    assert.match((await svc.cancel(await as('key'), { id: booking.id })).error, /not found/);
    setNow(NOW);
    assert.equal((await svc.book(await as('ana'), { ...shift, userId: 'ana' })).ok, true, 'the place is free again');
    assert.equal((await svc.book(await as('ben'), { ...shift, userId: 'ben' })).ok, true);
  });

  test(`${name}: each person sees only what they should`, async () => {
    const { svc, as } = await world(makeRepo);
    const shift = { locationId: 'tdm', date: NEXT, slot: SLOT };
    await svc.book(await as('ana'), { ...shift, userId: 'ana' });
    await svc.book(await as('dan'), { locationId: 'cpm', date: NEXT, slot: SLOT, userId: 'dan' });

    const ben = await svc.sync(await as('ben'));
    assert.equal(ben.me.notes, undefined, 'key person notes are hidden from the volunteer');
    const ana = ben.users.find((u) => u.id === 'ana');
    assert.deepEqual(ana, { id: 'ana', limited: true, role: 'volunteer', firstName: 'ana', name: 'ana S.' });
    assert.equal(ben.users.some((u) => u.id === 'dan' || u.id === 'cora'), false, 'no one beyond the shifts he can see');
    assert.equal(ben.bookings.some((b) => b.locationId === 'cpm'), false);

    const key = await svc.sync(await as('key'));
    assert.equal(key.users.find((u) => u.id === 'ana').mobile, '0917 000 0000', 'own volunteers in full');
    assert.equal(key.users.find((u) => u.id === 'dan').mobile, undefined, 'another location: name only');
    assert.equal(key.users.find((u) => u.id === 'admin').email, undefined);

    const admin = await svc.sync(await as('admin'));
    assert.equal(admin.users.length, 7);
    assert.equal(admin.users.find((u) => u.id === 'dan').email, 'dan@example.com');

    const stranger = await svc.sync({ actor: null, email: 'new@example.com' });
    assert.equal(stranger.me, null);
    assert.deepEqual([stranger.users.length, stranger.bookings.length], [0, 0]);
    assert.deepEqual([stranger.locations.length, stranger.congregations.length], [0, 0], 'nothing for an e-mail nobody has added');
    assert.equal(svc.submitApplication, undefined, 'people do not sign themselves up');
  });

  test(`${name}: who may change people`, async () => {
    const { svc, as, repo } = await world(makeRepo);
    const edit = async (who, user) => svc.saveUser(await as(who), { user });

    let r = await edit('ana', { id: 'ana', firstName: 'Ana', lastName: 'Santos', congregation: MOLAVE, role: 'admin', status: 'inactive', email: 'x@example.com', notes: 'mine' });
    assert.equal(r.ok, true);
    assert.deepEqual([r.user.role, r.user.status, r.user.email, r.user.notes, r.user.firstName], ['volunteer', 'approved', 'ana@example.com', 'private note', 'Ana']);
    assert.match((await edit('ana', { id: 'ben', firstName: 'X', lastName: 'Y' })).error, /permission/);
    assert.match((await edit('key', { id: 'dan', firstName: 'X', lastName: 'Y', congregation: BAYAN })).error, /permission/);
    assert.match((await edit('key', { id: 'admin', firstName: 'X', lastName: 'Y' })).error, /permission/);
    r = await edit('key', { id: 'ben', firstName: 'ben', lastName: 'Santos', congregation: MOLAVE, role: 'admin', notes: 'reliable' });
    assert.deepEqual([r.ok, r.user.role, r.user.notes], [true, 'volunteer', 'reliable']);
    assert.match((await edit('key', { firstName: 'New', lastName: 'Person', congregation: BAYAN })).error, /do not look after/);
    r = await edit('key', { firstName: 'New', lastName: 'Person', congregation: MOLAVE, email: 'ana@example.com' });
    assert.match(r.error, /already uses this e-mail/);
    r = await edit('key', { firstName: 'New', lastName: 'Person', congregation: MOLAVE, email: 'New@Example.com' });
    assert.deepEqual([r.ok, r.user.status, r.user.homeLocationId, r.user.email], [true, 'approved', 'tdm', 'new@example.com']);
    assert.equal((await repo.getUserByEmail('new@example.com')).id, r.user.id);

    r = await edit('admin', { id: 'ben', firstName: 'ben', lastName: 'Santos', role: 'keyman', locationIds: ['cpm', 'nowhere'], email: 'ben2@example.com' });
    assert.deepEqual([r.user.role, r.user.locationIds], ['keyman', ['cpm']]);
    assert.equal(await repo.getUserByEmail('ben@example.com'), null, 'old address released');
    assert.equal((await repo.getUserByEmail('ben2@example.com')).id, 'ben');

    assert.match((await svc.removeUser(await as('key'), { userId: 'ana' })).error, /permission/);
    assert.match((await svc.removeUser(await as('admin'), { userId: 'admin' })).error, /permission/);
    assert.equal((await svc.removeUser(await as('admin'), { userId: 'ana' })).ok, true);
    assert.equal(await repo.getUserByEmail('ana@example.com'), null);
    assert.match((await svc.updateSettings(await as('key'), { settings: { maxShiftsPerWeek: 0 } })).error, /permission/);
    assert.equal((await svc.updateSettings(await as('admin'), { settings: { maxShiftsPerWeek: 1 } })).ok, true);
    assert.equal((await svc.sync(await as('cora'))).settings.maxShiftsPerWeek, 1);
  });

  test(`${name}: deleting a person deletes their sign-in account, and they can be added again`, async () => {
    const gone = [];
    const { svc, as, repo } = await world(makeRepo, { deleteSignIn: async (email) => { gone.push(email); }, owners: ['owner@example.com'] });
    await repo.putUser(person('boss', { role: 'admin', congregation: '' }), '');
    const booked = { locationId: 'tdm', date: NEXT, slot: SLOT };
    assert.equal((await svc.book(await as('ana'), { ...booked, userId: 'ana' })).ok, true);
    await svc.giveConsent(await as('ana'), { agree: true, version: NOTICE_VERSION });

    // The rules on who may delete whom come first: a refusal touches no sign-in account.
    for (const [who, userId] of [['ana', 'ben'], ['key', 'ana'], ['admin', 'admin'], ['admin', 'boss'], ['admin', 'nobody']]) {
      assert.equal((await svc.removeUser(await as(who), { userId })).ok, false, `${who} deletes ${userId}`);
    }
    assert.deepEqual(gone, []);

    assert.equal((await svc.removeUser(await as('admin'), { userId: 'ana' })).ok, true);
    assert.deepEqual(gone, ['ana@example.com'], 'only that person\u2019s account');
    assert.equal(await repo.getUser('ana'), null);
    assert.equal((await repo.listUserBookings('ana')).length, 0);

    // The same person comes back later: a new record with nothing of the old one, able to sign in.
    const again = await svc.saveUser(await as('key'), { user: { firstName: 'ana', lastName: 'Santos', congregation: MOLAVE, email: 'ana@example.com' } });
    assert.equal(again.ok, true, again.error);
    assert.notEqual(again.user.id, 'ana');
    const back = { actor: await repo.getUserByEmail('ana@example.com'), email: 'ana@example.com' };
    const s = await svc.sync(back);
    assert.equal(s.me.id, again.user.id);
    assert.equal(s.bookings.some((b) => b.userId === s.me.id), false);
    assert.equal(hasAgreed(s.me), false, 'asked for consent again');
    assert.equal((await svc.removeUser(await as('admin'), { userId: again.user.id })).ok, true);
    assert.deepEqual(gone, ['ana@example.com', 'ana@example.com']);

    // Nobody to delete a sign-in account for.
    await repo.putUser(person('noel', { email: '' }), '');
    assert.equal((await svc.removeUser(await as('admin'), { userId: 'noel' })).ok, true);
    assert.equal(gone.length, 2);
  });

  test(`${name}: a sign-in account that cannot be deleted stops the deletion and says so`, async () => {
    let broken = true;
    const { svc, as, repo } = await world(makeRepo, { deleteSignIn: async () => { if (broken) throw new Error('no answer'); } });
    assert.equal((await svc.book(await as('ana'), { locationId: 'tdm', date: NEXT, slot: SLOT, userId: 'ana' })).ok, true);
    const { error: logged } = console;
    console.error = () => {};
    try {
      const r = await svc.removeUser(await as('admin'), { userId: 'ana' });
      assert.equal(r.ok, false);
      assert.match(r.error, /^Nothing was deleted: the sign-in account of ana Santos could not be removed/);
      assert.equal((await repo.getUser('ana')).email, 'ana@example.com', 'still on the list');
      assert.equal((await repo.listUserBookings('ana')).length, 1);

      // The account is gone but the storage fails half way: said too, and deleting again finishes the job.
      broken = false;
      const { deletePhoto } = repo;
      repo.deletePhoto = async () => { throw new Error('storage'); };
      assert.match((await svc.removeUser(await as('admin'), { userId: 'ana' })).error, /^Not everything was deleted/);
      assert.ok(await repo.getUser('ana'), 'can be deleted again');
      repo.deletePhoto = deletePhoto;
      assert.equal((await svc.removeUser(await as('admin'), { userId: 'ana' })).ok, true);
      assert.equal(await repo.getUser('ana'), null);
    } finally {
      console.error = logged;
    }
  });

  test(`${name}: consent to the privacy notice`, async () => {
    const { svc, as, repo } = await world(makeRepo);
    const yes = { agree: true, version: NOTICE_VERSION };
    // Everyone is asked, whatever their role; consent from the old sign-up does not count.
    await repo.putUser({ ...(await repo.getUser('ana')), privacyConsentAt: '2026-11-20T00:00:00.000Z' }, 'ana@example.com');
    for (const id of ['admin', 'key', 'ana']) {
      const s = await svc.sync(await as(id));
      assert.deepEqual([s.noticeVersion, hasAgreed(s.me, s.noticeVersion)], [NOTICE_VERSION, false], id);
    }
    assert.match((await svc.giveConsent({ actor: null, email: 'x@example.com' }, yes)).error, /permission/);
    assert.match((await svc.giveConsent(await as('ana'), { version: NOTICE_VERSION })).error, /Tick the box/);
    assert.match((await svc.giveConsent(await as('ana'), { agree: 'yes', version: NOTICE_VERSION })).error, /Tick the box/);
    const old = await svc.giveConsent(await as('ana'), { agree: true, version: NOTICE_VERSION - 1 });
    assert.deepEqual([old.ok, old.noticeChanged], [false, true]);
    assert.equal(hasAgreed(await repo.getUser('ana')), false);

    // The server sets the date and the version; what the app sends for them is ignored.
    assert.equal((await svc.giveConsent(await as('ana'), { ...yes, consentAt: '2020-01-01', consentVersion: 99 })).ok, true);
    const ana = (await svc.sync(await as('ana'))).me;
    assert.deepEqual([ana.consentAt, ana.consentVersion], [new Date(NOW).toISOString(), NOTICE_VERSION]);
    assert.equal(hasAgreed(ana), true);
    assert.equal(hasAgreed(ana, NOTICE_VERSION + 1), false, 'asked again for the next version');

    // Nobody can agree for someone else, by asking for it or by editing their details.
    for (const id of ['admin', 'key']) assert.match((await svc.giveConsent(await as(id), { ...yes, userId: 'ben' })).error, /someone else/);
    const fake = { consentAt: '2026-12-01T00:00:00.000Z', consentVersion: NOTICE_VERSION };
    assert.equal((await svc.saveUser(await as('admin'), { user: { id: 'ben', firstName: 'ben', lastName: 'Santos', ...fake } })).ok, true);
    assert.equal(hasAgreed(await repo.getUser('ben')), false);
    const added = await svc.saveUser(await as('key'), { user: { firstName: 'Nina', lastName: 'Cruz', congregation: MOLAVE, email: 'nina@example.com', ...fake } });
    assert.equal(hasAgreed(added.user), false);
    // Editing keeps the consent that was given.
    assert.equal((await svc.saveUser(await as('key'), { user: { id: 'ana', firstName: 'ana', lastName: 'Santos', mobile: '0918 000 0000' } })).ok, true);
    assert.equal(hasAgreed(await repo.getUser('ana')), true);

    // Seen by those who manage the person, not by other volunteers.
    const seenBy = async (id) => (await svc.sync(await as(id))).users.find((u) => u.id === 'ana');
    assert.equal(hasAgreed(await seenBy('key')), true);
    assert.equal((await svc.book(await as('ana'), { locationId: 'tdm', date: NEXT, slot: SLOT, userId: 'ana' })).ok, true);
    assert.equal((await seenBy('ben')).consentAt, undefined);
    // Apps older than 1.8.1 never ask, and keep working for someone who has not agreed.
    assert.equal((await svc.book(await as('ben'), { locationId: 'tdm', date: NEXT, slot: SLOT, userId: 'ben' })).ok, true);
  });

  test(`${name}: adding a volunteer, approval and deactivation`, async () => {
    const mails = [];
    const { svc, as, repo } = await world(makeRepo, { mail: async (m) => { mails.push(m); } });
    const user = { firstName: 'Nina', lastName: 'Cruz', mobile: '0917 111 2222', congregation: MOLAVE, email: 'nina@example.com', birthdate: '1995-03-02' };
    assert.match((await svc.saveUser(await as('ana'), { user })).error, /permission/, 'volunteers do not add people');
    assert.match((await svc.saveUser(await as('key'), { user: { ...user, email: 'ana@example.com' } })).error, /already uses/);
    mails.length = 0;
    const added = await svc.saveUser(await as('key'), { user });
    assert.deepEqual([added.ok, added.user.status, added.user.role, added.user.approvedBy], [true, 'approved', 'volunteer', 'key Santos']);
    assert.deepEqual(mails.map((m) => [m.to, m.subject]), [['nina@example.com', 'You have been added to the SMPW Scheduler']]);
    // The welcome e-mail says how to install the app and leads to the stores; the message in the app does not.
    assert.match(mails[0].text, /^key Santos added you [^]*install the app[^]*sign in with this e-mail address[^]*Enter the code/);
    assert.doesNotMatch(mails[0].text, /website|https?:/i);
    assert.equal(mails[0].install, true);
    const inApp = (await svc.sync({ actor: added.user, email: 'nina@example.com' })).notifications.find((n) => /added you/.test(n.text));
    assert.match(inApp.text, /^key Santos added you .*Sign in with this e-mail address/);
    assert.doesNotMatch(inApp.text, /install/i);
    assert.equal((await svc.sync({ actor: added.user, email: 'nina@example.com' })).me.id, added.user.id, 'they can sign in straight away');

    // Added as pending while the S-73 is still with the elders: no message until approved.
    mails.length = 0;
    const r = await svc.saveUser(await as('key'), { user: { ...user, firstName: 'Nora', email: 'nora@example.com', status: 'pending' } });
    assert.deepEqual([r.ok, r.user.status, mails.length], [true, 'pending', 0]);
    const nina = { actor: r.user, email: r.user.email };

    assert.match((await svc.setStatus(nina, { userId: r.user.id, status: 'approved' })).error, /permission/);
    assert.equal((await svc.setStatus(await as('key'), { userId: r.user.id, status: 'approved' })).ok, true);
    const approved = { actor: await repo.getUser(r.user.id), email: r.user.email };
    assert.equal(approved.actor.approvedBy, 'key Santos');
    assert.equal((await svc.book(approved, { locationId: 'tdm', date: NEXT, slot: SLOT, userId: r.user.id })).ok, true);
    assert.equal((await svc.setStatus(await as('key'), { userId: r.user.id, status: 'inactive' })).ok, true);
    assert.equal((await repo.listBookings(NEXT, NEXT)).length, 0, 'future bookings are released');
  });

  test(`${name}: locations and closed dates`, async () => {
    const { svc, as, repo } = await world(makeRepo);
    const shift = { locationId: 'tdm', date: NEXT, slot: SLOT };
    await svc.book(await as('ana'), { ...shift, userId: 'ana' });
    assert.match((await svc.addClosure(await as('ana'), { locationId: 'tdm', date: NEXT, reason: 'x' })).error, /permission/);
    assert.match((await svc.addClosure(await as('key'), { locationId: 'cpm', date: NEXT, reason: 'x' })).error, /permission/);
    assert.equal((await svc.addClosure(await as('key'), { locationId: 'tdm', date: NEXT, reason: 'Assembly' })).ok, true);
    assert.equal((await repo.listBookings(NEXT, NEXT)).length, 0);
    assert.ok((await svc.sync(await as('ana'))).notifications.some((n) => /Location closed – Assembly/.test(n.text)));
    assert.match((await svc.book(await as('ana'), { ...shift, userId: 'ana' })).error, /Closed on this day/);
    assert.equal((await svc.removeClosure(await as('key'), { locationId: 'tdm', date: NEXT })).ok, true);
    assert.equal((await svc.book(await as('ana'), { ...shift, userId: 'ana' })).ok, true);

    const loc = await repo.getLocation('tdm');
    assert.match((await svc.saveLocation(await as('key'), { location: { ...loc, id: undefined } })).error, /permission/);
    assert.match((await svc.saveLocation(await as('key'), { location: { ...loc, slots: ['9-11'] } })).error, /Invalid time slot/);
    const saved = await svc.saveLocation(await as('key'), { location: { ...loc, capacity: 4, active: false } });
    assert.deepEqual([saved.location.capacity, saved.location.active, saved.location.closures], [4, true, []]);
    assert.equal((await svc.saveLocation(await as('admin'), { location: { ...loc, active: false } })).location.active, false);
    assert.equal((await svc.sync(await as('ana'))).locations.some((l) => l.id === 'tdm'), false, 'inactive locations are hidden from volunteers');
  });

  test(`${name}: a volunteer can be added to another location personally`, async () => {
    const { svc, as, repo } = await world(makeRepo);
    await repo.putUser({ ...(await repo.getUser('admin')), id: 'kc', email: 'kc@example.com', role: 'keyman', locationIds: ['cpm'], homeLocationId: 'cpm' }, '');
    const shift = { locationId: 'cpm', date: NEXT, slot: SLOT };
    const sees = async (who, whom) => (await svc.sync(await as(who))).users.find((u) => u.id === whom);
    assert.equal((await sees('kc', 'ana'))?.mobile, undefined, 'another location\'s volunteer is not in their list');
    assert.match((await svc.book(await as('ana'), { ...shift, userId: 'ana' })).error, /other congregations/);
    assert.equal((await svc.sync(await as('ana'))).locations.length, 3);

    // Volunteers cannot add it themselves; their Location Keyman or a coordinator can.
    const ana = await repo.getUser('ana');
    assert.equal((await svc.saveUser(await as('ana'), { user: { ...ana, extraLocationIds: ['cpm'] } })).user.extraLocationIds, undefined);
    const saved = await svc.saveUser(await as('key'), { user: { ...ana, extraLocationIds: ['cpm', 'tdm', 'nowhere'] } });
    assert.deepEqual([saved.user.extraLocationIds, saved.user.homeLocationId], [['cpm'], 'tdm'], 'the home location and unknown ones are dropped');

    // The other location's keyman now sees the full record and can schedule them; ana can book there too.
    assert.equal((await sees('kc', 'ana')).mobile, '0917 000 0000');
    assert.equal((await svc.book(await as('kc'), { ...shift, userId: 'ana' })).ok, true);
    assert.equal((await svc.book(await as('ana'), { ...shift, date: addDaysISO(NEXT, 1), userId: 'ana' })).ok, true);
    assert.equal((await sees('kc', 'ben'))?.mobile, undefined, 'only the one added, not the whole congregation');
    assert.equal((await repo.getUser('ana')).homeLocationId, 'tdm');

    // Unticking removes it; removing the location clears it.
    assert.equal((await svc.saveUser(await as('admin'), { user: { ...saved.user, extraLocationIds: [] } })).user.extraLocationIds, undefined);
    await svc.saveUser(await as('admin'), { user: { ...saved.user, extraLocationIds: ['cpm'] } });
    assert.equal((await svc.removeLocation(await as('admin'), { locationId: 'cpm' })).ok, true);
    assert.equal((await repo.getUser('ana')).extraLocationIds, undefined);
  });

  test(`${name}: a congregation can be assigned to several locations, all the same`, async () => {
    const { svc, as, repo } = await world(makeRepo);
    await repo.putUser({ ...(await repo.getUser('admin')), id: 'kc', email: 'kc@example.com', role: 'keyman', locationIds: ['cpm'], homeLocationId: 'cpm' }, '');
    const shift = { locationId: 'cpm', date: NEXT, slot: SLOT };
    const sees = async (who, whom) => (await svc.sync(await as(who))).users.find((u) => u.id === whom);
    assert.match((await svc.book(await as('ana'), { ...shift, userId: 'ana' })).error, /other congregations/);
    assert.equal((await sees('kc', 'ana'))?.mobile, undefined);

    // Ticking the congregation on a second location, on the location's own form, counts as much as the first.
    const cpm = await repo.getLocation('cpm');
    assert.equal((await svc.saveLocation(await as('admin'), { location: { ...cpm, congregations: [BAYAN, MOLAVE] } })).ok, true);
    assert.deepEqual([(await repo.getLocation('tdm')).congregations, (await repo.getLocation('cpm')).congregations], [[MOLAVE], [BAYAN, MOLAVE]]);
    for (const who of ['key', 'kc']) {
      assert.equal((await sees(who, 'ana')).mobile, '0917 000 0000', `${who} sees the volunteer`);
      assert.equal((await sees(who, 'ben')).mobile, '0917 000 0000', `${who} sees the whole congregation`);
    }
    assert.equal((await sees('key', 'dan'))?.mobile, undefined, 'the other congregation stays with its one location');
    assert.equal((await svc.book(await as('ana'), { ...shift, userId: 'ana' })).ok, true, 'books at the second location');
    assert.equal((await svc.book(await as('ana'), { ...shift, locationId: 'tdm', date: addDaysISO(NEXT, 1), userId: 'ana' })).ok, true, 'and still at the first');
    assert.equal((await svc.book(await as('kc'), { ...shift, userId: 'ben' })).ok, true, 'the second location\'s keyman schedules them');
    assert.equal((await svc.setStatus(await as('kc'), { userId: 'pat', status: 'approved' })).ok, true, 'and approves them');

    // The Location Keymen of every one of the locations are told about a missed training.
    assert.equal((await svc.saveTraining(await as('cora'), { training: { attended: 'no' } })).ok, true);
    for (const who of ['key', 'kc']) {
      assert.equal((await svc.sync(await as(who))).notifications.filter((n) => /cora Santos has not attended/.test(n.text)).length, 1, who);
    }

    // One of the congregation's own locations is not also kept as a personal one.
    const ana = await repo.getUser('ana');
    assert.equal((await svc.saveUser(await as('admin'), { user: { ...ana, extraLocationIds: ['cpm', 'tdm'] } })).user.extraLocationIds, undefined);

    // The Congregations page sets all the locations at once: unticking one takes its volunteers off it.
    const molave = (await svc.sync(await as('admin'))).congregations.find((c) => c.name === MOLAVE);
    assert.match((await svc.saveCongregation(await as('admin'), { congregation: { ...molave, locationIds: ['cpm', 'nowhere'] } })).error, /Location not found/);
    assert.equal((await svc.saveCongregation(await as('admin'), { congregation: { ...molave, locationIds: ['cpm'] } })).ok, true);
    assert.deepEqual([(await repo.getLocation('tdm')).congregations, (await repo.getLocation('cpm')).congregations], [[], [BAYAN, MOLAVE]]);
    assert.equal((await sees('key', 'ana'))?.mobile, undefined);
    assert.match((await svc.book(await as('ana'), { ...shift, locationId: 'tdm', date: addDaysISO(NEXT, 2), userId: 'ana' })).error, /other congregations/);
    assert.equal((await svc.saveCongregation(await as('admin'), { congregation: { ...molave, locationIds: ['tdm', 'cpm'] } })).ok, true);
    assert.equal((await sees('key', 'ana')).mobile, '0917 000 0000');

    // With no location ticked, its volunteers belong to the open-to-all location.
    assert.equal((await svc.saveCongregation(await as('admin'), { congregation: { ...molave, locationIds: [] } })).ok, true);
    assert.equal((await sees('kc', 'ana'))?.mobile, undefined);
    assert.match((await svc.book(await as('ana'), { ...shift, date: addDaysISO(NEXT, 3), userId: 'ana' })).error, /other congregations/);
    assert.equal((await svc.book(await as('ana'), { ...shift, locationId: 'ncc', date: addDaysISO(NEXT, 3), userId: 'ana' })).ok, true);

    // An app older than 1.7.0 sends one location, which replaces the others; it reads one location from the record.
    assert.equal((await svc.saveCongregation(await as('admin'), { congregation: { ...molave, locationIds: ['tdm', 'cpm'] } })).ok, true);
    assert.equal((await repo.getUser('ana')).homeLocationId, 'tdm');
    const { locationIds, ...old } = { ...molave, locationId: 'cpm' };
    assert.equal((await svc.saveCongregation(await as('admin'), { congregation: old })).ok, true);
    assert.deepEqual([(await repo.getLocation('tdm')).congregations, (await repo.getLocation('cpm')).congregations], [[], [BAYAN, MOLAVE]]);
    assert.equal((await repo.getUser('ana')).homeLocationId, 'cpm');
  });

  test(`${name}: a weekday can have its own time slots`, async () => {
    const { svc, as, repo } = await world(makeRepo);
    const loc = await repo.getLocation('cpm');
    const [day, other] = [dayOfWeek(NEXT), dayOfWeek(addDaysISO(NEXT, 1))];
    const own = '06:00-12:00';
    assert.match((await svc.saveLocation(await as('admin'), { location: { ...loc, daySlots: { [day]: ['6am-12pm'] } } })).error, /Invalid time slot: 6am-12pm/);
    const saved = await svc.saveLocation(await as('admin'), { location: { ...loc, daySlots: { [day]: [own], [other]: [...loc.slots] } } });
    assert.deepEqual(saved.location.daySlots, { [day]: [own] }, 'a day that matches the usual slots is not stored');
    const cy = await as('dan');
    assert.equal((await svc.book(cy, { locationId: 'cpm', date: NEXT, slot: own, userId: 'dan' })).ok, true);
    assert.match((await svc.book(cy, { locationId: 'cpm', date: NEXT, slot: SLOT, userId: 'dan' })).error, /does not exist on that day/);
    assert.match((await svc.book(cy, { locationId: 'cpm', date: addDaysISO(NEXT, 1), slot: own, userId: 'dan' })).error, /does not exist on that day/);
    assert.equal((await svc.book(cy, { locationId: 'cpm', date: addDaysISO(NEXT, 1), slot: SLOT, userId: 'dan' })).ok, true);
    // Changing a day's times moves its booked shifts to the overlapping new time and asks for confirmation.
    const later = addDaysISO(NEXT, 1);
    for (const slot of ['07:00-09:00', '10:00-12:00']) assert.equal((await svc.book(await as('key'), { locationId: 'cpm', date: later, slot, userId: 'ana' })).ok, false, 'not their location');
    for (const slot of ['07:00-09:00', '10:00-12:00']) assert.equal((await svc.book(await as('admin'), { locationId: 'cpm', date: later, slot, userId: 'ana' })).ok, true);
    assert.equal((await svc.book(await as('admin'), { locationId: 'cpm', date: later, slot: '07:00-09:00', userId: 'ben' })).ok, true);
    const o = dayOfWeek(later);
    const changed = await svc.saveLocation(await as('admin'), { location: { ...saved.location, capacity: 2, daySlots: { [day]: [own], [o]: ['08:00-12:00', '13:00-17:00'] } } });
    assert.deepEqual([changed.moved, changed.cancelled], [2, 1], 'ana and ben move; dan (09:00-11:00) finds the new time full');
    const onDay = (await repo.listBookings(later, later)).map((b) => [b.userId, b.slot]).sort();
    assert.deepEqual(onDay, [['ana', '08:00-12:00'], ['ben', '08:00-12:00']]);
    const anaSees = await svc.sync(await as('ana'));
    assert.equal(anaSees.bookings.find((b) => b.userId === 'ana' && b.date === later).awaiting, true, 'to be confirmed');
    assert.ok(anaSees.notifications.some((n) => /changed the times at CPM: your shift .* is now 8:00 AM – 12:00 PM \(was 7:00 AM – 9:00 AM\)/.test(n.text)));
    assert.equal(anaSees.notifications.filter((n) => /changed the times/.test(n.text)).length, 1, 'told once though two old shifts merged');
    assert.ok((await svc.sync(await as('dan'))).notifications.some((n) => /removed you from CPM .*new time is full/.test(n.text)));
    assert.deepEqual((await repo.listBookings(NEXT, NEXT)).map((b) => b.slot), [own], 'shifts in times that still exist are untouched');
    Object.assign(saved.location, changed.location);

    // A save that does not mention them (an older app) keeps them; unticking the day drops them.
    const { daySlots, ...older } = saved.location;
    assert.deepEqual((await svc.saveLocation(await as('admin'), { location: older })).location.daySlots, { [day]: [own], [o]: ['08:00-12:00', '13:00-17:00'] });
    const without = await svc.saveLocation(await as('admin'), { location: { ...saved.location, days: saved.location.days.filter((d) => d !== day) } });
    assert.deepEqual(without.location.daySlots, { [o]: ['08:00-12:00', '13:00-17:00'] });
    assert.equal(without.cancelled, 1, 'the shift on the unticked day is cancelled');
    assert.ok((await svc.sync(await as('dan'))).notifications.some((n) => /no longer shifts on this day/.test(n.text)));
  });

  test(`${name}: push notifications reach registered phones`, async () => {
    const sent = [];
    const TOKEN = 'a'.repeat(40);
    const OLD = 'b'.repeat(40);
    const push = async (tokens, message) => {
      sent.push({ tokens: [...tokens].sort(), ...message });
      return tokens.filter((t) => t === OLD); // Firebase reports this one as gone
    };
    const { svc, as, repo } = await world(makeRepo, { push });
    assert.match((await svc.registerDevice({ actor: null, email: 'x@example.com' }, { token: TOKEN, platform: 'android' })).error, /permission/);
    assert.match((await svc.registerDevice(await as('ana'), { token: 'short', platform: 'android' })).error, /Invalid device/);
    assert.match((await svc.registerDevice(await as('ana'), { token: TOKEN, platform: 'windows' })).error, /Invalid device/);
    assert.equal((await svc.registerDevice(await as('ana'), { token: TOKEN, platform: 'android' })).ok, true);
    assert.equal((await svc.registerDevice(await as('ana'), { token: TOKEN, platform: 'android' })).ok, true, 'registering twice keeps one entry');
    assert.equal((await svc.registerDevice(await as('ana'), { token: OLD, platform: 'ios' })).ok, true);
    assert.equal((await repo.listDevices('ana')).length, 2);

    // Assigned by the key person: both of ana's phones get the message, and the dead token is forgotten.
    const shift = { locationId: 'tdm', date: NEXT, slot: SLOT };
    assert.equal((await svc.book(await as('key'), { ...shift, userId: 'ana' })).ok, true);
    assert.deepEqual(sent.map((m) => [m.tokens, m.link]), [[[TOKEN, OLD], 'my-shifts']]);
    assert.match(sent[0].body, /key Santos assigned you/);
    assert.deepEqual((await repo.listDevices('ana')).map((d) => d.token), [TOKEN]);

    // Someone without a phone registered still gets the in-app notification, and nothing is pushed.
    assert.equal((await svc.book(await as('key'), { ...shift, userId: 'ben' })).ok, true);
    assert.equal(sent.length, 1);

    // The scheduled reminder covers today and tomorrow, once per booking.
    const tomorrow = { locationId: 'tdm', date: addDaysISO(TODAY, 1), slot: SLOT };
    assert.equal((await svc.book(await as('key'), { ...tomorrow, userId: 'ana' })).ok, true);
    sent.length = 0;
    assert.deepEqual(await svc.sendReminders(), { ok: true, sent: 1 });
    assert.match(sent[0].body, /^Reminder: you are scheduled at/);
    assert.deepEqual(await svc.sendReminders(), { ok: true, sent: 0 });
    assert.equal((await svc.sync(await as('ana'))).notifications.filter((n) => /^Reminder/.test(n.text)).length, 1, 'sync does not remind again');

    // A failing push service never fails the action.
    const broken = await world(makeRepo, { push: async () => { throw new Error('offline'); } });
    await broken.svc.registerDevice(await broken.as('ana'), { token: TOKEN, platform: 'android' });
    assert.equal((await broken.svc.book(await broken.as('key'), { ...shift, userId: 'ana' })).ok, true);

    // Signing out withdraws the phone.
    assert.equal((await svc.unregisterDevice(await as('ana'), { token: TOKEN })).ok, true);
    assert.equal((await repo.listDevices('ana')).length, 0);
  });

  test(`${name}: e-mail notifications`, async () => {
    const mails = [];
    const mail = async (m) => { mails.push(m); };
    const { svc, as, repo } = await world(makeRepo, { mail });
    const tomorrow = { locationId: 'tdm', date: addDaysISO(TODAY, 1), slot: SLOT };

    // Assigned: e-mailed with a subject and the app link.
    assert.equal((await svc.book(await as('key'), { ...tomorrow, userId: 'ana' })).ok, true);
    assert.equal(mails.length, 1);
    assert.equal(mails[0].to, 'ana@example.com');
    assert.match(mails[0].subject, /^New shift: TDM on/);
    assert.match(mails[0].text, /key Santos assigned you/);
    assert.equal(mails[0].link, 'my-shifts');
    assert.equal(mails[0].install, false, 'opens the app, not the stores');

    // The reminder is e-mailed once, even though the app is also notified; a second run sends nothing.
    mails.length = 0;
    assert.deepEqual(await svc.sendReminders(), { ok: true, sent: 1 });
    assert.deepEqual(mails.map((m) => [m.to, m.subject.split(':')[0]]), [['ana@example.com', 'Shift reminder']]);
    assert.deepEqual(await svc.sendReminders(), { ok: true, sent: 0 });
    assert.equal(mails.length, 1);

    // Self-booking: no e-mail. Cancelling it e-mails the Location Keyman.
    mails.length = 0;
    const own = await svc.book(await as('ben'), { ...tomorrow, slot: '07:00-09:00', userId: 'ben' });
    assert.equal(own.ok, true);
    assert.equal(mails.length, 0);
    assert.equal((await svc.cancel(await as('ben'), { id: own.booking.id })).ok, true);
    assert.deepEqual(mails.map((m) => [m.to, m.subject.split(':')[0]]), [['key@example.com', 'Shift cancelled']]);

    // Removed by the Location Keyman, and approval: e-mailed.
    mails.length = 0;
    const booked = (await svc.sync(await as('ana'))).bookings.find((b) => b.userId === 'ana' && b.date === tomorrow.date);
    assert.equal((await svc.cancel(await as('key'), { id: booked.id })).ok, true);
    assert.equal((await svc.setStatus(await as('key'), { userId: 'pat', status: 'approved' })).ok, true);
    assert.deepEqual(mails.map((m) => [m.to, m.subject.split(':')[0]]),
      [['ana@example.com', 'Removed from shift'], ['pat@example.com', 'Your SMPW account is approved']]);

    // Turning e-mails off in My Profile stops them; the app still gets the message.
    mails.length = 0;
    assert.equal((await svc.saveUser(await as('ana'), { user: { ...(await repo.getUser('ana')), emailNotifications: false } })).ok, true);
    assert.equal((await repo.getUser('ana')).emailNotifications, false);
    assert.equal((await svc.book(await as('key'), { ...tomorrow, userId: 'ana' })).ok, true);
    assert.equal(mails.length, 0);
    assert.ok((await svc.sync(await as('ana'))).notifications.some((n) => /assigned you/.test(n.text) && !n.read));
    // A Location Keyman editing ana's record does not turn them back on.
    const { emailNotifications, ...withoutSwitch } = await repo.getUser('ana');
    assert.equal((await svc.saveUser(await as('key'), { user: withoutSwitch })).ok, true);
    assert.equal((await repo.getUser('ana')).emailNotifications, false);

    // A failing mail service never fails the action.
    const broken = await world(makeRepo, { mail: async () => { throw new Error('SES down'); } });
    assert.equal((await broken.svc.book(await broken.as('key'), { ...tomorrow, userId: 'ana' })).ok, true);
  });

  test(`${name}: assigned shifts are confirmed or declined`, async () => {
    const mails = [];
    const { svc, as, repo, setNow } = await world(makeRepo, { mail: async (m) => { mails.push(m); } });
    const shift = { locationId: 'tdm', date: NEXT, slot: SLOT };
    const bookingOf = async (who) => (await svc.sync(await as(who))).bookings.find((b) => b.userId === who && b.date === NEXT);

    // Self-booked: already confirmed. Assigned by the Location Keyman: awaiting, and the message says so.
    assert.equal((await svc.book(await as('ben'), { ...shift, userId: 'ben' })).ok, true);
    assert.equal((await bookingOf('ben')).awaiting, undefined);
    assert.equal((await svc.book(await as('key'), { ...shift, userId: 'ana' })).ok, true);
    const ana = await bookingOf('ana');
    assert.equal(ana.awaiting, true);
    assert.match(mails.at(-1).text, /Please confirm it in My Shifts/);
    assert.equal((await svc.sync(await as('key'))).bookings.find((b) => b.id === ana.id).awaiting, true, 'the Location Keyman sees it');

    // Only ana can confirm it; the Location Keyman is told, in the app only.
    assert.match((await svc.confirmBooking(await as('ben'), { id: ana.id })).error, /not found/);
    mails.length = 0;
    assert.equal((await svc.confirmBooking(await as('ana'), { id: ana.id })).ok, true);
    assert.equal((await bookingOf('ana')).awaiting, undefined);
    assert.ok((await svc.sync(await as('key'))).notifications.some((n) => /ana Santos confirmed/.test(n.text)));
    assert.equal(mails.length, 0);
    assert.match((await svc.declineBooking(await as('ana'), { id: ana.id })).error, /already confirmed/);

    // Declining works even inside the cancellation cut-off, and tells the Location Keyman by e-mail too.
    assert.equal((await svc.book(await as('key'), { ...shift, slot: '07:00-09:00', userId: 'cora' })).ok, true);
    const cora = (await svc.sync(await as('cora'))).bookings.find((b) => b.userId === 'cora' && b.slot === '07:00-09:00');
    setNow(slotStartMs(NEXT, '07:00-09:00') - 3600e3);
    assert.match((await svc.cancel(await as('cora'), { id: cora.id })).error, /cannot be cancelled online/);
    mails.length = 0;
    assert.equal((await svc.declineBooking(await as('cora'), { id: cora.id, reason: 'Sick' })).ok, true);
    assert.equal(await repo.getBooking(cora.id), null);
    assert.deepEqual(mails.map((m) => [m.to, m.subject.split(':')[0]]), [['key@example.com', 'Shift declined']]);
    assert.match(mails[0].text, /cora Santos declined .* Reason: Sick/);

    // The reminder asks again when it is still not confirmed.
    setNow(NOW);
    const tomorrow = { locationId: 'tdm', date: addDaysISO(TODAY, 1), slot: SLOT };
    assert.equal((await svc.book(await as('admin'), { ...tomorrow, locationId: 'ncc', userId: 'dan' })).ok, true);
    await svc.sendReminders();
    assert.match(mails.at(-1).text, /^Reminder: .*Please confirm it in My Shifts\.$/);
  });

  test(`${name}: congregations come from the stored list`, async () => {
    const { svc, as, repo } = await world(makeRepo);
    // Numbers and e-mails stored before congregations had records are carried over when the list is first filled.
    await repo.putCongregationContacts({ [BAYAN]: { number: '12345', email: 'test@example.org' } });
    const user = { firstName: 'Nina', lastName: 'Cruz', birthdate: '1990-01-01', mobile: '0917 111 2222', email: 'n@example.com' };
    assert.match((await svc.saveUser(await as('admin'), { user: { ...user, congregation: 'Molave' } })).error, /from the list/);
    assert.equal((await svc.saveUser(await as('admin'), { user: { ...user, congregation: BAYAN } })).ok, true);
    assert.match((await svc.saveUser(await as('ana'), { user: { ...(await repo.getUser('ana')), congregation: 'Somewhere' } })).error, /from the list/);

    // A location keeps only known names, as many as are ticked.
    const official = (await import('../js/shared/congregations.js')).CONGREGATIONS.map((c) => c.name);
    assert.equal((await repo.listCongregations()).length, official.length);
    const r = await svc.saveLocation(await as('admin'), { location: { id: 'tdm', name: 'TDM', slots: [SLOT], congregations: [...official, 'Molave', BAYAN] } });
    assert.equal(r.ok, true);
    assert.equal((await repo.getLocation('tdm')).congregations.length, official.length);
    assert.equal((await repo.getUser('dan')).homeLocationId, 'tdm', 'people follow their congregation to its new location');

    // Numbers and e-mails reach coordinators only.
    const bayan = (who) => svc.sync(who).then((x) => x.congregations.find((c) => c.name === BAYAN));
    assert.equal((await bayan(await as('admin'))).number, '12345');
    assert.equal((await bayan(await as('key'))).number, undefined);
    assert.equal((await bayan(await as('ana'))).email, undefined);
  });

  test(`${name}: coordinators add, rename and remove congregations`, async () => {
    const { svc, as, repo } = await world(makeRepo);
    const cong = { name: 'Riverside - Angeles City PAM', city: 'Angeles City (PAM-PHL)', section: 'pm-01', number: '999', email: 'R@example.org' };
    assert.match((await svc.saveCongregation(await as('key'), { congregation: cong })).error, /permission/);
    assert.match((await svc.saveCongregation(await as('admin'), { congregation: { ...cong, name: MOLAVE.toUpperCase() } })).error, /already exists/);
    const added = await svc.saveCongregation(await as('admin'), { congregation: { ...cong, locationId: 'cpm' } });
    assert.equal(added.ok, true);
    assert.deepEqual([added.congregation.section, added.congregation.email], ['PM-01', 'r@example.org']);
    assert.ok((await repo.getLocation('cpm')).congregations.includes(cong.name));

    // A volunteer joins it, then it is renamed and moved to another location: they follow.
    const ana = await repo.getUser('ana');
    assert.equal((await svc.saveUser(await as('admin'), { user: { ...ana, congregation: cong.name } })).user.homeLocationId, 'cpm');
    const renamed = { ...added.congregation, name: 'Riverside East - Angeles City PAM', locationId: 'tdm' };
    assert.equal((await svc.saveCongregation(await as('admin'), { congregation: renamed })).ok, true);
    assert.deepEqual([(await repo.getUser('ana')).congregation, (await repo.getUser('ana')).homeLocationId], [renamed.name, 'tdm']);
    assert.ok(!(await repo.getLocation('cpm')).congregations.some((c) => c.startsWith('Riverside')));
    assert.ok((await repo.getLocation('tdm')).congregations.includes(renamed.name));

    // Hidden from the list: kept by its members, not newly chosen.
    assert.equal((await svc.saveCongregation(await as('admin'), { congregation: { ...renamed, active: false } })).ok, true);
    assert.equal((await svc.saveUser(await as('ana'), { user: { ...(await repo.getUser('ana')), mobile: '0917 222 3333' } })).ok, true);
    assert.match((await svc.saveUser(await as('admin'), { user: { ...(await repo.getUser('ben')), congregation: renamed.name } })).error, /hidden/);

    // Not removed while anyone belongs to it.
    assert.match((await svc.removeCongregation(await as('admin'), { congregationId: added.congregation.id })).error, /1 person belongs/);
    assert.equal((await svc.saveUser(await as('admin'), { user: { ...(await repo.getUser('ana')), congregation: MOLAVE } })).ok, true);
    assert.match((await svc.removeCongregation(await as('key'), { congregationId: added.congregation.id })).error, /permission/);
    assert.equal((await svc.removeCongregation(await as('admin'), { congregationId: added.congregation.id })).ok, true);
    assert.ok(!(await repo.listCongregations()).some((c) => c.id === added.congregation.id));
    assert.ok(!(await repo.getLocation('tdm')).congregations.includes(renamed.name));
  });

  test(`${name}: titles give the access of their role`, async () => {
    const { svc, as, repo } = await world(makeRepo);
    const set = async (id, role, title) =>
      (await svc.saveUser(await as('admin'), { user: { ...(await repo.getUser(id)), role, title, locationIds: role === 'keyman' ? ['tdm'] : [] } })).user;
    assert.deepEqual([(await set('cora', 'admin', 'co')).title, (await set('ben', 'keyman', 'assistant')).title], ['co', 'assistant']);
    assert.equal((await set('dan', 'keyman', 'co')).title, '', 'a Location Keyman cannot be CO');
    assert.equal((await set('dan', 'volunteer', 'assistant')).title, '');
    // The CO manages like a coordinator; the assistant schedules like a Location Keyman.
    assert.equal((await svc.updateSettings(await as('cora'), { settings: { selfBooking: false } })).ok, true);
    assert.equal((await svc.book(await as('ben'), { locationId: 'tdm', date: NEXT, slot: SLOT, userId: 'ana' })).ok, true);
    // Nobody changes their own title.
    assert.equal((await svc.saveUser(await as('ben'), { user: { ...(await repo.getUser('ben')), title: '' } })).user.title, 'assistant');
    // Everyone sees the assistant in the directory.
    const tdm = (await svc.sync(await as('ana'))).locations.find((l) => l.id === 'tdm');
    assert.deepEqual(tdm.contacts.map((c) => c.title || ''), ['', 'assistant']);
  });

  test(`${name}: On-site Training and SMPW Orientation answers`, async () => {
    const { svc, as, repo } = await world(makeRepo);
    // Asked once in the notification list, only while unanswered, and only for volunteers.
    const asks = async (who) => (await svc.sync(await as(who))).notifications.filter((n) => /On-site Training and the SMPW Orientation/.test(n.text)).length;
    assert.equal(await asks('ana'), 1);
    assert.equal(await asks('ana'), 1, 'not asked twice');
    assert.equal(await asks('key'), 0);

    assert.match((await svc.saveTraining(await as('ana'), {})).error, /Yes or No/);
    assert.match((await svc.saveTraining(await as('ana'), { training: { attended: 'maybe' } })).error, /Yes or No for the On-site Training/);
    assert.match((await svc.saveTraining(await as('ana'), { orientation: { attended: 'yes', date: '2999-01-01' } })).error, /valid SMPW Orientation date/);
    // The date is optional; one question can be answered at a time.
    assert.equal((await svc.saveTraining(await as('ana'), { training: { attended: 'yes' } })).ok, true);
    let ana = await repo.getUser('ana');
    assert.deepEqual([ana.trainingAttended, ana.trainingDate, ana.orientationAttended], ['yes', '', undefined]);
    assert.equal((await svc.saveTraining(await as('ana'), { orientation: { attended: 'yes', date: '2026-03-14' } })).ok, true);
    ana = await repo.getUser('ana');
    assert.deepEqual([ana.trainingAttended, ana.orientationAttended, ana.orientationDate], ['yes', 'yes', '2026-03-14']);

    // A "No" tells the Location Keyman once, naming what is missing, and clears any date.
    assert.equal((await svc.saveTraining(await as('ben'), { training: { attended: 'no', date: '2026-03-14' }, orientation: { attended: 'no' } })).ok, true);
    assert.equal((await svc.saveTraining(await as('ben'), { training: { attended: 'no' } })).ok, true);
    const told = (await svc.sync(await as('key'))).notifications.filter((n) => /ben Santos has not attended/.test(n.text));
    assert.equal(told.length, 1);
    assert.match(told[0].text, /the On-site Training or the SMPW Orientation/);
    assert.equal((await repo.getUser('ben')).trainingDate, '');
    assert.equal(await asks('ben'), 0, 'answered both before the first ask: never asked');

    // The profile form saves them too; a date only goes with Yes.
    const r = await svc.saveUser(await as('cora'), { user: { ...(await repo.getUser('cora')), trainingAttended: 'no', trainingDate: '2026-01-01', orientationAttended: 'yes', orientationDate: '2026-01-02' } });
    assert.equal(r.ok, true);
    assert.deepEqual([r.user.trainingAttended, r.user.trainingDate, r.user.orientationAttended, r.user.orientationDate], ['no', '', 'yes', '2026-01-02']);
    assert.equal((await svc.sync(await as('key'))).users.find((u) => u.id === 'cora').orientationDate, '2026-01-02', 'the Location Keyman sees it');
  });

  test(`${name}: the app reports its version`, async () => {
    const { svc, as, repo, setNow } = await world(makeRepo);
    assert.match((await svc.reportClient(await as('ana'), { platform: 'windows', version: '1' })).error, /Invalid app/);
    assert.equal((await svc.reportClient(await as('ana'), { platform: 'android', version: '1.1.0' })).ok, true);
    const first = (await repo.getUser('ana')).lastClient;
    assert.deepEqual({ ...first, at: undefined }, { platform: 'android', version: '1.1.0', at: undefined });
    setNow(NOW + 60e3);
    await svc.reportClient(await as('ana'), { platform: 'android', version: '1.1.0' });
    assert.equal((await repo.getUser('ana')).lastClient.at, first.at, 'no write within the hour');
    await svc.reportClient(await as('ana'), { platform: 'android', version: '1.2.0' });
    assert.equal((await repo.getUser('ana')).lastClient.version, '1.2.0', 'a new version is written at once');
    const key = (await svc.sync(await as('key'))).users.find((u) => u.id === 'ana');
    assert.equal(key.lastClient.version, '1.2.0', 'the Location Keyman sees it');
  });

  test(`${name}: experiences and birthdate`, async () => {
    const { svc, as, repo, setNow } = await world(makeRepo);
    const shift = { locationId: 'tdm', date: NEXT, slot: SLOT };
    for (const id of ['ana', 'ben']) assert.equal((await svc.book(await as('key'), { ...shift, userId: id })).ok, true);
    const idOf = (u) => `${NEXT}|tdm|${SLOT}|${u}`;

    // Experiences: only the person who served, only once the shift has started.
    assert.match((await svc.saveExperience(await as('ana'), { id: idOf('ana'), text: 'x' })).error, /once the shift has started/);
    setNow(slotStartMs(NEXT, SLOT) + 3600e3);
    assert.match((await svc.saveExperience(await as('ben'), { id: idOf('ana'), text: 'x' })).error, /permission/);
    assert.equal((await svc.saveExperience(await as('ana'), { id: idOf('ana'), text: '  A kind conversation.  ' })).ok, true);
    const read = async (who) => (await svc.sync(await as(who))).bookings.find((b) => b.id === idOf('ana'))?.experience;
    assert.equal(await read('ana'), 'A kind conversation.');
    assert.equal(await read('ben'), undefined, 'not a teammate on the same duty');
    assert.equal(svc.setShiftLead, undefined, 'there is no Shift Keyman');
    assert.equal(await read('key'), 'A kind conversation.', 'the Location Keyman');
    assert.equal(await read('admin'), 'A kind conversation.');
    assert.equal(await read('cora'), undefined, 'not other volunteers');
    assert.ok((await svc.sync(await as('key'))).notifications.some((n) => /shared an experience/.test(n.text)));
    assert.match((await svc.addReport(await as('ana'), { id: idOf('ana'), text: '  ' })).error, /Write what happened/);
    assert.equal(await read('key'), 'A kind conversation.', 'a report stays as sent');

    // Birthdate: saved by the volunteer, seen by their Location Keyman and coordinators, not by teammates.
    const ana = await repo.getUser('ana');
    assert.equal((await svc.saveUser(await as('ana'), { user: { ...ana, birthdate: '1990-05-17' } })).ok, true);
    assert.equal((await svc.saveUser(await as('ana'), { user: { ...ana, birthdate: '2999-01-01' } })).user.birthdate, '', 'a future date is dropped');
    await svc.saveUser(await as('ana'), { user: { ...ana, birthdate: '1990-05-17' } });
    const seenBy = async (who, whom) => (await svc.sync(await as(who))).users.find((u) => u.id === whom);
    // Teammates see each other's first name and last initial only, never the number.
    assert.deepEqual([(await seenBy('ben', 'ana')).name, (await seenBy('ben', 'ana')).mobile], ['ana S.', undefined]);
    assert.equal((await seenBy('ana', 'ana')).birthdate, '1990-05-17');
    assert.equal((await seenBy('key', 'ana')).birthdate, '1990-05-17');
    assert.equal((await seenBy('admin', 'ana')).birthdate, '1990-05-17');
    assert.equal((await seenBy('ben', 'ana')).birthdate, undefined);
  });

  test(`${name}: removing a location`, async () => {
    const { svc, as, repo } = await world(makeRepo);
    const shift = { locationId: 'tdm', date: NEXT, slot: SLOT };
    assert.equal((await svc.book(await as('key'), { ...shift, userId: 'ana' })).ok, true);
    assert.match((await svc.removeLocation(await as('key'), { locationId: 'tdm' })).error, /permission/);
    assert.match((await svc.removeLocation(await as('admin'), { locationId: 'nope' })).error, /not found/);
    assert.equal((await svc.removeLocation(await as('admin'), { locationId: 'tdm' })).ok, true);

    assert.equal(await repo.getLocation('tdm'), null);
    assert.equal((await repo.listBookings(NEXT, NEXT)).length, 0, 'coming shifts are cancelled');
    const ana = await svc.sync(await as('ana'));
    assert.ok(ana.notifications.some((n) => /Location removed/.test(n.text)));
    assert.equal(ana.locations.some((l) => l.id === 'tdm'), false);
    // People tied to it: Molave is no longer listed anywhere, so ana falls to the open-to-all location.
    assert.equal((await repo.getUser('ana')).homeLocationId, 'ncc');
    const key = await repo.getUser('key');
    assert.deepEqual([key.locationIds, key.homeLocationId], [[], null]);
    assert.equal((await svc.book(await as('admin'), { ...shift, userId: 'ana' })).ok, false);
    // The other locations are untouched, and a new one can be added.
    assert.equal((await svc.sync(await as('admin'))).locations.length, 2);
    const added = await svc.saveLocation(await as('admin'), { location: { name: 'New Site', days: [1], slots: [SLOT], capacity: 2, minPerShift: 1 } });
    assert.equal(added.ok, true);
    assert.equal((await svc.sync(await as('admin'))).locations.length, 3);
  });

  test(`${name}: special event locations and report categories`, async () => {
    const { svc, as, repo, setNow } = await world(makeRepo);
    const made = await svc.saveLocation(await as('admin'), { location: { name: 'New Clark City', special: true, openToAll: true, days: [], slots: [SLOT], capacity: 1, minPerShift: 1 } });
    assert.equal(made.ok, true);
    const id = made.location.id;
    const shift = { locationId: id, date: NEXT, slot: SLOT };

    // No shifts until a date is added; the team size belongs to the date.
    assert.match((await svc.book(await as('admin'), { ...shift, userId: 'ana' })).error, /not scheduled on that day/);
    assert.match((await svc.addEvent(await as('ana'), { locationId: id, date: NEXT, capacity: 2 })).error, /permission/);
    assert.match((await svc.addEvent(await as('admin'), { locationId: 'tdm', date: NEXT, capacity: 2 })).error, /special event/);
    assert.equal((await svc.addEvent(await as('admin'), { locationId: id, date: NEXT, capacity: 2, minPerShift: 5 })).ok, true);
    assert.deepEqual((await repo.getLocation(id)).events, [{ date: NEXT, capacity: 2, minPerShift: 2 }]);
    for (const u of ['ana', 'ben']) assert.equal((await svc.book(await as('admin'), { ...shift, userId: u })).ok, true);
    assert.match((await svc.book(await as('admin'), { ...shift, userId: 'cora' })).error, /full/);
    // A bigger team for the same date, by adding it again.
    assert.equal((await svc.addEvent(await as('admin'), { locationId: id, date: NEXT, capacity: 40, minPerShift: 10 })).ok, true);
    assert.equal((await svc.book(await as('admin'), { ...shift, userId: 'cora' })).ok, true);
    assert.match((await svc.book(await as('admin'), { ...shift, date: addDaysISO(NEXT, 1), userId: 'dan' })).error, /not scheduled on that day/);
    // Editing the location keeps its dates.
    assert.equal((await svc.saveLocation(await as('admin'), { location: { ...(await repo.getLocation(id)), notes: 'Gate 2' } })).location.events.length, 1);

    // Reports by category; an incident reaches the coordinators.
    setNow(slotStartMs(NEXT, SLOT) + 3600e3);
    const bid = (u) => `${NEXT}|${id}|${SLOT}|${u}`;
    const adminNotes = async () => (await svc.sync(await as('admin'))).notifications.map((n) => n.text).join(' | ');
    assert.equal((await svc.saveExperience(await as('ana'), { id: bid('ana'), text: 'A good talk.', kind: 'experience' })).ok, true);
    assert.equal((await svc.saveExperience(await as('ben'), { id: bid('ben'), text: 'The cart wheel is loose.', kind: 'concern' })).ok, true);
    assert.doesNotMatch(await adminNotes(), /ana Santos|ben Santos/, 'coordinators are not notified of experiences or concerns');
    assert.equal((await svc.saveExperience(await as('cora'), { id: bid('cora'), text: 'Someone pushed the cart over.', kind: 'incident' })).ok, true);
    assert.match(await adminNotes(), /cora Santos reported an INCIDENT/);
    // A further report on the same duty is kept next to the first; the same one sent twice is kept once.
    assert.equal((await svc.addReport(await as('ben'), { id: bid('ben'), text: 'The wheel came off.', kind: 'incident' })).ok, true);
    assert.equal((await svc.addReport(await as('ben'), { id: bid('ben'), text: 'The wheel came off.', kind: 'incident' })).ok, true);
    assert.equal((await adminNotes()).match(/ben Santos reported an INCIDENT/g).length, 1);
    const asAdmin = async (u) => (await svc.sync(await as('admin'))).bookings.find((b) => b.id === bid(u));
    assert.deepEqual((await asAdmin('ben')).reports.map((r) => [r.kind, r.text]), [['concern', 'The cart wheel is loose.'], ['incident', 'The wheel came off.']]);
    // Apps older than 1.6.0 read one report per duty (the latest) and send theirs under the old name.
    const seen = (await svc.sync(await as('admin'))).bookings.filter((b) => b.experience).map((b) => [b.userId, b.experienceKind]).sort();
    assert.deepEqual(seen, [['ana', 'experience'], ['ben', 'incident'], ['cora', 'incident']]);
    assert.equal((await svc.saveExperience(await as('ana'), { id: bid('ana'), text: 'x', kind: 'nonsense' })).ok, true);
    assert.equal((await repo.getBooking(bid('ana'))).reports.at(-1).kind, 'experience');
    // A report stored before 1.6.0 is the first of the duty's reports.
    await repo.patchBooking(await repo.getBooking(bid('cora')), { reports: null, experience: 'Old style.', experienceKind: 'concern', experienceAt: '2026-12-09T03:00:00.000Z' });
    assert.equal((await svc.addReport(await as('cora'), { id: bid('cora'), text: 'And one more.', kind: 'experience' })).ok, true);
    assert.deepEqual((await asAdmin('cora')).reports.map((r) => [r.kind, r.text]), [['concern', 'Old style.'], ['experience', 'And one more.']]);
    // Up to ten on one duty; the limit is the server's, against spam.
    for (let i = 3; i <= 10; i++) assert.equal((await svc.addReport(await as('ana'), { id: bid('ana'), text: `Report ${i}`, kind: 'concern' })).ok, true);
    assert.match((await svc.addReport(await as('ana'), { id: bid('ana'), text: 'One more', kind: 'concern' })).error, /most reports allowed/);
    assert.equal((await asAdmin('ana')).reports.length, 10);

    // Total placements: a number the volunteer enters for their own duty, read by those who read reports.
    assert.match((await svc.savePlacements(await as('ben'), { id: bid('ana'), placements: 3 })).error, /permission/);
    for (const bad of [-1, 1.5, '', 'many', 1000]) assert.match((await svc.savePlacements(await as('ana'), { id: bid('ana'), placements: bad })).error, /number from 0 to 999/);
    assert.equal((await svc.savePlacements(await as('ana'), { id: bid('ana'), placements: '4' })).ok, true);
    assert.equal((await asAdmin('ana')).placements, 4);
    const asBen = (await svc.sync(await as('ben'))).bookings.find((b) => b.id === bid('ana'));
    assert.deepEqual([asBen.placements, asBen.reports], [undefined, undefined], 'not a teammate');
    assert.equal((await svc.savePlacements(await as('ana'), { id: bid('ana'), placements: 0 })).ok, true);
    assert.equal((await asAdmin('ana')).placements, 0);

    // Photos: saved only by the person, read by them and whoever manages them, kept off the list of people.
    const PHOTO = `data:image/jpeg;base64,${'A'.repeat(400)}`;
    assert.match((await svc.savePhoto(await as('ben'), { userId: 'ana', photo: PHOTO })).error, /Only the volunteer/);
    assert.match((await svc.savePhoto(await as('ana'), { photo: 'data:text/html;base64,AAAA' })).error, /could not be used/);
    assert.match((await svc.savePhoto(await as('ana'), { photo: `data:image/jpeg;base64,${'A'.repeat(200_001)}` })).error, /could not be used/);
    assert.equal((await svc.savePhoto(await as('ana'), { photo: PHOTO })).ok, true);
    assert.equal((await svc.getPhoto(await as('ana'), {})).photo, PHOTO);
    assert.equal((await svc.getPhoto(await as('admin'), { userId: 'ana' })).photo, PHOTO);
    assert.match((await svc.getPhoto(await as('ben'), { userId: 'ana' })).error, /permission/);
    const listed = (await svc.sync(await as('admin'))).users.find((u) => u.id === 'ana');
    assert.ok(listed.photoAt && !JSON.stringify(listed).includes('base64'), 'the list of people says there is a photo, without the picture');
    assert.equal((await svc.sync(await as('ben'))).users.find((u) => u.id === 'ana').photoAt, undefined, 'teammates are not told');
    // Saving the profile keeps the photo; a manager can neither replace nor remove it; an empty one from the person removes it.
    assert.equal((await svc.saveUser(await as('ana'), { user: { ...(await repo.getUser('ana')), mobile: '0917 111 2222' } })).ok, true);
    assert.equal((await svc.getPhoto(await as('ana'), {})).photo, PHOTO);
    for (const who of ['admin', 'key']) {
      assert.match((await svc.savePhoto(await as(who), { userId: 'ana', photo: `${PHOTO}BBBB` })).error, /Only the volunteer/);
      assert.match((await svc.savePhoto(await as(who), { userId: 'ana', photo: '' })).error, /Only the volunteer/);
    }
    assert.equal((await svc.getPhoto(await as('ana'), {})).photo, PHOTO);
    assert.equal((await svc.savePhoto(await as('ana'), { photo: '' })).ok, true);
    assert.deepEqual([(await svc.getPhoto(await as('ana'), {})).photo, (await repo.getUser('ana')).photoAt, await repo.getPhoto('ana')], ['', '', null]);

    // A location's number of carts.
    assert.equal((await repo.getLocation(id)).carts, 0, 'not recorded');
    assert.equal((await svc.saveLocation(await as('admin'), { location: { ...(await repo.getLocation(id)), carts: 3 } })).location.carts, 3);

    // Removing an event date cancels what is still to come on it.
    const later = addDaysISO(NEXT, 7);
    await svc.addEvent(await as('admin'), { locationId: id, date: later, capacity: 3 });
    await svc.book(await as('admin'), { locationId: id, date: later, slot: SLOT, userId: 'dan' });
    assert.equal((await svc.removeEvent(await as('admin'), { locationId: id, date: later })).ok, true);
    assert.equal((await repo.listBookings(later, later)).length, 0);
    assert.ok((await svc.sync(await as('dan'))).notifications.some((n) => /Event date removed/.test(n.text)));
  });
}

test('e-mail content is escaped and links into the app', () => {
  const m = renderMail({ subject: 'New shift: <TDM>', text: 'Bring "water" & a hat.', link: 'my-shifts' }, 'https://smpw.zealient.dev/');
  assert.match(m.text, /Open in the SMPW app: https:\/\/smpw\.zealient\.dev\/open\?to=my-shifts/);
  assert.match(m.html, /New shift: &lt;TDM&gt;/);
  assert.match(m.html, /Bring &quot;water&quot; &amp; a hat\./);
  assert.match(m.html, /href="https:\/\/smpw\.zealient\.dev\/open\?to=my-shifts"/);
  assert.match(renderMail({ subject: 's', text: 't', link: 'volunteers?status=pending' }, 'https://x').text, /\/open\?to=volunteers%3Fstatus%3Dpending/);
});

test('the welcome e-mail leads to the install page', () => {
  const m = renderMail({ subject: 's', text: 'Steps:\n1. <Install>', link: 'schedule', install: true }, 'https://smpw.zealient.dev/');
  assert.match(m.text, /Get the SMPW app: https:\/\/smpw\.zealient\.dev\/get\n/);
  assert.match(m.html, /href="https:\/\/smpw\.zealient\.dev\/get"[^>]*>Get the SMPW app<\/a>/);
  assert.match(m.html, /Steps:<br>1\. &lt;Install&gt;/);
  for (const part of [m.text, m.html]) assert.doesNotMatch(part, /Open in the SMPW app|\/open|website/);
});

// Runs the scripts of links/get.html as a phone or computer would, with these store links filled in.
function openGetPage(navigator, links = {}) {
  const html = readFileSync(new URL('../links/get.html', import.meta.url), 'utf8');
  const els = Object.fromEntries([...html.matchAll(/<(?:p|a)\b[^>]*\bid="(\w+)"[^>]*>/g)]
    .map(([tag, id]) => [id, { hidden: / hidden/.test(tag), href: '', removeAttribute() {} }]));
  let sentTo = '';
  const context = vm.createContext({ navigator: { maxTouchPoints: 0, platform: '', ...navigator },
    document: { getElementById: (id) => els[id] }, location: { replace: (url) => { sentTo = url; } } });
  const [stores, page] = [...html.matchAll(/<script>([^]*?)<\/script>/g)].map((m) => m[1]);
  vm.runInContext(stores, context);
  Object.assign(context.STORES, links);
  vm.runInContext(page, context);
  return { sentTo, shown: ['phone', 'computer', 'soon'].filter((id) => !els[id].hidden), buttons: [els.ios.href, els.android.href] };
}

test('the install page sends each phone to its own store, and a computer nowhere', () => {
  const ios = 'https://apps.apple.com/app/id1';
  const android = 'https://play.google.com/store/apps/details?id=x';
  const both = { ios, android };
  const iphone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 };
  const ipad = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 };
  const pixel = { userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 9)', platform: 'Linux armv8l', maxTouchPoints: 5 };
  const mac = { ...ipad, maxTouchPoints: 0 };
  const windows = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', platform: 'Win32', maxTouchPoints: 10 };
  for (const [device, store] of [[iphone, ios], [ipad, ios], [pixel, android]]) {
    assert.deepEqual(openGetPage(device, both), { sentTo: store, shown: ['phone'], buttons: [ios, android] });
    assert.deepEqual(openGetPage(device, { ios: '', android: '' }), { sentTo: '', shown: ['soon'], buttons: ['', ''] });
  }
  for (const device of [mac, windows]) {
    assert.deepEqual(openGetPage(device, both), { sentTo: '', shown: ['computer'], buttons: [ios, android] });
    assert.deepEqual(openGetPage(device, { ios: '', android: '' }), { sentTo: '', shown: ['computer', 'soon'], buttons: ['', ''] });
  }
  // Only one store ready: its phones go there, the others wait.
  assert.equal(openGetPage(iphone, { ios, android: '' }).sentTo, ios);
  assert.deepEqual(openGetPage(pixel, { ios, android: '' }), { sentTo: '', shown: ['soon'], buttons: [ios, ''] });
});

test('the install page has no other links, and never opens the app', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.deepEqual([...read('links/get.html').matchAll(/<a\b[^>]*>([^<]*)/g)].map((m) => m[1]), ['Get it on iPhone', 'Get it on Android']);
  assert.match(read('links/open.html'), /No app yet\? <a href="\/get">/);
  for (const f of ['links/apple-app-site-association.json', 'links/assetlinks.json']) assert.doesNotMatch(read(f), /\/get/, f);
});

test('the sign-in account is deleted by e-mail address, in the one user pool', async () => {
  const sent = [];
  let error = null;
  const client = { send: async (c) => { sent.push(c.input); if (error) throw error; } };
  const deleteSignIn = createDeleteSignIn({ userPoolId: 'pool-1', client });
  await deleteSignIn('ana@example.com');
  assert.deepEqual(sent, [{ UserPoolId: 'pool-1', Username: 'ana@example.com' }]);
  error = Object.assign(new Error('User does not exist.'), { name: 'UserNotFoundException' });
  await deleteSignIn('never-signed-in@example.com');
  error = Object.assign(new Error('no'), { name: 'AccessDeniedException' });
  await assert.rejects(deleteSignIn('ana@example.com'), /no/);
  await assert.rejects(createDeleteSignIn({ userPoolId: '', client })('ana@example.com'), /USER_POOL_ID/);
});

test('the API takes consent only from the signed-in person', async () => {
  const repo = await memory();
  await repo.putUser(person('ana'), '');
  const handle = createApi(repo, {});
  assert.equal((await handle({ email: '', action: 'giveConsent', args: { agree: true, version: NOTICE_VERSION } })).status, 401);
  assert.equal((await handle({ email: 'ana@example.com', action: 'giveConsent', args: { agree: true, version: NOTICE_VERSION } })).body.ok, true);
  assert.equal(hasAgreed(await repo.getUser('ana')), true);
});

test('the notice shows the version people agree to, and nothing is fetched from Google', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.match(read('links/privacy.html'), new RegExp(`Version ${NOTICE_VERSION}, last updated`));
  for (const f of ['index.html', 'css/styles.css', 'links/privacy.html', 'links/open.html', 'links/get.html']) assert.doesNotMatch(read(f), /googleapis|gstatic/, f);
  for (const [, file] of read('css/styles.css').matchAll(/url\('\.\.\/([^']+)'\)/g)) assert.ok(read(file).length, file);
});
