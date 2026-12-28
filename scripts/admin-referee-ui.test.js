#!/usr/bin/env node
// Admin nhận phiếu điểm của trọng tài: mã QR, ghi kết quả, phiếu cần xem lại. Máy chủ Firebase giả.
// Usage: node scripts/admin-referee-ui.test.js [một phần tên bài]

/* global window, document, innerWidth, RefereeUI, openTournamentPage, matches, goPage, commitScoreAndEloTransaction, loadAll, resetBracket, generateKnockout */

const assert = require('assert');
const path = require('path');
const { openAdmin, closeBrowser, sampleData } = require('./helpers/admin-page');

const CODE = 'abcdefghijklmnopqrstuvwxyz';
const only = process.argv[2];
const tests = [];
const check = (name, fn, options = {}) => { if (!only || name.includes(only)) tests.push({ name, fn, options }); };
const g = (a, b, extra) => Object.assign({ a, b, first_a: 0, first_b: 1, to_a: 1, to_b: 0, tw_a: 0, tw_b: 2 }, extra);
// m2..m5 của dữ liệu mẫu chưa đấu.
const sheet = (data, id, matchId, games, extra) => {
  const m = data.matches.find((x) => x.id === matchId);
  return Object.assign({ id, code: CODE, match_id: matchId, team_a_id: m.team_a_id, team_b_id: m.team_b_id, target: 11, win_by_two: true, games, referee: 'Trọng tài mẫu', signature: null, status: 'new', created_at: '2026-12-27T01:00:00Z' }, extra);
};
const board = () => ({ id: CODE, tournament_id: 't1', name: 'Giải mẫu tháng 12', date: '27/12/2026', matches: {} });
const setup = (edit) => { const data = sampleData();  data.registrations.forEach((r) => { r.status = 'confirmed'; }); data.referee_boards = [board()]; data.score_sheets = []; if (edit) edit(data); return data; };
const openTour = async (page, tab = 'matches') => { await page.evaluate((t) => openTournamentPage('t1', 'e1', t), tab); await page.waitForSelector('#page-tournament.active'); };
const arrive = (page, doc) => page.evaluate((d) => { window.__store.score_sheets.push(d); window.__push(); }, doc);
const status = (page, id, want) => page.waitForFunction(([i, w]) => window.__store.score_sheets.find((s) => s.id === i).status === w, [id, want]);
const match = (page, id) => page.evaluate((i) => window.__store.matches.find((m) => m.id === i), id);
const body = (page) => page.innerText('#page-tournament');
const act = (name, extra = '') => `[data-action="${name}"]${extra}`;

