// Opens the real admin.html in Chromium with an in-memory Firebase stand-in.
// Nothing leaves the machine except Google Fonts: every other request is aborted.

/* global window, document */

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ADMIN_HTML = path.join(__dirname, '..', '..', 'admin.html');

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

function firebaseStub(store) {
  window.__writes = [];
  let nextId = 0;
  const record = (op, col, id, data) => window.__writes.push({ op, col, id, data });
  const docRef = (col, id) => ({
    id,
    get: async () => {
      const row = (store[col] || []).find((x) => x.id === id);
      return { exists: !!row, id, data: () => row && Object.assign({}, row) };
    },
    set: async (data) => record('set', col, id, data),
    update: async (data) => record('update', col, id, data),
    delete: async () => record('delete', col, id),
  });
  const collection = (col) => ({
    limit() { return this; },
    doc: (id) => docRef(col, id || 'new' + nextId++),
    add: async (data) => { const id = 'new' + nextId++; record('add', col, id, data); return { id }; },
    get: async () => ({
      docs: (store[col] || []).map((row) => ({ id: row.id, data: () => { const copy = Object.assign({}, row); delete copy.id; return copy; } })),
    }),
  });
  const batch = () => {
    const queued = [];
    return {
      set: (ref, data) => queued.push(() => ref.set(data)),
      update: (ref, data) => queued.push(() => ref.update(data)),
      delete: (ref) => queued.push(() => ref.delete()),
      commit: async () => { for (const run of queued) await run(); },
    };
  };
  const auth = { currentUser: { uid: 'demo' }, onAuthStateChanged: (cb) => setTimeout(() => cb(auth.currentUser), 0), signOut: async () => {} };
  const firestore = () => ({ collection, batch });
  firestore.FieldValue = { serverTimestamp: () => 'server-time', delete: () => 'deleted' };
  window.firebase = { initializeApp() {}, auth: () => auth, firestore };
}

let browserPromise;

async function openAdmin({ width, height, data }) {
  browserPromise = browserPromise || chromium.launch();
  const context = await (await browserPromise).newContext({ viewport: { width, height } });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  const store = Object.assign(sampleData(), data);
  const stub = `(${firebaseStub})(${JSON.stringify(store)});`;
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url === 'http://amz.test/admin.html') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(ADMIN_HTML, 'utf8') });
    if (url.includes('firebase-app-compat')) return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: stub });
    if (url.includes('firebasejs')) return route.fulfill({ contentType: 'text/javascript', body: '' });
    if (url.startsWith('http://amz.test/data/videos.json')) return route.fulfill({ contentType: 'application/json', body: '{"videos":[]}' });
    if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url)) return route.continue();
    return route.abort();
  });
  await page.goto('http://amz.test/admin.html');
  await page.waitForFunction(() => document.querySelector('#regs-table tr'));
  return { page, errors, close: () => context.close() };
}

async function closeBrowser() {
  if (browserPromise) await (await browserPromise).close();
}

module.exports = { openAdmin, closeBrowser, sampleData };
