// Sample data for the demo and for local development. Locations and congregations follow the SMPW
// Angeles City key-person sheet; every person named here is fictional.
import { addDaysISO, dayOfWeek, slotsOverlap, todayManila, weekStartISO } from './shared/dates.js';
import { DEFAULT_SETTINGS, bookingId } from './shared/rules.js';

export const DATA_VERSION = 3;

export const DEFAULT_SLOTS = ['07:00-09:00', '09:00-11:00', '14:00-16:00', '16:00-18:00'];

export const LOCATIONS = [
  {
    id: 'tdm',
    name: 'Tarlac Downtown Market',
    keyPersons: ['Andres Villanueva', 'Marco Delgado'],
    congregations: ['Aguso', 'Balete East', 'Balete West', 'Care', 'Dolores Tarlac', 'Maliwalo', 'Matatalaib',
      'Molave', 'Poblacion', 'San Miguel', 'Sapang Tagalog', 'Burot', 'Murcia'],
  },
  {
    id: 'cpm',
    name: 'Capas Public Market',
    keyPersons: ['Benjamin Soriano', 'Joshua Ramos'],
    congregations: ['Bayan', 'Doña Lutgarda', 'Madera', 'Mt. View', 'New Clark City', "O'donnel", 'Central', 'Manga'],
  },
  {
    id: 'cmh',
    name: 'Concepcion Municipal Hall',
    keyPersons: ['Samuel Medina', 'Tomas Aguilar'],
    congregations: ['Yanca', 'Green Village', 'Rose Park', 'Sta. Rosa', 'Jefmin', 'Caluluan', 'Pando', 'Comillas', 'Parang'],
  },
  {
    id: 'psau',
    name: 'Pampanga State Agricultural University',
    keyPersons: ['Nathan Robles'],
    congregations: ['San Nicolas', 'Marvea', 'Northwest', 'Sta. Lucia', 'Bamban', 'Dolores Magalang', 'Escaler'],
  },
  {
    id: 'ncc',
    name: 'New Clark City',
    keyPersons: ['Elias Cortez'],
    congregations: [],
    openToAll: true,
    note: 'All congregations in TL3, TL4 & TL5',
  },
];

// Deterministic PRNG so the demo looks the same on every reset.
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST_M = ['Juan', 'Jose', 'Paolo', 'Rafael', 'Miguel', 'Carlo', 'Andres', 'Daniel', 'Joel', 'Ramon', 'Noel', 'Elmer', 'Rodel', 'Arnel'];
const FIRST_F = ['Maria', 'Ana', 'Grace', 'Joy', 'Liza', 'Carmela', 'Rosa', 'Kristine', 'Angela', 'Faith', 'Lorna', 'Mae', 'Rhea', 'Divina'];
const LAST = ['Santos', 'Reyes', 'Bautista', 'Torres', 'Navarro', 'Dizon', 'Manalo', 'Lacson', 'Pineda', 'Tolentino',
  'Aquino', 'Yabut', 'Castro', 'Lugtu', 'Sison', 'Salonga', 'Tuazon', 'Gatdula', 'Mercado', 'Ocampo'];
const AVAIL = ['M', 'A', 'E', 'H', 'F', 'NA'];

const congregationLocation = (cong) => LOCATIONS.find((l) => l.congregations.includes(cong))?.id || 'ncc';
const emailOf = (name) => `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`;

function person(rand, i, cong) {
  const male = rand() < 0.5;
  const first = (male ? FIRST_M : FIRST_F)[Math.floor(rand() * 14)];
  const last = LAST[(i * 7 + Math.floor(rand() * 20)) % LAST.length];
  const availability = {};
  for (const d of ['mon', 'tue', 'wed', 'thu', 'fri']) availability[d] = AVAIL[Math.floor(rand() * AVAIL.length)];
  return {
    firstName: first,
    lastName: last,
    middleInitial: 'ABCDEGLMRS'[Math.floor(rand() * 10)],
    name: `${first} ${last}`,
    gender: male ? 'M' : 'F',
    // Derived from i, not rand(), so adding it left the rest of the seed unchanged. Spans 1950-2011: minors to seniors.
    birthdate: `${1950 + ((i * 13) % 62)}-${String(((i * 5) % 12) + 1).padStart(2, '0')}-${String(((i * 7) % 28) + 1).padStart(2, '0')}`,
    email: `${first}.${last}${i}@example.com`.toLowerCase(),
    mobile: `0917 ${String(1000000 + Math.floor(rand() * 8999999)).replace(/(\d{3})(\d{4})/, '$1 $2')}`,
    congregation: cong,
    homeLocationId: congregationLocation(cong),
    servingAs: [rand() < 0.4 ? 'Regular Pioneer (RP)' : 'Publisher', ...(male && rand() < 0.3 ? ['Elder'] : [])],
    availability,
    weekendSat: Math.floor(rand() * 5),
    weekendSun: Math.floor(rand() * 3),
  };
}