check('tạo mã: đường dẫn khó đoán, danh sách trận không lộ số điện thoại', async (page) => {
  await openTour(page);
  await page.click(act('ref-create'));
  await page.waitForSelector('#modal-referee.open svg');
  const doc = await page.evaluate(() => window.__store.referee_boards[0]);
  assert.match(doc.id, /^[a-z2-7]{26}$/);
  assert.deepStrictEqual(Object.keys(doc.matches).sort(), ['m0', 'm1', 'm2', 'm3', 'm4', 'm5']);
  assert.deepStrictEqual(doc.matches.m2, { event: 'Đôi nam nữ 3.5', place: 'Bảng A', court: null, time: null, number: null, team_a_id: 'r0', team_b_id: 'r3', names_a: ['Nguyễn Văn An', 'Trần Thị Bình'], names_b: doc.matches.m2.names_b, done: false, referee: 'Trọng tài A' });
  assert.strictEqual(doc.matches.m0.done, true);
  assert.ok(!/phone|email|elo/.test(JSON.stringify(doc)));
  assert.ok((await page.innerText('#modal-referee')).includes('/trong-tai.html#' + doc.id));
}, { data: Object.assign(sampleData(), { referee_boards: [], score_sheets: [], settings: [{ id: 'referees_t1', names: ['Trọng tài A'], duties: { 'e1:1': ['Trọng tài A'] } }] }) });
const noCode = () => Object.assign(sampleData(), { referee_boards: [], score_sheets: [], settings: [] });
const roster = (page) => page.evaluate(() => window.__store.settings.find((s) => s.id === 'referees_t1'));
check('chưa giao đủ bảng thì chưa tạo được mã; giao xong mới mở', async (page) => {
  await openTour(page);
  assert.ok(await page.isDisabled(act('ref-create')));
  assert.match(await page.innerText('#tour-referee'), /Chưa nhập tên trọng tài/);
  await page.click(act('ref-assign'));
  await page.fill('#ref-names', 'Trọng tài A\nTrọng tài B');
  await page.click(act('ref-names'));
  await page.waitForSelector(act('ref-duty'));
  assert.match(await page.innerText('#tour-referee'), /Còn 1 bảng chưa có trọng tài/);
  await page.click(act('ref-duty', '[data-key="e1:1"][data-name="Trọng tài A"]'));
  await page.waitForFunction(() => window.__store.settings[0].duties['e1:1'].length === 1);
  await page.click(act('ref-duty', '[data-key="e1:1"][data-name="Trọng tài B"]'));
  await page.waitForFunction(() => window.__store.settings[0].duties['e1:1'].length === 2);
  assert.match(await page.innerText('#ref-duties'), /Trọng tài A: 3 trận/);
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/duty.png' });
  assert.ok(await page.$$eval('#modal-referee button', (els) => els.filter((e) => e.offsetParent && !e.classList.contains('modal-close')).every((e) => e.offsetHeight >= 44)));
  await page.click('#modal-referee .modal-close');
  await page.click(act('ref-create'));
  await page.waitForSelector('#modal-referee.open svg');
  const doc = await page.evaluate(() => window.__store.referee_boards[0]);
  assert.deepStrictEqual(doc.referees, ['Trọng tài A', 'Trọng tài B']);
  assert.deepStrictEqual(Object.values(doc.matches).map((m) => m.referee).sort(), ['Trọng tài A', 'Trọng tài A', 'Trọng tài A', 'Trọng tài B', 'Trọng tài B', 'Trọng tài B']);
}, { data: noCode(), width: 375, height: 812 });
check('đổi người giữa giải: danh sách trên điện thoại đổi theo, mã giữ nguyên', async (page) => {
  await openTour(page);
  await page.click(act('ref-assign'));
  await page.click(act('ref-duty', '[data-key="e1:1"][data-name="B"]'));
  await page.click(act('ref-duty', '[data-key="e1:1"][data-name="A"]'));
  await page.waitForFunction(() => Object.values(window.__store.referee_boards[0].matches).length === 6 && Object.values(window.__store.referee_boards[0].matches).every((m) => m.referee === 'B'));
  assert.strictEqual(await page.evaluate(() => window.__store.referee_boards[0].id), CODE);
}, { data: setup((d) => { d.settings = [{ id: 'referees_t1', names: ['A', 'B'], duties: { 'e1:1': ['A'] } }]; }) });
check('bỏ tên khỏi danh sách thì bỏ luôn việc đã giao; tên lạ không chạy thành mã', async (page) => {
  await openTour(page);
  await page.click(act('ref-assign'));
  await page.fill('#ref-names', '<img src=x onerror=window.__hacked=1>');
  await page.click(act('ref-names'));
  await page.waitForFunction(() => window.__store.settings[0].names.length === 1);
  assert.deepStrictEqual((await roster(page)).duties, { 'e1:1': [] });
  assert.ok(await page.isVisible(act('ref-duty')));
  assert.strictEqual(await page.evaluate(() => window.__hacked), undefined);
}, { data: setup((d) => { d.settings = [{ id: 'referees_t1', names: ['A'], duties: { 'e1:1': ['A'] } }]; }) });
check('chia đều giúp tôi: bảng nào cũng có người', async (page) => {
  await openTour(page);
  await page.click(act('ref-assign'));
  await page.click(act('ref-share'));
  await page.waitForFunction(() => (window.__store.settings[0].duties['e1:1'] || []).length === 2);
  assert.ok(!await page.isDisabled(act('ref-create')));
}, { data: Object.assign(noCode(), { settings: [{ id: 'referees_t1', names: ['A', 'B'], duties: {} }] }) });
check('giao xong: tên trọng tài hiện ngay ở bảng và từng trận trên sơ đồ, lịch và xếp hạng', async (page) => {
  const refs = (sel) => page.$$eval(sel, (els) => els.map((e) => e.textContent));
  await openTour(page, 'bracket');
  assert.deepStrictEqual(await refs('.group-card h3 + .ref-by'), ['Chưa có trọng tài']);
  await page.click(act('ref-assign'));
  await page.click(act('ref-duty', '[data-key="e1:1"][data-name="A"]'));
  await page.waitForFunction(() => document.querySelector('.group-card h3 + .ref-by').textContent === 'Trọng tài: A');
  await page.click(act('ref-duty', '[data-key="e1:1"][data-name="B"]'));
  await page.waitForFunction(() => document.querySelector('.group-card h3 + .ref-by').textContent === 'Trọng tài: A, B');
  await page.evaluate(() => document.querySelector('#modal-referee [data-modal-close], #modal-referee .modal-close').click());
  const open = await page.evaluate(() => RefereeUI && window.__store.matches.filter((m) => m.status !== 'completed').length);
  const names = (await refs('.mcard .ref-by')).filter(Boolean);
  assert.strictEqual(names.length, open, 'trận đã xong không ghi tên');
  assert.deepStrictEqual([...new Set(names)].sort(), ['Trọng tài: A', 'Trọng tài: B']);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'ref-bracket.png'), fullPage: true });
  await openTour(page, 'matches');
  assert.deepStrictEqual(await refs('.tour-block h2 + .ref-by'), ['Trọng tài: A, B']);
  assert.strictEqual((await refs('.mrow .ref-by')).filter(Boolean).length, open);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'ref-list.png'), fullPage: true });
  await openTour(page, 'standings');
  assert.deepStrictEqual(await refs('.group-card h3 + .ref-by'), ['Trọng tài: A, B']);
}, { data: setup((d) => { d.settings = [{ id: 'referees_t1', names: ['A', 'B'], duties: {} }]; }) });
check('chưa lập danh sách trọng tài thì sơ đồ không ghi gì thêm', async (page) => {
  await openTour(page, 'bracket');
  assert.strictEqual((await page.$$eval('.ref-by', (els) => els.map((e) => e.textContent))).join(''), '');
}, { data: setup() });
check('mã riêng: chọn từng trọng tài thấy mã và bảng của người đó; vẫn còn mã chung', async (page) => {
  await openTour(page);
  await page.click(act('ref-open'));
  const link = () => page.innerText('.ref-link');
  const first = await link();
  assert.match(first, new RegExp('#' + CODE + '/[a-z0-9]+$'));
  assert.match(await page.innerText('#referee-body'), /Mã riêng của A[\s\S]*Bảng A/);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'own-code.png') });
  await page.click(act('ref-code', '[data-name="B"]'));
  assert.notStrictEqual(await link(), first);
  assert.match(await page.innerText('#referee-body'), /chưa được giao/);
  await page.click(act('ref-code', '[data-name=""]'));
  assert.ok((await link()).endsWith('#' + CODE));
}, { data: setup((d) => { d.settings = [{ id: 'referees_t1', names: ['A', 'B'], duties: { 'e1:1': ['A'] } }]; }) });
check('đổi mã: mã cũ hết dùng; tắt: không còn mã', async (page) => {
  await openTour(page);
  await page.click(act('ref-open'));
  await page.click(act('ref-rotate'));
  await page.waitForFunction((c) => window.__store.referee_boards.length === 1 && window.__store.referee_boards[0].id !== c, CODE);
  await page.click(act('ref-off'));
  await page.waitForFunction(() => window.__store.referee_boards.length === 0);
  await page.waitForSelector(act('ref-create'));
}, { data: setup() });
check('phiếu 1 game tự vào bảng, Elo và xếp hạng đổi, phiếu được đánh dấu', async (page) => {
  await openTour(page);
  const data = sampleData();
  await arrive(page, sheet(data, 's1', 'm2', [g(11, 7)]));
  await status(page, 's1', 'applied');
  const m = await match(page, 'm2');
  assert.deepStrictEqual([m.score_a, m.score_b, m.winner_id, m.status, m.score_sheet_id, m.games], [11, 7, 'r0', 'completed', 's1', [{ a: 11, b: 7 }]]);
  assert.strictEqual(await page.evaluate(() => matches.find((x) => x.id === 'm2').status), 'completed');
  await page.waitForFunction(() => /Đã nhận điểm/.test(document.getElementById('toast').textContent));
  assert.strictEqual(await page.evaluate(() => window.__writes.filter((w) => w.col === 'players').length), 4);
}, { data: setup() });
check('phiếu 3 game: ghi 2–1, hiện điểm từng game, xem được phiếu', async (page) => {
  await openTour(page);
  await arrive(page, sheet(sampleData(), 's1', 'm2', [g(11, 9), g(2, 11), g(12, 10)]));
  await status(page, 's1', 'applied');
  const m = await match(page, 'm2');
  assert.deepStrictEqual([m.score_a, m.score_b], [2, 1]);
  await page.waitForFunction(() => /11–9, 2–11, 12–10/.test(document.querySelector('.mrow[data-id="m2"]').innerText));
  await page.click(act('ref-sheet', '[data-id="m2"]'));
  await page.waitForFunction(() => /Trọng tài mẫu/.test(document.getElementById('referee-body').innerText));
  assert.match(await page.innerText('#referee-body'), /Time-out/);
  await page.keyboard.press('Escape');
  await openTour(page, 'standings');
  assert.match(await body(page), /có trận 1 game và trận nhiều game/);
}, { data: setup() });
check('phiếu đang chờ sẵn khi mở admin cũng được ghi', async (page) => {
  await status(page, 's1', 'applied');
  assert.strictEqual((await match(page, 'm3')).winner_id, 'r2');
}, { data: setup((d) => d.score_sheets.push(sheet(d, 's1', 'm3', [g(5, 11)]))) });
check('hai phiếu một trận: phiếu sau cần xem lại, kết quả giữ nguyên, bỏ qua được', async (page) => {
  await openTour(page);
  const data = sampleData();
  await arrive(page, sheet(data, 's1', 'm2', [g(11, 7)]));
  await status(page, 's1', 'applied');
  await arrive(page, sheet(data, 's2', 'm2', [g(3, 11)]));
  await status(page, 's2', 'review');
  await page.waitForFunction(() => /3–11/.test(document.getElementById('tour-referee').innerText));
  assert.match(await page.innerText('#tour-referee'), /đã có kết quả/);
  assert.strictEqual(await page.locator(act('ref-use')).count(), 0);
  assert.strictEqual((await match(page, 'm2')).score_a, 11);
  await page.click(act('ref-dismiss', '[data-id="s2"]'));
  await status(page, 's2', 'dismissed');
  await page.waitForFunction(() => !/3–11/.test(document.getElementById('tour-referee').innerText));
}, { data: setup() });
check('phiếu bịa điểm hoặc sai đội không được ghi', async (page) => {
  await openTour(page);
  const data = sampleData();
  await arrive(page, sheet(data, 's1', 'm2', [g(9, 7)]));
  await arrive(page, sheet(data, 's2', 'm3', [g(11, 7)], { team_a_id: 'r3' }));
  await arrive(page, sheet(data, 's3', 'm4', [g(11, 7)], { code: 'zzzzzzzzzzzzzzzzzzzzzzzzzz' }));
  for (const id of ['s1', 's2', 's3']) await status(page, id, 'review');
  assert.deepStrictEqual(await page.evaluate(() => window.__store.matches.filter((m) => m.status === 'completed').length), 2);
  await page.click(act('ref-use', '[data-id="s3"]'));
  await status(page, 's3', 'applied');
  assert.strictEqual(await page.locator(act('ref-use', '[data-id="s1"]')).count(), 0, 'điểm sai luật thì không dùng được');
}, { data: setup() });
check('mất câu trả lời khi ghi: không cộng Elo hai lần, màn hình vẫn cập nhật', async (page) => {
  await openTour(page);
  await page.evaluate(() => { window.__loseReply = true; });
  await arrive(page, sheet(sampleData(), 's1', 'm2', [g(11, 7)]));
  await status(page, 's1', 'applied');
  await page.waitForFunction(() => matches.find((x) => x.id === 'm2').status === 'completed');
  assert.strictEqual(await page.evaluate(() => window.__writes.filter((w) => w.col === 'players').length), 4);
}, { data: setup() });
check('máy admin khác ghi trước: máy này cập nhật theo, không báo lỗi', async (page) => {
  await openTour(page);
  await arrive(page, sheet(sampleData(), 's1', 'm2', [g(11, 7)], { status: 'review' }));
  await page.waitForSelector(act('ref-use'));
  await page.evaluate(() => {
    Object.assign(window.__store.matches.find((m) => m.id === 'm2'), { status: 'completed', score_a: 11, score_b: 7, winner_id: 'r0', score_sheet_id: 's1', games: [{ a: 11, b: 7 }] });
    window.__store.score_sheets[0].status = 'applied';
    window.__push();
  });
  await page.waitForFunction(() => matches.find((x) => x.id === 'm2').status === 'completed');
}, { data: setup() });
check('đang gõ điểm trận khác thì phiếu tới không làm mất chữ', async (page) => {
  await page.evaluate(() => goPage('scores'));
  const input = '.mrow[data-id="m3"] .score-input';
  await page.locator(input).first().fill('8');
  await arrive(page, sheet(sampleData(), 's1', 'm2', [g(11, 7)]));
  await status(page, 's1', 'applied');
  await page.waitForFunction(() => matches.find((x) => x.id === 'm2').status === 'completed');
  assert.strictEqual(await page.locator(input).first().inputValue(), '8');
  assert.ok(await page.evaluate(() => document.activeElement.matches('.score-input')), 'con trỏ vẫn ở ô điểm');
}, { data: setup() });
check('danh sách của trọng tài theo kịp kết quả và giờ mới, chỉ ghi phần đổi', async (page) => {
  await page.waitForFunction(() => Object.keys(window.__store.referee_boards[0].matches).length === 6);
  await page.evaluate(() => { window.__writes.length = 0; matches.find((m) => m.id === 'm3').court_number = 5; return RefereeUI.sync(); });
  const [write] = await page.evaluate(() => window.__writes.filter((w) => w.col === 'referee_boards'));
  assert.deepStrictEqual(Object.keys(write.data), ['matches.m3']);
  assert.strictEqual(await page.evaluate(() => window.__store.referee_boards[0].matches.m3.court), 5);
  await page.evaluate(async () => { window.__writes.length = 0; await loadAll(); await RefereeUI.sync(); });
}, { data: setup() });
check('chưa cập nhật quy tắc Firebase: báo rõ, phần khác vẫn chạy', async (page) => {
  await page.evaluate(() => { window.__denied.push('referee_boards', 'score_sheets'); return loadAll(); });
  await openTour(page);
  assert.match(await page.innerText('#tour-referee'), /quy tắc Firebase/);
  assert.ok(await page.locator('.mrow').count());
}, { data: setup() });
check('nhập điểm tay như trước, không dính phiếu cũ', async (page) => {
  await page.evaluate(() => commitScoreAndEloTransaction('m2', 11, 4));
  const m = await match(page, 'm2');
  assert.deepStrictEqual([m.score_a, m.games, m.score_sheet_id], [11, null, null]);
}, { data: setup() });
check('tên trọng tài và chữ ký lạ không chạy thành mã', async (page) => {
  await openTour(page);
  await arrive(page, sheet(sampleData(), 's1', 'm2', [g(11, 7)], { referee: '<img src=x onerror="window.hacked=1">', signature: 'data:image/svg+xml;base64,AAAA' }));
  await status(page, 's1', 'applied');
  await page.click(act('ref-sheet', '[data-id="m2"]'));
  await page.waitForFunction(() => /onerror/.test(document.getElementById('referee-body').innerText));
  assert.strictEqual(await page.locator('#referee-body img').count(), 0);
  assert.strictEqual(await page.evaluate(() => window.hacked), undefined);
}, { data: setup() });
[375, 768, 1280, 1920].forEach((width) => check(`ở ${width}px: không tràn ngang, nút đủ 44px`, async (page) => {
  await openTour(page);
  await page.waitForSelector(act('ref-dismiss'));
  const shot = (name) => process.env.SHOTS && page.screenshot({ path: path.join(process.env.SHOTS, `aref-${name}-${width}.png`) });
  const small = () => page.$$eval('#tour-referee button, #modal-referee.open .modal-body button', (all) => all.filter((b) => b.offsetHeight < 44).map((b) => b.innerText));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepStrictEqual(await small(), []);
  await shot('trang');
  await page.click(act('ref-open'));
  await page.waitForSelector('#modal-referee.open svg');
  assert.ok(await page.evaluate(() => { const m = document.querySelector('#modal-referee .modal-body'); return m.scrollWidth <= m.clientWidth; }));
  assert.deepStrictEqual(await small(), []);
  await shot('ma');
}, { width, height: 900, data: setup((d) => d.score_sheets.push(sheet(d, 's1', 'm0', [g(5, 11)], { status: 'review', review_reason: 'Trận này đã có kết quả.' }))) }));

