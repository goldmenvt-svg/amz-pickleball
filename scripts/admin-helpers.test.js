#!/usr/bin/env node
// Offline tests for the pure helper block in admin.html
// (between "// === ADMIN PURE HELPERS START ===" and "// === ADMIN PURE HELPERS END ===").
// Usage: node scripts/admin-helpers.test.js

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passCount = 0;
let failCount = 0;

function check(label, fn) {
  try {
    fn();
    passCount++;
    console.log(`PASS: ${label}`);
  } catch (err) {
    failCount++;
    console.log(`FAIL: ${label} — ${err.message}`);
  }
}

function loadHelpers() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
  const phoneLine = src.match(/^var PHONE_RE = .*$/m);
  const start = src.indexOf('// === ADMIN PURE HELPERS START ===');
  const end = src.indexOf('// === ADMIN PURE HELPERS END ===');
  if (!phoneLine || start === -1 || end === -1 || end < start) {
    throw new Error('Could not locate the pure helper block in admin.html');
  }
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(phoneLine[0] + '\n' + src.slice(start, end), sandbox);
  return sandbox;
}

const h = loadHelpers();
const plain = (v) => JSON.parse(JSON.stringify(v));
// Values created inside the vm context have a different Array prototype: compare by value.
const deq = (a, b, msg) => assert.deepStrictEqual(plain(a), plain(b), msg);

check('validPhone accepts Vietnamese mobile numbers with spaces/dots', () => {
  assert.strictEqual(h.validPhone('0914 859 927'), true);
  assert.strictEqual(h.validPhone('0381.234.567'), true);
  assert.strictEqual(h.validPhone('0791234567'), true);
});

check('validPhone rejects wrong prefix, length and embedded numbers', () => {
  assert.strictEqual(h.validPhone('0214859927'), false);
  assert.strictEqual(h.validPhone('091485992'), false);
  assert.strictEqual(h.validPhone('09148599271'), false);
  assert.strictEqual(h.validPhone('abc0914859927xyz'), false);
  assert.strictEqual(h.validPhone(''), false);
  assert.strictEqual(h.validPhone(null), false);
});

