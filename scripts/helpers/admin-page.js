// Opens the real admin.html in Chromium with an in-memory Firebase stand-in.
// Nothing leaves the machine except Google Fonts: every other request is aborted.

/* global window, document */

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ADMIN_HTML = path.join(__dirname, '..', '..', 'admin.html');
const SCRIPTS = path.join(__dirname, '..', '..', 'js');

function sampleData() {
  const names = ['Nguyễn Văn An', 'Trần Thị Bình', 'Lê Hoàng Cường', 'Phạm Minh Đức', 'Võ Thị Ánh Ngọc', 'Đặng Quốc Hưng', 'Bùi Thanh Hà', 'Hồ Ngọc Khánh'];
  const matches = [];
  for (let a = 0; a < 4; a++) {
    for (let b = a + 1; b < 4; b++) {
      const done = matches.length < 2;
      matches.push({
        id: 'm' + matches.length, event_id: 'e1', group_id: 'g1', round_type: 'group',
        team_a_id: 'r' + a, team_b_id: 'r' + b, status: done ? 'completed' : 'scheduled',
        score_a: done ? 11 : null, score_b: done ? 7 : null, winner_id: done ? 'r' + a : null,
        court_number: null, scheduled_time: null,
      });
    }
  }
  return {
    players: names.map((full_name, i) => ({
      id: 'p' + i, full_name, club: 'CLB mẫu', gender: i % 2 ? 'female' : 'male', amz_rating: 3 + i / 10,
      elo_score: 1000 + i * 12, created_at: `2026-12-${10 + i}T01:00:00Z`,
    })),
    player_contacts: [],
    config: [],
    tournaments: [{ id: 't1', name: 'Giải mẫu tháng 12', start_date: '2026-12-27', end_date: '2026-12-27', court_count: 8, status: 'open' }],
    events: [{ id: 'e1', tournament_id: 't1', name: 'Đôi nam nữ 3.5', event_type: 'mixed', status: 'open' }],
    groups: [{ id: 'g1', event_id: 'e1', name: 'Bảng A', group_order: 1, team_ids: ['r0', 'r1', 'r2', 'r3'] }],
    registrations: [0, 1, 2, 3].map((i) => ({
      id: 'r' + i, event_id: 'e1', player_1_id: 'p' + i * 2, player_2_id: 'p' + (i * 2 + 1),
      payment_status: i < 3 ? 'paid' : 'pending', status: i < 3 ? 'confirmed' : 'pending',
      checkin_status: i === 0 ? 'checked_in' : 'pending', seed_number: null, created_at: '2026-12-20T01:00:00Z',
    })),
    matches,
    web_registrations: [0, 1, 2].map((i) => ({
      id: 'w' + i, tournament_id: 't1', event_id: 'e1', event_name: 'Đôi nam nữ 3.5', player_name: 'Đơn mẫu ' + (i + 1),
      player_phone: '0900000000', partner_name: 'Đồng đội mẫu', level: '3.0', status: 'pending', created_at: '2026-12-25T01:00:00Z',
    })),
  };
}