// ---- Sự cố và rút lui. Dữ liệu mẫu: m0 (r0 thắng r1), m1 (r0 thắng r2) đã đấu; m2 r0-r3, m3 r1-r2, m4 r1-r3, m5 r2-r3 chưa đấu ----
const store = (page) => page.evaluate(() => window.__store);
const elo = async (page) => JSON.stringify((await store(page)).players.map((p) => p.elo_score));
const troubled = (type, team, extra) => ({ incident: { type, team, best_of: 1 }, ...extra });
const withdrawn = async (page) => (await store(page)).events[0].withdrawn || {};
const row = (page, id) => page.innerText(`.group-table tr[data-id="${id}"]`);

check('sự cố: chờ duyệt, duyệt xong đội bỏ trận bị loại khỏi bảng, trận còn lại 0-0', async (page) => {
  await openTour(page);
  const before = await elo(page);
  await arrive(page, sheet(sampleData(), 's1', 'm3', [g(8, 5)], troubled('retired', 'a', { medical: ['<b>An</b>'] })));
  await status(page, 's1', 'review');
  assert.strictEqual((await match(page, 'm3')).status, 'scheduled', 'chưa duyệt thì chưa ghi');
  const box = await page.innerText('.ref-review');
  assert.match(box, /không đánh tiếp được/);
  assert.match(box, /8–11/);
  assert.match(box, /1 trận chưa đánh/);
  assert.match(box, /Nghỉ y tế: <b>An<\/b>/);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'approve.png'), fullPage: true });
  await page.click(act('ref-use'));
  await status(page, 's1', 'applied');
  const m3 = await match(page, 'm3'), m4 = await match(page, 'm4'), m2 = await match(page, 'm2');
  assert.deepStrictEqual([m3.score_a, m3.score_b, m3.winner_id, m3.elo_applied, m3.incident], [8, 11, 'r2', true, { type: 'retired', team_id: 'r1' }]);
  assert.deepStrictEqual([m4.status, m4.score_a, m4.score_b, m4.winner_id, m4.elo_applied, m4.incident], ['completed', 0, 0, null, false, { type: 'withdrawn', team_id: 'r1' }]);
  assert.strictEqual(m2.status, 'scheduled');
  assert.deepStrictEqual(await withdrawn(page), { r1: 'retired' });
  assert.notStrictEqual(await elo(page), before, 'trận đã đánh vẫn tính Elo');
  await openTour(page, 'standings');
  assert.match(await row(page, 'r1'), /Bỏ trận/);
  assert.match(await row(page, 'r0'), /1–0/, 'trận thắng đội bỏ trận không tính');
  assert.match(await page.innerText('.group-table tbody tr:last-child'), /Bỏ trận/);
}, { data: setup() });

