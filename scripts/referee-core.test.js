// Luật chấm và cách tính kết quả của bảng điểm trọng tài.

const assert = require('assert');
const r = require('../js/referee-core.js');
const { loadAdminHelpers } = require('./helpers/load-admin-helpers');

let passed = 0, failed = 0;
const check = (name, fn) => {
  try { fn(); passed++; } catch (e) { failed++; console.log(`FAIL: ${name} — ${e.message}`); }
};
const g = (a, b) => ({ a, b });
const sheet = (games, extra) => Object.assign({ code: 'c', match_id: 'm', team_a_id: 'ta', team_b_id: 'tb', target: 11, win_by_two: true, games, referee: 'Trọng tài mẫu', signature: null, status: 'new' }, extra);

const incident = (games, type, team, best_of, extra) => r.refSheetResult(sheet(games, Object.assign({ incident: { type, team, best_of } }, extra)));
const brief = (x) => (x.ok ? [x.a, x.b, x.games.map((y) => y.a + '-' + y.b).join(' '), x.rated] : x.reason);

check('bỏ giữa trận: giữ điểm đã có, đối thủ được đủ điểm thắng, game chưa đánh 11-0', () => {
  assert.deepStrictEqual(brief(incident([g(8, 5)], 'retired', 'a', 1)), [8, 11, '8-11', true]);
  assert.deepStrictEqual(brief(incident([g(11, 10)], 'retired', 'a', 1)), [11, 13, '11-13', true], 'phải cách 2 điểm');
  assert.deepStrictEqual(brief(incident([g(10, 4)], 'retired', 'a', 1, { win_by_two: false })), [10, 11, '10-11', true]);
  assert.deepStrictEqual(brief(incident([g(8, 5)], 'retired', 'a', 3)), [0, 2, '8-11 0-11', true]);
  assert.deepStrictEqual(brief(incident([g(11, 7), g(3, 6)], 'retired', 'b', 3)), [2, 0, '11-7 11-6', true]);
  assert.deepStrictEqual(brief(incident([g(11, 7), g(3, 6)], 'retired', 'a', 3)), [1, 2, '11-7 3-11 0-11', true]);
  assert.deepStrictEqual(brief(incident([g(11, 7), g(6, 11)], 'retired', 'a', 3)), [1, 2, '11-7 6-11 0-11', true]);
  assert.deepStrictEqual(brief(incident([], 'retired', 'b', 1, { target: 15 })), [15, 0, '15-0', false], 'chưa đánh điểm nào thì không tính Elo');
});

check('vắng mặt: 11-0, không tính Elo; phiếu sự cố vô lý bị từ chối', () => {
  assert.deepStrictEqual(brief(incident([], 'no_show', 'a', 1)), [0, 11, '0-11', false]);
  assert.deepStrictEqual(brief(incident([], 'no_show', 'b', 3, { target: 21 })), [2, 0, '21-0 21-0', false]);
  assert.deepStrictEqual(brief(incident([g(0, 11)], 'no_show', 'a', 3)), [0, 2, '0-11 0-11', false], 'đã mất game 1 vì trễ');
  for (const bad of [
    incident([g(3, 5)], 'no_show', 'a', 1), incident([], 'khac', 'a', 1), incident([], 'retired', 'c', 1), incident([], 'retired', 'a', 2),
    incident([g(11, 7)], 'retired', 'b', 1), incident([g(11, 7), g(11, 7)], 'retired', 'b', 3), incident([g(3, 2), g(11, 7)], 'retired', 'b', 3),
    incident([g(-1, 2)], 'retired', 'a', 1), incident([g(15, 2)], 'retired', 'a', 3), incident([g(1, 1), g(1, 1), g(1, 1), g(1, 1)], 'retired', 'a', 3), incident(null, 'retired', 'a', 1),
  ]) assert.strictEqual(brief(bad), 'invalid_sheet');
});

