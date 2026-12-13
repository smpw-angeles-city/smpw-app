// Demo mode: the same service the server runs, over sample data kept in this browser's localStorage.
import { buildSeed, DATA_VERSION } from './seed.js';
import { createMemoryRepo } from './shared/memory-repo.js';
import { createService } from './shared/service.js';

const KEY = 'smpw-app-demo-v2';
const SESSION_KEY = 'smpw-app-session';
let memorySession = null;

function readLS(k) {
  try { return localStorage.getItem(k); } catch { return null; }
}
function writeLS(k, v) {
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch { /* storage unavailable: keep working in memory */ }
}

function loadDb() {
  const s = readLS(KEY);
  if (s) {
    try {
      const d = JSON.parse(s);
      if (d?.version === DATA_VERSION) return d;
    } catch { /* fall through to seed */ }
  }
  return buildSeed();
}

let db = loadDb();
const persist = () => writeLS(KEY, JSON.stringify(db));
persist();
const repo = createMemoryRepo(() => db, persist);
const service = createService(repo);
const sessionId = () => readLS(SESSION_KEY) ?? memorySession;

export const demoBackend = {
  signedIn: () => !!sessionId(),
  async call(action, args) {
    // Signing up always creates a new person, even while browsing as someone else.
    const actor = action === 'submitApplication' ? null : await repo.getUser(sessionId() || '');
    const r = await service[action]({ actor, email: '' }, args);
    if (action === 'submitApplication' && r.ok) this.login(r.user.id);
    return r;
  },
  profiles: () => db.users.map((u) => ({
    id: u.id, name: u.name, role: u.role, title: u.title || '', status: u.status, congregation: u.congregation,
    homeLocationId: u.homeLocationId, locationIds: u.locationIds,
  })),
  login(id) {
    memorySession = id;
    writeLS(SESSION_KEY, id);
  },
  logout() {
    memorySession = null;
    writeLS(SESSION_KEY, null);
  },
  exportJSON: () => JSON.stringify(db, null, 2),
  importJSON(text) {
    const d = JSON.parse(text);
    if (d?.version !== DATA_VERSION || !Array.isArray(d.users) || !Array.isArray(d.locations)) {
      throw new Error('This file is not an SMPW data export.');
    }
    db = d;
    persist();
  },
  reset() {
    db = buildSeed();
    persist();
  },
};