check('vắng mặt: ghi 11-0, không đổi Elo; bảng nhiều game không báo lệch', async (page) => {
  await openTour(page);
  const before = await elo(page);
  await arrive(page, sheet(sampleData(), 's1', 'm5', [], troubled('no_show', 'b')));
  await status(page, 's1', 'review');
  await page.click(act('ref-use'));
  await status(page, 's1', 'applied');
  const m5 = await match(page, 'm5');
  assert.deepStrictEqual([m5.status, m5.score_a, m5.score_b, m5.winner_id, m5.elo_applied, m5.score_sheet_id], ['completed', 11, 0, 'r2', false, 's1']);
  assert.strictEqual(await elo(page), before);
  assert.deepStrictEqual(await withdrawn(page), { r3: 'no_show' });
  assert.deepStrictEqual(['m2', 'm4'].map(() => 'completed'), [(await match(page, 'm2')).status, (await match(page, 'm4')).status]);
  await page.click(act('ref-sheet', '[data-id="m5"]'));
  await page.waitForFunction(() => /vắng mặt/.test(document.getElementById('referee-body').innerText));
}, { data: setup() });

check('sự cố vòng loại trực tiếp: đối thủ vào thẳng, không loại ai khỏi bảng', async (page) => {
  await openTour(page);
  await arrive(page, sheet(await store(page), 's1', 'k1', [], troubled('no_show', 'a')));
  await status(page, 's1', 'review');
  await page.click(act('ref-use'));
  await status(page, 's1', 'applied');
  assert.deepStrictEqual([(await match(page, 'k1')).winner_id, (await match(page, 'kf')).team_a_id, await withdrawn(page)], ['r3', 'r3', {}]);
}, { data: setup(knockout) });