// Behaves like Firestore where the admin code depends on it: writes change the store, a batch or
// transaction applies all its writes or none, and a transaction may not read after its first write.
// Tests edit window.__store to act as another device and set window.__offline to cut the network.
// window.__beforeCommit runs once just before the next batch or transaction; window.__loseReply makes the
// next transaction commit, lose the answer and run again, as the real SDK does. window.__delay (ms) slows
// every write. Queries return documents by id, not in the order they were added.
// window.__push() tells the live listeners about a direct edit of the store; window.__denied lists the
// collections whose rules are not published yet.
function firebaseStub(store) {
  window.__writes = [];
  window.__store = store;
  window.__offline = false;
  window.__denied = window.__denied || [];
  const listeners = [];
  window.__push = () => listeners.forEach((tell) => setTimeout(tell, 0));
  let nextId = 0;
  const slow = () => window.__delay && new Promise((resolve) => setTimeout(resolve, window.__delay));
  const online = () => { if (window.__offline) throw new Error('mất mạng (giả lập)'); };
  const rows = (col) => (store[col] = store[col] || []);
  const find = (ref) => rows(ref.col).find((x) => x.id === ref.id);
  const withoutId = (row) => { const copy = Object.assign({}, row); delete copy.id; return copy; };
  const snapshot = (ref) => { const row = find(ref); return { exists: !!row, id: ref.id, data: () => (row ? withoutId(row) : undefined) }; };
  const apply = ({ op, ref, data }) => {
    window.__writes.push({ op, col: ref.col, id: ref.id, data });
    const row = find(ref);
    if (op === 'update') Object.keys(data).forEach((key) => {
      const steps = key.split('.'), last = steps.pop();
      const target = steps.reduce((o, k) => (o[k] = o[k] || {}), row);
      if (steps.length && data[key] === 'deleted') delete target[last]; else target[last] = data[key];
    });
    else {
      if (row) rows(ref.col).splice(rows(ref.col).indexOf(row), 1);
      if (op !== 'delete') rows(ref.col).push(Object.assign({}, data, { id: ref.id }));
    }
  };
  const commit = (ops) => {
    online();
    if (ops.length > 500) throw new Error('quá 500 lần ghi');
    ops.forEach(({ op, ref }) => { if (op === 'update' && !find(ref)) throw new Error('No document to update: ' + ref.col + '/' + ref.id); });
    ops.forEach(apply);
    window.__push();
  };
  const docRef = (col, id) => {
    const ref = {
      col, id,
      collection: (sub) => collection(col + '/' + id + '/' + sub),
      get: async () => { online(); return snapshot(ref); },
      set: async (data) => { await slow(); commit([{ op: 'set', ref, data }]); },
      update: async (data) => { await slow(); commit([{ op: 'update', ref, data }]); },
      delete: async () => commit([{ op: 'delete', ref }]),
    };
    return ref;
  };
  const query = (col, matches) => ({
    limit() { return this; },
    where: (field, op, value) => {
      if (op !== '==' && op !== 'in') throw new Error('where chỉ hỗ trợ == và in');
      return query(col, (row) => matches(row) && (op === 'in' ? value.includes(row[field]) : row[field] === value));
    },
    onSnapshot(next, fail) {
      let last = null;
      const tell = () => {
        if (window.__denied.includes(col)) { listeners.splice(listeners.indexOf(tell), 1); fail(new Error('permission-denied')); return; }
        this.get().then((snap) => {
          const now = JSON.stringify(snap.docs.map((d) => [d.id, d.data()]));
          if (now !== last) { last = now; next(snap); }
        }, () => {});
      };
      listeners.push(tell);
      setTimeout(tell, 0);
      return () => listeners.splice(listeners.indexOf(tell), 1);
    },
    get: async () => { online(); if (window.__denied.includes(col)) throw new Error('permission-denied'); return { docs: rows(col).filter(matches).sort((a, b) => (a.id < b.id ? -1 : 1)).map((row) => ({ id: row.id, ref: docRef(col, row.id), data: () => withoutId(row) })) }; },
  });
  const collection = (col) => Object.assign(query(col, () => true), {
    doc: (id) => docRef(col, id || 'new' + nextId++),
    add: async (data) => { const ref = docRef(col, 'new' + nextId++); await slow(); commit([{ op: 'add', ref, data }]); return ref; },
  });
  const writer = (ops) => ({
    set: (ref, data) => { ops.push({ op: 'set', ref, data }); },
    update: (ref, data) => { ops.push({ op: 'update', ref, data }); },
    delete: (ref) => { ops.push({ op: 'delete', ref }); },
  });
  const interleave = () => { const other = window.__beforeCommit; window.__beforeCommit = null; if (other) other(); };
  const batch = () => { const ops = []; return Object.assign(writer(ops), { commit: async () => { interleave(); commit(ops); } }); };
  const runTransaction = async (fn) => {
    await slow();
    online();
    interleave();
    const ops = [];
    const result = await fn(Object.assign(writer(ops), {
      get: async (ref) => {
        if (ops.length) throw new Error('Firestore transactions require all reads to be executed before all writes.');
        online();
        return snapshot(ref);
      },
    }));
    commit(ops);
    if (window.__loseReply) { window.__loseReply = false; return runTransaction(fn); }
    return result;
  };
  const auth = { currentUser: { uid: 'demo', email: 'demo@amz.test' }, onAuthStateChanged: (cb) => setTimeout(() => cb(auth.currentUser), 0), signOut: async () => {} };
  const firestore = () => ({ collection, batch, runTransaction });
  firestore.FieldValue = { serverTimestamp: () => 'server-time', delete: () => 'deleted' };
  window.firebase = { initializeApp() {}, auth: () => auth, firestore };
}

let browserPromise;

async function openAdmin({ width, height, data, drawCoreStatus = 200 }) {
  browserPromise = browserPromise || chromium.launch();
  const context = await (await browserPromise).newContext({ viewport: { width, height } });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.dialogs = [];
  page.on('dialog', (d) => { page.dialogs.push(d.message()); d.accept(); });
  const store = Object.assign(sampleData(), data);
  const stub = `(${firebaseStub})(${JSON.stringify(store)});`;
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url === 'http://amz.test/admin.html') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(ADMIN_HTML, 'utf8') });
    const script = /^http:\/\/amz\.test\/js\/(admin-(?:draw-core|tournament|bracket|matches|qr|incident|referee|courts|show|public|honor)\.js|referee-core\.js|honor-card\.js)$/.exec(url);
    if (script) {
      const status = script[1] === 'admin-draw-core.js' ? drawCoreStatus : 200;
      return route.fulfill({ status, contentType: 'text/javascript; charset=utf-8', body: status === 200 ? fs.readFileSync(path.join(SCRIPTS, script[1]), 'utf8') : '' });
    }
    const picture = /^http:\/\/amz\.test\/(logo\.webp|images\/vinh-danh\/\w+\.webp)$/.exec(url);
    if (picture) return route.fulfill({ contentType: 'image/webp', body: fs.readFileSync(path.join(SCRIPTS, '..', picture[1])) });
    if (url.includes('firebase-app-compat')) return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: stub });
    if (url.includes('firebasejs')) return route.fulfill({ contentType: 'text/javascript', body: '' });
    if (url.startsWith('http://amz.test/data/videos.json')) return route.fulfill({ contentType: 'application/json', body: '{"videos":[]}' });
    if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url)) return route.continue();
    return route.abort();
  });
  await page.goto('http://amz.test/admin.html');
  await page.waitForFunction(() => document.querySelector('#players-table tr'));
  return { page, errors, close: () => context.close() };
}

async function closeBrowser() {
  if (browserPromise) await (await browserPromise).close();
}

module.exports = { openAdmin, closeBrowser, sampleData };
