// Reference data from the SMPW Angeles City key-person sheet, plus fictional demo volunteers.
import { toISO, addDays, startOfWeek, slotsOverlap } from './utils.js';

export const DATA_VERSION = 1;

export const DEFAULT_SLOTS = ['07:00-09:00', '09:00-11:00', '14:00-16:00', '16:00-18:00'];

export const LOCATIONS = [
  {
    id: 'tdm',
    name: 'Tarlac Downtown Market',
    keyPersons: ['Jonadab Cayabyab', 'Jharel Mendoza'],
    congregations: ['Aguso', 'Balete East', 'Balete West', 'Care', 'Dolores Tarlac', 'Maliwalo', 'Matatalaib',
      'Molave', 'Poblacion', 'San Miguel', 'Sapang Tagalog', 'Burot', 'Murcia'],
  },
  {
    id: 'cpm',
    name: 'Capas Public Market',
    keyPersons: ['Ronnie Nicolas', 'Jashel Cruz'],
    congregations: ['Bayan', 'Doña Lutgarda', 'Madera', 'Mt. View', 'New Clark City', "O'donnel", 'Central', 'Manga'],
  },
  {
    id: 'cmh',
    name: 'Concepcion Municipal Hall',
    keyPersons: ['Arlee Mabalot', 'Renz Gomez'],
    congregations: ['Yanca', 'Green Village', 'Rose Park', 'Sta. Rosa', 'Jefmin', 'Caluluan', 'Pando', 'Comillas', 'Parang'],
  },
  {
    id: 'psau',
    name: 'Pampanga State Agricultural University',
    keyPersons: ['Ryan Sinugbujan'],
    congregations: ['San Nicolas', 'Marvea', 'Northwest', 'Sta. Lucia', 'Bamban', 'Dolores Magalang', 'Escaler'],
  },
  {
    id: 'ncc',
    name: 'New Clark City',
    keyPersons: ['Kenneth Mallari'],
    congregations: [],
    openToAll: true,
    note: 'All congregations in TL3, TL4 & TL5',
  },
];

export const COMMITTEE = [
  { role: 'Logistics', people: ['Romel Sunga', 'Jonathan Garcia'] },
  { role: 'Technical / Data Management / Media', people: ['Franz Surla', 'Renz Gomez', 'Jonadab Cayabyab', 'Kenneth Mallari'] },
  { role: 'Permit', people: ['Salvador Galang', 'Jonathan Garcia', 'Franz Surla', 'Jharel Mendoza', 'Jonadab Cayabyab'] },
  { role: 'Circuit Overseer', people: ['Raymundo Baldos III – TL 3', 'Eustaquio Serrona – TL 4', 'Shem Reymundo – TL 5'] },
];

export const DEFAULT_SETTINGS = {
  allowAnyLocation: false, // volunteers may only self-book their home location and open-to-all locations
  maxShiftsPerWeek: 4, // per volunteer, self-booking only (0 = no limit)
  bookingWindowDays: 60,
  cancelCutoffHours: 12, // volunteers cannot self-cancel inside this window
};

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

export function congregationLocation(cong) {
  return LOCATIONS.find((l) => l.congregations.includes(cong))?.id || 'ncc';
}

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
    email: `${first}.${last}${i}@example.com`.toLowerCase(),
    mobile: `0917 ${String(1000000 + Math.floor(rand() * 8999999)).replace(/(\d{3})(\d{4})/, '$1 $2')}`,
    congregation: cong,
    homeLocationId: congregationLocation(cong),
    languages: rand() < 0.5 ? 'Tagalog, English' : 'Tagalog, Kapampangan, English',
    maritalStatus: rand() < 0.5 ? 'Married' : 'Single',
    servingAs: [rand() < 0.4 ? 'Regular pioneer' : 'Publisher', ...(male && rand() < 0.4 ? ['Ministerial servant'] : [])],
    willingDirection: 'Yes',
    pastSMPW: rand() < 0.3 ? 'Yes' : 'No',
    availability,
    weekendSat: Math.floor(rand() * 5),
    weekendSun: Math.floor(rand() * 3),
  };
}