function knockout(d) {
  const base = { event_id: 'e1', group_id: null, status: 'scheduled', score_a: null, score_b: null, winner_id: null, court_number: null, scheduled_time: null };
  d.matches.forEach((m) => { if (m.status !== 'completed') Object.assign(m, { status: 'completed', score_a: 11, score_b: 5, winner_id: m.team_a_id }); });
  d.events[0].knockout_generated = true;
  d.matches.push({ ...base, id: 'k1', round_type: 'semifinal', team_a_id: 'r0', team_b_id: 'r3', next_match_id: 'kf', next_slot: 'a' },
    { ...base, id: 'k2', round_type: 'semifinal', team_a_id: 'r1', team_b_id: 'r2', next_match_id: 'kf', next_slot: 'b' },
    { ...base, id: 'kf', round_type: 'final', team_a_id: null, team_b_id: null });
}

check('đội rút lui: xem trước, ghi 0-0, hoàn tác được; hai đội cùng rút thì trận chung vẫn 0-0', async (page) => {
  await openTour(page, 'teams');
  const before = JSON.stringify((await store(page)).matches), menu = (id) => page.click(`#tour-teams tr[data-id="${id}"] summary`);
  await menu('r1');
  await page.click(act('team-withdraw', '[data-id="r1"]'));
  await page.waitForFunction(() => /Rút lui/.test(document.querySelector('#tour-teams tr[data-id="r1"]').innerText));
  assert.match(page.dialogs.pop(), /2 trận chưa đánh ghi 0–0[\s\S]*1 trận đã đánh[\s\S]*Hoàn tác được/);
  assert.deepStrictEqual([(await match(page, 'm3')).incident, (await match(page, 'm0')).score_a], [{ type: 'withdrawn', team_id: 'r1' }, 11]);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'withdrawn.png'), fullPage: true });
  await menu('r2');
  await page.click(act('team-withdraw', '[data-id="r2"]'));
  await page.waitForFunction(() => window.__store.events[0].withdrawn.r2);
  await menu('r1');
  await page.click(act('team-return', '[data-id="r1"]'));
  await page.waitForFunction(() => !window.__store.events[0].withdrawn.r1);
  assert.deepStrictEqual([(await match(page, 'm3')).incident, (await match(page, 'm4')).status], [{ type: 'withdrawn', team_id: 'r2' }, 'scheduled']);
  await menu('r2');
  await page.click(act('team-return', '[data-id="r2"]'));
  await page.waitForFunction(() => !window.__store.events[0].withdrawn.r2);
  const clean = (list) => list.map((m) => [m.id, m.status, m.score_a, m.score_b, m.winner_id, m.incident || null]);
  assert.deepStrictEqual(clean((await store(page)).matches), clean(JSON.parse(before)));
}, { data: setup() });

