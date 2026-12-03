// Runs the service against the in-memory storage, and against DynamoDB as well when DYNAMO_ENDPOINT is set
// (e.g. DynamoDB Local in Docker: docker run -p 8001:8000 amazon/dynamodb-local).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRepo } from '../js/shared/memory-repo.js';
import { createService } from '../js/shared/service.js';
import { addDaysISO, dayOfWeek, slotStartMs, todayManila } from '../js/shared/dates.js';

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
  role: 'volunteer', status: 'approved', congregation: 'Molave', homeLocationId: 'tdm', locationIds: [], notes: 'private note', ...extra,
});

async function world(makeRepo, { selfBooking = true } = {}) {
  const repo = await makeRepo();
  let now = NOW;
  const svc = createService(repo, { clock: () => now });
  const days = [0, 1, 2, 3, 4, 5, 6];
  const loc = (id, extra = {}) => ({ id, name: id.toUpperCase(), days, slots: ['07:00-09:00', SLOT, '10:00-12:00'], capacity: 2, minPerShift: 2, congregations: [], keyPersons: [], closures: [], active: true, ...extra });
  await repo.putSettings({ selfBooking });
  await repo.putLocation(loc('tdm', { congregations: ['Molave'] }));
  await repo.putLocation(loc('cpm', { congregations: ['Bayan'] }));
  await repo.putLocation(loc('ncc', { openToAll: true }));
  const people = {
    admin: person('admin', { role: 'admin', congregation: '', homeLocationId: null }),
    key: person('key', { role: 'keyman', congregation: '', homeLocationId: 'tdm', locationIds: ['tdm'] }),
    ana: person('ana'), ben: person('ben'), cora: person('cora'),
    dan: person('dan', { congregation: 'Bayan', homeLocationId: 'cpm' }),
    pat: person('pat', { status: 'pending' }),
  };
  for (const u of Object.values(people)) assert.deepEqual(await repo.putUser(u, ''), { ok: true });
  const as = async (id) => ({ actor: await repo.getUser(id), email: `${id}@example.com` });
  return { repo, svc, as, setNow: (t) => { now = t; } };
}

const backends = [['memory', memory]];
if (process.env.DYNAMO_ENDPOINT) backends.push(['dynamodb', dynamo]);

for (const [name, makeRepo] of backends) {
  test(`${name}: booking rules`, async () => {
    const { svc, as } = await world(makeRepo);
    const shift = { locationId: 'tdm', date: NEXT, slot: SLOT };
    assert.equal(dayOfWeek(NEXT), 3);

    assert.equal((await svc.book(await as('ana'), { ...shift, userId: 'ana' })).ok, true);
    assert.match((await svc.book(await as('ana'), { ...shift, userId: 'ana' })).error, /already on this shift/);
    assert.match((await svc.book(await as('ana'), { ...shift, slot: '10:00-12:00', userId: 'ana' })).error, /already has a shift/);
    assert.match((await svc.book(await as('ana'), { ...shift, userId: 'ben' })).error, /Only the key person/);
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
    assert.match((await svc.book(await as('ana'), { ...shift, userId: 'ana' })).error, /arranged by your key person/);
    assert.equal((await svc.book(await as('key'), { ...shift, userId: 'ana' })).ok, true);
    assert.equal((await svc.book(await as('key'), { ...shift, userId: 'key' })).ok, true, 'a key person may book themselves');
    const ana = await svc.sync(await as('ana'));
    assert.equal(ana.settings.selfBooking, false);
    assert.deepEqual(ana.locations.find((l) => l.id === 'tdm').contacts, [{ name: 'key Santos', mobile: '0917 000 0000' }]);
    assert.deepEqual(ana.locations.find((l) => l.id === 'ncc').contacts, []);
    const r = await svc.saveUser(await as('ana'), { user: { id: 'ana', firstName: 'ana', lastName: 'Santos', congregation: 'Molave', servingAs: ['Elder', 'Bethel family member'], languages: 'x' } });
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
    assert.deepEqual(stranger.locations.map((l) => l.id).sort(), ['cpm', 'ncc', 'tdm']);
  });

  test(`${name}: who may change people`, async () => {
    const { svc, as, repo } = await world(makeRepo);
    const edit = async (who, user) => svc.saveUser(await as(who), { user });

    let r = await edit('ana', { id: 'ana', firstName: 'Ana', lastName: 'Santos', congregation: 'Molave', role: 'admin', status: 'inactive', email: 'x@example.com', notes: 'mine' });
    assert.equal(r.ok, true);
    assert.deepEqual([r.user.role, r.user.status, r.user.email, r.user.notes, r.user.firstName], ['volunteer', 'approved', 'ana@example.com', 'private note', 'Ana']);
    assert.match((await edit('ana', { id: 'ben', firstName: 'X', lastName: 'Y' })).error, /permission/);
    assert.match((await edit('key', { id: 'dan', firstName: 'X', lastName: 'Y', congregation: 'Bayan' })).error, /permission/);
    assert.match((await edit('key', { id: 'admin', firstName: 'X', lastName: 'Y' })).error, /permission/);
    r = await edit('key', { id: 'ben', firstName: 'ben', lastName: 'Santos', congregation: 'Molave', role: 'admin', notes: 'reliable' });
    assert.deepEqual([r.ok, r.user.role, r.user.notes], [true, 'volunteer', 'reliable']);
    assert.match((await edit('key', { firstName: 'New', lastName: 'Person', congregation: 'Bayan' })).error, /do not look after/);
    r = await edit('key', { firstName: 'New', lastName: 'Person', congregation: 'Molave', email: 'ana@example.com' });
    assert.match(r.error, /already uses this e-mail/);
    r = await edit('key', { firstName: 'New', lastName: 'Person', congregation: 'Molave', email: 'New@Example.com' });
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

  test(`${name}: sign-up, approval and deactivation`, async () => {
    const { svc, as, repo } = await world(makeRepo);
    const data = { firstName: 'Nina', lastName: 'Cruz', mobile: '0917 111 2222', congregation: 'Molave', email: 'spoof@example.com', privacyConsent: true };
    assert.match((await svc.submitApplication({ actor: null, email: 'nina@example.com' }, { data: { ...data, privacyConsent: false } })).error, /consent/);
    assert.match((await svc.submitApplication({ actor: null, email: 'ana@example.com' }, { data })).error, /already exists/);
    const r = await svc.submitApplication({ actor: null, email: 'nina@example.com' }, { data });
    assert.deepEqual([r.ok, r.user.status, r.user.email, r.user.role], [true, 'pending', 'nina@example.com', 'volunteer'], 'the signed-in address wins over the form');
    const nina = { actor: r.user, email: r.user.email };
    assert.match((await svc.submitApplication(nina, { data })).error, /already have an account/);
    assert.ok((await svc.sync(await as('key'))).notifications.some((n) => /Nina Cruz/.test(n.text)));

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
}