export function buildSeed() {
  const rand = mulberry32(7303);
  const now = new Date().toISOString();
  const locations = LOCATIONS.map((l) => ({
    ...l,
    address: '',
    notes: l.note || '',
    active: true,
    days: l.id === 'ncc' ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6],
    slots: [...DEFAULT_SLOTS],
    capacity: 3,
    minPerShift: 2,
    closures: [],
  }));

  const users = [
    { id: 'u-admin', name: 'SMPW Coordinator', firstName: 'SMPW', lastName: 'Coordinator', role: 'admin', status: 'approved', email: 'coordinator@example.com', congregation: '', homeLocationId: null, locationIds: [] },
    { id: 'u-franz', name: 'Franz Surla', firstName: 'Franz', lastName: 'Surla', role: 'admin', status: 'approved', email: '', congregation: '', homeLocationId: null, locationIds: [] },
  ];
  for (const l of LOCATIONS) {
    for (const kp of l.keyPersons) {
      const [firstName, ...rest] = kp.split(' ');
      users.push({
        id: `u-${kp.toLowerCase().replace(/[^a-z]+/g, '-')}`,
        name: kp, firstName, lastName: rest.join(' '),
        role: 'keyman', status: 'approved', email: '', congregation: '',
        homeLocationId: l.id, locationIds: [l.id],
      });
    }
  }

  let n = 0;
  const allCongs = LOCATIONS.flatMap((l) => l.congregations);
  for (const l of LOCATIONS) {
    const pool = l.congregations.length ? l.congregations : allCongs;
    for (let k = 0; k < 12; k++) {
      const p = person(rand, n++, pool[Math.floor(rand() * pool.length)]);
      users.push({ id: `u-v${n}`, role: 'volunteer', status: 'approved', source: 'keyman', s73ApprovedDate: '2026-09-01', createdAt: now, ...p });
    }
  }
  // Two self-registered applicants awaiting approval.
  for (const cong of ['Molave', 'Rose Park']) {
    const p = person(rand, n++, cong);
    users.push({ id: `u-v${n}`, role: 'volunteer', status: 'pending', source: 'self', s73Status: 'approved', privacyConsent: true, privacyConsentAt: now, createdAt: now, ...p });
  }

  // Bookings for last week through next week.
  const bookings = [];
  const approved = users.filter((u) => u.role === 'volunteer' && u.status === 'approved');
  const start = addDays(startOfWeek(new Date()), -7);
  for (let i = 0; i < 21; i++) {
    const d = addDays(start, i);
    const date = toISO(d);
    for (const loc of locations) {
      if (!loc.days.includes(d.getDay())) continue;
      const pool = loc.openToAll ? approved : approved.filter((u) => u.homeLocationId === loc.id);
      for (const slot of loc.slots) {
        const r = rand();
        const want = r < 0.25 ? 0 : r < 0.45 ? 1 : r < 0.8 ? 2 : 3;
        const picked = new Set();
        for (let t = 0; t < 10 && picked.size < want; t++) {
          const u = pool[Math.floor(rand() * pool.length)];
          const wk = toISO(startOfWeek(d));
          const busy = bookings.some((b) => b.userId === u.id && b.date === date && slotsOverlap(b.slot, slot)) ||
            bookings.filter((b) => b.userId === u.id && toISO(startOfWeek(new Date(b.date + 'T00:00'))) === wk).length >= 3;
          if (!busy && !picked.has(u.id)) picked.add(u.id);
        }
        for (const userId of picked) {
          bookings.push({ id: `b-seed-${bookings.length}`, locationId: loc.id, date, slot, userId, createdBy: userId, createdAt: now });
        }
      }
    }
  }

  const notifications = [];
  for (const u of users.filter((x) => x.role !== 'volunteer')) {
    notifications.push({
      id: `n-seed-${notifications.length}`, userId: u.id, createdAt: now, read: false,
      text: 'Welcome to the SMPW scheduler concept. Explore the schedule, volunteers and reports.', link: 'dashboard',
    });
  }
  for (const p of users.filter((x) => x.status === 'pending')) {
    for (const k of users.filter((x) => x.role === 'admin' || x.locationIds?.includes(p.homeLocationId))) {
      notifications.push({
        id: `n-seed-${notifications.length}`, userId: k.id, createdAt: now, read: false,
        text: `New volunteer sign-up: ${p.name} (${p.congregation}) is awaiting approval.`, link: 'volunteers?status=pending',
      });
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
    committee: COMMITTEE,
  };
}