check('rút lui ở vòng loại trực tiếp: đối thủ vào vòng sau; mất mạng thì không đổi gì', async (page) => {
  await openTour(page, 'teams');
  await page.evaluate(() => { window.__offline = true; });
  await page.click('#tour-teams tr[data-id="r1"] summary');
  await page.click(act('team-withdraw', '[data-id="r1"]'));
  await page.waitForFunction(() => /Chưa ghi được/.test(document.body.innerText));
  await page.evaluate(() => { window.__offline = false; });
  assert.strictEqual((await match(page, 'k2')).status, 'scheduled');
  await page.click(act('team-withdraw', '[data-id="r1"]'));
  await page.waitForFunction(() => window.__store.matches.find((m) => m.id === 'kf').team_b_id === 'r2');
  const k2 = await match(page, 'k2');
  assert.deepStrictEqual([k2.score_a, k2.score_b, k2.winner_id, k2.elo_applied, k2.incident], [0, 0, 'r2', false, { type: 'withdrawn', team_id: 'r1' }]);
  await openTour(page, 'bracket');
  assert.match(await page.innerText('.mcard[data-id="k2"]'), /Rút lui/);
}, { data: setup(knockout) });

check('tạo vòng loại bỏ qua đội rút lui; chia lại phải hoàn tác rút lui trước', async (page) => {
  await openTour(page, 'bracket');
  await page.evaluate(() => resetBracket('e1'));
  await page.waitForFunction(() => /hoàn tác rút lui/i.test(document.body.innerText));
  await page.evaluate(() => generateKnockout('e1'));
  await page.waitForFunction(() => window.__store.events[0].knockout_generated);
  const ko = (await store(page)).matches.filter((m) => m.round_type !== 'group');
  assert.ok(ko.length && !JSON.stringify(ko).includes('"r0"'), 'đội rút không vào vòng loại');
}, { data: setup((d) => { d.matches.forEach((m) => Object.assign(m, { status: 'completed', score_a: 11, score_b: 5, winner_id: m.team_a_id })); d.events[0].withdrawn = { r0: 'withdrawn' }; }) });

(async () => {
  let failed = 0;
  const total = tests.length;
  await Promise.all([1, 2, 3, 4, 5, 6].map(async () => {
    for (let t = tests.shift(); t; t = tests.shift()) {
      let session;
      try {
        session = await openAdmin(Object.assign({ width: 1280, height: 900 }, t.options));
        await t.fn(session.page);
        assert.deepStrictEqual(session.errors, []);
      } catch (e) { failed++; console.log(`FAIL: ${t.name} — ${e.message.slice(0, 500)}`); }
      if (session) await session.close();
    }
  }));
  await closeBrowser();
  console.log(`${total - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
