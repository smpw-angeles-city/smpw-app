// Storage interface over a plain object. Used by the browser demo (saved to localStorage), the local
// development server and the tests. Records are copied in and out, as a real database would do.
const copy = (v) => (v == null ? v : structuredClone(v));

export function createMemoryRepo(getDb, onChange = () => {}) {
  let seq = 0;
  const done = (v) => {
    onChange();
    return v;
  };
  return {
    async getSettings() { return copy(getDb().settings); },
    async putSettings(s) { getDb().settings = copy(s); done(); },
    async getCongregationContacts() { return copy(getDb().congregationContacts ?? null); },
    async putCongregationContacts(c) { getDb().congregationContacts = copy(c); done(); },

    // Data saved before congregations were stored has no list yet.
    async listCongregations() { return copy(getDb().congregations || []); },
    async putCongregation(c) {
      const db = getDb();
      db.congregations = (db.congregations || []).filter((x) => x.id !== c.id);
      db.congregations.push(copy(c));
      done();
    },
    async deleteCongregation(id) {
      const db = getDb();
      db.congregations = (db.congregations || []).filter((x) => x.id !== id);
      done();
    },

    async listLocations() { return copy(getDb().locations); },
    async getLocation(id) { return copy(getDb().locations.find((l) => l.id === id) || null); },
    async putLocation(loc) {
      const db = getDb();
      const i = db.locations.findIndex((l) => l.id === loc.id);
      if (i >= 0) db.locations[i] = copy(loc);
      else db.locations.push(copy(loc));
      done();
    },

    async deleteLocation(id) {
      const db = getDb();
      db.locations = db.locations.filter((l) => l.id !== id);
      done();
    },

    async listUsers() { return copy(getDb().users); },
    async getUser(id) { return copy(getDb().users.find((u) => u.id === id) || null); },
    async getUserByEmail(email) {
      return copy((email && getDb().users.find((u) => u.email === email)) || null);
    },
    // An e-mail address identifies one person.
    async putUser(user) {
      const db = getDb();
      if (user.email && db.users.some((u) => u.email === user.email && u.id !== user.id)) return { ok: false };
      const i = db.users.findIndex((u) => u.id === user.id);
      if (i >= 0) db.users[i] = copy(user);
      else db.users.push(copy(user));
      return done({ ok: true });
    },
    async deleteUser(user) {
      const db = getDb();
      db.users = db.users.filter((u) => u.id !== user.id);
      done();
    },

    async listBookings(from, to) {
      return copy(getDb().bookings.filter((b) => b.date >= from && (!to || b.date <= to)));
    },
    async listUserBookings(userId) { return copy(getDb().bookings.filter((b) => b.userId === userId)); },
    async getBooking(id) { return copy(getDb().bookings.find((b) => b.id === id) || null); },
    async addBooking(b, capacity) {
      const db = getDb();
      const team = db.bookings.filter((x) => x.locationId === b.locationId && x.date === b.date && x.slot === b.slot);
      if (team.some((x) => x.userId === b.userId)) return 'duplicate';
      if (team.length >= capacity) return 'full';
      db.bookings.push(copy(b));
      return done('ok');
    },
    async removeBooking(b) {
      const db = getDb();
      const n = db.bookings.length;
      db.bookings = db.bookings.filter((x) => x.id !== b.id);
      return done(db.bookings.length < n);
    },
    // Changes fields of an existing booking; false when it is gone.
    async patchBooking(b, fields) {
      const x = getDb().bookings.find((y) => y.id === b.id);
      if (!x) return false;
      Object.assign(x, copy(fields));
      done();
      return true;
    },
    async markReminded(b) {
      const x = getDb().bookings.find((y) => y.id === b.id);
      if (x) x.reminded = true;
      done();
    },

    async addNotification(n) {
      const db = getDb();
      db.notifications.unshift({ ...n, id: `n-${Date.now().toString(36)}-${seq++}` });
      if (db.notifications.length > 1000) db.notifications.length = 1000;
      done();
    },
    async listNotifications(userId) {
      return copy(getDb().notifications.filter((n) => n.userId === userId).slice(0, 100));
    },
    async deleteNotifications(userId) {
      const db = getDb();
      db.notifications = db.notifications.filter((n) => n.userId !== userId);
      done();
    },

    // People's photos, as JPEG data URLs, by person. Data saved before this existed has none yet.
    async putPhoto(userId, photo) {
      const db = getDb();
      db.photos = { ...(db.photos || {}), [userId]: photo };
      done();
    },
    async getPhoto(userId) { return getDb().photos?.[userId] || null; },
    async deletePhoto(userId) {
      const db = getDb();
      if (db.photos) delete db.photos[userId];
      done();
    },

    // Phones that receive push notifications. Data saved before this existed has no list yet.
    async putDevice(d) {
      const db = getDb();
      db.devices = (db.devices || []).filter((x) => !(x.userId === d.userId && x.token === d.token));
      db.devices.push(copy(d));
      done();
    },
    async listDevices(userId) { return copy((getDb().devices || []).filter((d) => d.userId === userId)); },
    async deleteDevice(userId, token) {
      const db = getDb();
      db.devices = (db.devices || []).filter((x) => !(x.userId === userId && x.token === token));
      done();
    },
  };
}