export function buildSeed() {
  const rand = mulberry32(7303);
  const now = new Date().toISOString();
  const locations = LOCATIONS.map(({ note, ...l }) => ({
    ...l,
    address: '',
    notes: note || '',
    active: true,
    days: l.id === 'ncc' ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6],
    slots: [...DEFAULT_SLOTS],
    capacity: 3,
    minPerShift: 2,
    closures: [],
  }));

  let staffCount = 0;
  const staff = (id, name, role, locationIds) => {
    const [firstName, ...rest] = name.split(' ');
    return {
      id, name, firstName, lastName: rest.join(' '), role, status: 'approved', email: emailOf(name), congregation: '',
      mobile: `0918 555 01${String(staffCount++).padStart(2, '0')}`,
      homeLocationId: locationIds[0] ?? null, locationIds, createdAt: now,
    };
  };
  const users = [
    staff('u-admin', 'SMPW Coordinator', 'admin', []),
    staff('u-simon', 'Simon Herrera', 'admin', []),
  ];
  for (const l of LOCATIONS) {
    for (const kp of l.keyPersons) users.push(staff(`u-${kp.toLowerCase().replace(/[^a-z]+/g, '-')}`, kp, 'keyman', [l.id]));
  }

  let n = 0;
  const allCongs = LOCATIONS.flatMap((l) => l.congregations);
  for (const l of LOCATIONS) {
    const pool = l.congregations.length ? l.congregations : allCongs;
    for (let k = 0; k < 12; k++) {
      const p = person(rand, n++, pool[Math.floor(rand() * pool.length)]);
      users.push({ id: `u-v${n}`, role: 'volunteer', status: 'approved', source: 'keyman', locationIds: [], s73ApprovedDate: '2026-09-01', createdAt: now, ...p });
    }
  }
  // Two self-registered applicants awaiting approval.
  for (const cong of ['Molave', 'Rose Park']) {
    const p = person(rand, n++, cong);
    users.push({ id: `u-v${n}`, role: 'volunteer', status: 'pending', source: 'self', locationIds: [], privacyConsent: true, privacyConsentAt: now, createdAt: now, ...p });
  }

  // Bookings for last week through next week.
  const bookings = [];
  const approved = users.filter((u) => u.role === 'volunteer' && u.status === 'approved');
  const start = addDaysISO(weekStartISO(todayManila()), -7);
  for (let i = 0; i < 21; i++) {
    const date = addDaysISO(start, i);
    const wk = weekStartISO(date);
    for (const loc of locations) {
      if (!loc.days.includes(dayOfWeek(date))) continue;
      const pool = loc.openToAll ? approved : approved.filter((u) => u.homeLocationId === loc.id);
      for (const slot of loc.slots) {
        const r = rand();
        const want = r < 0.25 ? 0 : r < 0.45 ? 1 : r < 0.8 ? 2 : 3;
        const picked = new Set();
        for (let t = 0; t < 10 && picked.size < want; t++) {
          const u = pool[Math.floor(rand() * pool.length)];
          const busy = bookings.some((b) => b.userId === u.id && b.date === date && slotsOverlap(b.slot, slot)) ||
            bookings.filter((b) => b.userId === u.id && weekStartISO(b.date) === wk).length >= 3;
          if (!busy) picked.add(u.id);
        }
        for (const userId of picked) {
          const b = { locationId: loc.id, date, slot, userId, createdBy: userId, createdAt: now };
          bookings.push({ id: bookingId(b), ...b });
        }
      }
    }
  }

  const notifications = [];
  const note = (userId, text, link) => notifications.push({ id: `n-seed-${notifications.length}`, userId, createdAt: now, text, link });
  for (const u of users.filter((x) => x.role !== 'volunteer')) {
    note(u.id, 'Welcome to the SMPW scheduler. Explore the schedule, volunteers and reports.', 'dashboard');
  }
  for (const p of users.filter((x) => x.status === 'pending')) {
    for (const k of users.filter((x) => x.role === 'admin' || x.locationIds?.includes(p.homeLocationId))) {
      note(k.id, `New volunteer sign-up: ${p.name} (${p.congregation}) is awaiting approval.`, 'volunteers?status=pending');
    }
  }

  return {
    version: DATA_VERSION,
    createdAt: now,
    settings: { ...DEFAULT_SETTINGS },
    locations,
    users,
    bookings,
    notifications,
  };
}