check('esc escapes HTML metacharacters including both quote types', () => {
  assert.strictEqual(h.esc(`<a href="x" title='y'>&</a>`),
    '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  assert.strictEqual(h.esc(null), '');
  assert.strictEqual(h.esc(undefined), '');
  assert.strictEqual(h.esc(42), '42');
});

check('esc output cannot break out of a double-quoted attribute', () => {
  const payload = '" onmouseover="alert(1)';
  const attr = 'title="' + h.esc(payload) + '"';
  assert.ok(!/"\s*onmouseover=/.test(attr), attr);
});

check('jsArg yields an attribute-safe JS string literal', () => {
  assert.strictEqual(h.jsArg('abc'), '&quot;abc&quot;');
  const evil = `x');alert(1);//"`;
  const out = h.jsArg(evil);
  assert.ok(!out.includes('"') && !out.includes("'"), out);
  // Browser decodes the attribute, then evaluates the JS literal back to the original string.
  const decoded = out.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  assert.strictEqual(JSON.parse(decoded), evil);
  assert.strictEqual(h.jsArg(null), '&quot;&quot;');
});

check('splitPlayerRecord separates contact fields from public profile', () => {
  const r = h.splitPlayerRecord({
    full_name: 'A', club: 'AMZ', elo_score: 1000,
    phone: '0914859927', email: 'a@b.c', note: 'n', birth_year: 1990, location: 'VT',
  });
  assert.deepStrictEqual(Object.keys(r.publicData).sort(), ['club', 'elo_score', 'full_name']);
  assert.deepStrictEqual(Object.keys(r.contact).sort(), ['birth_year', 'email', 'location', 'note', 'phone']);
  assert.strictEqual(h.hasContactFields(r.publicData), false);
  assert.strictEqual(h.hasContactFields({ phone: '' }), true);
});

check('csvCell quotes values and neutralises spreadsheet formulas', () => {
  assert.strictEqual(h.csvCell('Nguyễn "A"'), '"Nguyễn ""A"""');
  assert.strictEqual(h.csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.strictEqual(h.csvCell('+84'), `"'+84"`);
  assert.strictEqual(h.csvCell('-1'), `"'-1"`);
  assert.strictEqual(h.csvCell('@SUM'), `"'@SUM"`);
  assert.strictEqual(h.csvCell(null), '""');
});

check('statusLabel translates known statuses and passes through unknown ones', () => {
  assert.strictEqual(h.statusLabel('confirmed'), 'Đã xác nhận');
  assert.strictEqual(h.statusLabel('PENDING'), 'Chờ xử lý');
  assert.strictEqual(h.statusLabel('draft'), 'Nháp');
  assert.strictEqual(h.statusLabel('Mở đăng ký'), 'Mở đăng ký');
  assert.strictEqual(h.statusLabel(''), '—');
});

check('buildPublicSnapshot skips draft tournaments and keeps public fields only', () => {
  const snap = h.buildPublicSnapshot(
    [
      { id: 't1', name: 'Giải A', status: 'open', start_date: '2026-12-11', description: 'd' },
      { id: 't2', name: 'Giải nháp', status: 'draft' },
    ],
    [{ id: 'p1', full_name: 'Trần Văn B', phone: '0914859927', email: 'x@y.z', elo_score: 1100, amz_rating: 3.5 }],
    '2026-12-03T00:00:00.000Z'
  );
  assert.strictEqual(snap.skippedDrafts, 1);
  assert.deepStrictEqual(snap.events.events.map((e) => e.id), ['t1']);
  assert.strictEqual(snap.events.events[0].date, '2026-12-11');
  const p = snap.players.players[0];
  assert.strictEqual(p.phone, undefined);
  assert.strictEqual(p.email, undefined);
  assert.strictEqual(p.initials, 'TV');
  assert.strictEqual(p.level, 3.5);
  assert.strictEqual(p.elo, 1100);
});

check('buildPublicSnapshot never uses Elo as level and never invents categories', () => {
  const snap = h.buildPublicSnapshot([], [{ id: 'p2', name: 'C', elo_score: 1234 }], 'now');
  const p = snap.players.players[0];
  assert.strictEqual(p.level, null);
  assert.deepStrictEqual(Array.from(p.categories), []);
});

check('removePendingVideos drops only pending videos and counts them', () => {
  const res = h.removePendingVideos([
    { id: 'a', status: 'pending' },
    { id: 'b', status: 'approved', category: 'featured' },
    { id: 'c', status: 'pending' },
    { id: 'd', status: 'rejected' },
    null,
  ]);
  assert.strictEqual(res.removed, 2);
  assert.deepStrictEqual(Array.from(res.kept).filter(Boolean).map((v) => v.id), ['b', 'd']);
  assert.strictEqual(h.removePendingVideos(undefined).removed, 0);
});

// ---- Check-in khi sửa đăng ký ----
check('sameTeam: cùng nội dung và cùng VĐV, không kể thứ tự', () => {
  const old = { event_id: 'e1', player_1_id: 'a', player_2_id: 'b' };
  assert.strictEqual(h.sameTeam(old, { event_id: 'e1', player_1_id: 'a', player_2_id: 'b' }), true);
  assert.strictEqual(h.sameTeam(old, { event_id: 'e1', player_1_id: 'b', player_2_id: 'a' }), true);
  assert.strictEqual(h.sameTeam({ event_id: 'e1', player_1_id: 'a' }, { event_id: 'e1', player_1_id: 'a', player_2_id: null }), true);
});
check('sameTeam: đổi VĐV hoặc đổi nội dung là đội khác', () => {
  const old = { event_id: 'e1', player_1_id: 'a', player_2_id: 'b' };
  assert.strictEqual(h.sameTeam(old, { event_id: 'e1', player_1_id: 'a', player_2_id: 'c' }), false);
  assert.strictEqual(h.sameTeam(old, { event_id: 'e2', player_1_id: 'a', player_2_id: 'b' }), false);
});

// ---- Trùng lịch ----
const regs = [
  { id: 'r1', player_1_id: 'a', player_2_id: 'b' }, { id: 'r2', player_1_id: 'c', player_2_id: 'd' },
  { id: 'r3', player_1_id: 'a', player_2_id: 'e' }, { id: 'r4', player_1_id: 'f', player_2_id: 'g' },
  { id: 'r5', player_1_id: 'h', player_2_id: 'i' },
];
const m = (id, a, b, court, time, status) => ({ id, team_a_id: a, team_b_id: b, court_number: court, scheduled_time: time, status: status || 'scheduled' });
const T = '2027-01-15T08:00';
check('trùng sân, khác VĐV', () => deq(h.findScheduleConflicts([m('x', 'r1', 'r2', 1, T), m('y', 'r4', 'r5', 1, T)], regs),
  { x: { court: ['y'], players: [] }, y: { court: ['x'], players: [] } }));
check('trùng VĐV, khác sân', () => deq(h.findScheduleConflicts([m('x', 'r1', 'r2', 1, T), m('y', 'r3', 'r4', 2, T)], regs),
  { x: { court: [], players: ['y'] }, y: { court: [], players: ['x'] } }));
check('không trùng khi khác giờ, đã xong, chưa có sân hoặc chưa có đội', () => {
  deq(h.findScheduleConflicts([m('x', 'r1', 'r2', 1, T), m('y', 'r3', 'r4', 1, '2027-01-15T08:30')], regs), {});
  deq(h.findScheduleConflicts([m('x', 'r1', 'r2', 1, T, 'completed'), m('y', 'r3', 'r4', 1, T)], regs), {});
  deq(h.findScheduleConflicts([m('x', 'r1', 'r2', null, T), m('y', 'r4', 'r5', null, T)], regs), {});
  deq(h.findScheduleConflicts([m('x', null, null, 1, T), m('y', null, null, 2, T)], regs), {});
  deq(h.findScheduleConflicts([m('x', 'r1', 'r2', 1, null), m('y', 'r1', 'r2', 1, null)], regs), {});
});

// ---- VĐV đăng ký gần đây ----
check('recentPlayers xếp mới nhất trước, thiếu ngày nằm cuối', () => {
  const list = [{ id: 'a', created_at: '2026-12-01T00:00:00Z' }, { id: 'b' }, { id: 'c', created_at: '2026-12-20T00:00:00Z' }];
  deq(h.recentPlayers(list, 5).map((p) => p.id), ['c', 'a', 'b']);
  deq(h.recentPlayers(list, 1).map((p) => p.id), ['c']);
  deq(list.map((p) => p.id), ['a', 'b', 'c']);
});

console.log(`\n${passCount} passed, ${failCount} failed`);
if (failCount > 0) process.exit(1);