check('thắng game: chạm mốc và cách 2 điểm', () => {
  assert.strictEqual(r.refGameWinner(11, 9, 11, true), 'a');
  assert.strictEqual(r.refGameWinner(11, 10, 11, true), null);
  assert.strictEqual(r.refGameWinner(10, 12, 11, true), 'b');
  assert.strictEqual(r.refGameWinner(11, 10, 11, false), 'a');
  assert.strictEqual(r.refGameWinner(14, 14, 15, true), null);
  assert.strictEqual(r.refGameWinner(21, 5, 21, true), 'a');
});
check('điểm cuối game phải là điểm có thể xảy ra', () => {
  assert.strictEqual(r.refGameValid(g(12, 10), 11, true), true);
  assert.strictEqual(r.refGameValid(g(13, 10), 11, true), false);
  assert.strictEqual(r.refGameValid(g(12, 10), 11, false), false);
  assert.strictEqual(r.refGameValid(g(9, 7), 11, true), false);
  assert.strictEqual(r.refGameValid(g(-1, 11), 11, true), false);
  assert.strictEqual(r.refGameValid(g(11.5, 2), 11, true), false);
  assert.strictEqual(r.refGameValid(null, 11, true), false);
});
check('sau mỗi game: được lưu hay phải đánh tiếp', () => {
  const next = (...games) => { const n = r.refNextStep(games, 11, true); return [n.canSave, n.canContinue]; };
  assert.deepStrictEqual(next(), [false, false]);
  assert.deepStrictEqual(next(g(11, 7)), [true, true]);
  assert.deepStrictEqual(next(g(11, 7), g(11, 3)), [true, false]);
  assert.deepStrictEqual(next(g(11, 7), g(3, 11)), [false, true]);
  assert.deepStrictEqual(next(g(11, 7), g(3, 11), g(11, 9)), [true, false]);
});
check('kết quả: 1 game lấy điểm game, nhiều game lấy số game thắng', () => {
  assert.deepStrictEqual(r.refSheetResult(sheet([g(11, 7)])), { ok: true, a: 11, b: 7, games: [g(11, 7)] });
  assert.deepStrictEqual(r.refSheetResult(sheet([g(11, 7), g(8, 11), g(11, 9)])), { ok: true, a: 2, b: 1, games: [g(11, 7), g(8, 11), g(11, 9)] });
  assert.deepStrictEqual(r.refSheetResult(sheet([g(5, 11), g(9, 11)])), { ok: true, a: 0, b: 2, games: [g(5, 11), g(9, 11)] });
});
check('phiếu sai bị từ chối', () => {
  [sheet([]), sheet([g(11, 7), g(7, 11)]), sheet([g(11, 7), g(11, 3), g(11, 2)]), sheet([g(9, 7)]), sheet([g(11, 7)], { target: 12 }), sheet('x'), sheet([g(11, 7)], { win_by_two: 'yes' }), null]
    .forEach((s) => assert.strictEqual(r.refSheetResult(s).ok, false, JSON.stringify(s)));
});
check('đổi sân: 6 khi chạm 11, 8 khi chạm 15, 11 khi chạm 21; game 1 và 3', () => {
  assert.deepStrictEqual([11, 15, 21].map((t) => r.refSwitchAt(t, 0)), [6, 8, 11]);
  assert.strictEqual(r.refSwitchAt(11, 1), null);
  assert.strictEqual(r.refSwitchAt(11, 2), 6);
  const due = (a, b, game = 0) => r.refSwitchDue({ a, b }, 11, true, game);
  assert.deepStrictEqual([due(5, 5), due(6, 5), due(6, 6), due(7, 6), due(6, 0, 1), due(0, 6, 2)], [false, true, true, false, false, true]);
});
check('chữ ký chỉ nhận ảnh PNG', () => {
  assert.strictEqual(r.refSafeSignature('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
  ['javascript:alert(1)', 'data:image/svg+xml;base64,AAAA', 'data:image/png;base64,"><b>', null, 5].forEach((s) => assert.strictEqual(r.refSafeSignature(s), null));
});
check('Firestore REST: đổi qua lại không mất dữ liệu', () => {
  const doc = { a: 1, b: 'x', c: null, d: true, e: [{ f: 2 }], h: { i: 'k' } };
  assert.deepStrictEqual(r.refFromFirestore({ mapValue: { fields: r.refToFirestore(doc).mapValue.fields } }), doc);
  assert.deepStrictEqual(r.refToFirestore(3), { integerValue: '3' });
});

// ---- Hiệu số ----
const h = loadAdminHelpers();
const standing = (m) => JSON.parse(JSON.stringify(h.calcGroupStandings([{ id: 'ta' }, { id: 'tb' }], [Object.assign({ team_a_id: 'ta', team_b_id: 'tb', status: 'completed' }, m)])));
check('hiệu số cộng điểm các game khi trận nhiều game', () => {
  const rows = standing({ score_a: 2, score_b: 1, winner_id: 'ta', games: [g(11, 9), g(2, 11), g(11, 9)] });
  assert.deepStrictEqual([rows[0].regId, rows[0].wins, rows[0].ptsFor, rows[0].ptsAgainst], ['ta', 1, 24, 29]);
});
check('trận cũ, trận 1 game và điểm từng game không khớp thì tính như trước', () => {
  assert.strictEqual(standing({ score_a: 11, score_b: 7, winner_id: 'ta' })[0].ptsFor, 11);
  assert.strictEqual(standing({ score_a: 11, score_b: 7, winner_id: 'ta', games: [g(11, 7)] })[0].ptsFor, 11);
  assert.strictEqual(standing({ score_a: 1, score_b: 2, winner_id: 'tb', games: [g(11, 9), g(2, 11), g(11, 9)] })[0].ptsFor, 2);
});

check('mã riêng: mỗi tên một khóa cố định, không phụ thuộc thứ tự danh sách hay cách gõ dấu', () => {
  const key = r.refNameKey('Nguyễn Văn An');
  assert.match(key, /^[a-z0-9]{6,8}$/);
  assert.strictEqual(r.refNameKey('Nguyễn Văn An'.normalize('NFD')), key);
  const many = new Set(Array.from({ length: 500 }, (_, i) => r.refNameKey('Trọng tài ' + i)));
  assert.strictEqual(many.size, 500);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
