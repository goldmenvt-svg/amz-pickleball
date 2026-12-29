#!/usr/bin/env node
// Browser tests for the winners' ceremony in admin.html and the pictures athletes make on so-do.html.
// Usage: node scripts/admin-honor-ui.test.js [name part]   SHOTS=<folder> saves pictures.

/* global window, document, innerWidth, matches, openModal, closeModal, openTournamentPage */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { openAdmin, sampleData, closeBrowser } = require('./helpers/admin-page');
const core = require('../js/referee-core.js');

const only = process.argv[2];
const tests = [];
const check = (name, fn, options = {}) => { if (!only || name.includes(only)) tests.push({ name, fn, options }); };
const day = (shift) => new Date(Date.now() + shift * 86400000).toISOString().slice(0, 10);
const ko = (id, round, pos, a, b, sa, sb) => ({ id, event_id: 'e1', round_type: round, bracket_pos: pos, team_a_id: a, team_b_id: b, status: sa === undefined ? 'scheduled' : 'completed', score_a: sa === undefined ? null : sa, score_b: sb === undefined ? null : sb, winner_id: sa === undefined ? null : sa > sb ? a : b, elo_applied: sa !== undefined, group_id: null, court_number: null, scheduled_time: null, match_number: pos });
// Semifinals are over, the final is still to play.
const setup = (edit) => {
  const data = sampleData();
  data.registrations.forEach((r) => { r.status = 'confirmed'; });
  data.referee_boards = []; data.score_sheets = []; data.settings = []; data.public_draws = [];
  data.tournaments[0].start_date = data.tournaments[0].end_date = day(0);
  data.matches.forEach((m) => { if (m.status !== 'completed') Object.assign(m, { status: 'completed', score_a: 11, score_b: 5, winner_id: m.team_a_id }); });
  data.matches.push(ko('s1', 'semifinal', 1, 'r0', 'r3', 11, 6), ko('s2', 'semifinal', 2, 'r1', 'r2', 11, 8), ko('f', 'final', 1, 'r0', 'r1'));
  if (edit) edit(data);
  return data;
};
const over = (d) => Object.assign(d.matches.find((m) => m.id === 'f'), { status: 'completed', score_a: 11, score_b: 7, winner_id: 'r0' });
const act = (name, extra = '') => `[data-action="${name}"]${extra}`;
const finish = (page, a, b) => page.evaluate(([sa, sb]) => {
  const change = { status: 'completed', score_a: sa, score_b: sb, winner_id: sa > sb ? 'r0' : 'r1' };
  Object.assign(window.__store.matches.find((m) => m.id === 'f'), change);
  Object.assign(matches.find((m) => m.id === 'f'), change);
}, [a, b]);
const stored = (page) => page.evaluate(() => window.__store.public_draws.find((d) => d.id === 't1'));
const ceremony = (page) => page.waitForSelector('#modal-honor.open', { timeout: 12000 });
const published = (page) => page.waitForFunction(() => window.__store.public_draws.some((d) => d.honors && d.honors.e1), null, { timeout: 15000 });
const drawn = (page, sel) => page.waitForFunction((s) => { const i = document.querySelector(s); return i && i.naturalWidth > 0; }, sel, { timeout: 25000 });
const shot = (page, name) => (process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }) : null);

const TYPES = { '.js': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8', '.webp': 'image/webp' };
const publicPage = async (admin, doc, hash = '#t1', width = 375) => {
  const page = await admin.context().newPage(), errors = [], sent = [];
  await page.setViewportSize({ width, height: 812 });
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET') sent.push(url.href);
    if (url.hostname === 'firestore.googleapis.com') return doc.now ? route.fulfill({ json: { fields: core.refToFirestore(doc.now).mapValue.fields } }) : route.fulfill({ status: 404, json: {} });
    if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname) && process.env.SHOTS) return route.continue();
    if (url.hostname !== 'amz.test' || !/^\/(so-do\.html|logo\.webp|js\/(public-draw|public-honor|honor-card|referee-core)\.js|images\/vinh-danh\/\w+\.webp)$/.test(url.pathname)) return route.abort();
    return route.fulfill({ contentType: TYPES[path.extname(url.pathname)], body: fs.readFileSync(path.join(__dirname, '..', url.pathname)) });
  });
  await page.goto('http://amz.test/so-do.html' + hash);
  return { page, errors, sent };
};

check('chung kết xong: lễ vinh danh tự hiện, tự công khai, có mã QR, không cần bấm gì', async (page) => {
  await page.waitForTimeout(2500);
  assert.strictEqual(await page.locator('#modal-honor.open').count(), 0, 'chưa xong chung kết thì chưa hiện');
  await finish(page, 11, 7);
  await ceremony(page);
  await drawn(page, '#honor-picture');
  assert.match(await page.innerText('#modal-honor'), /Đôi nam nữ 3\.5/);
  assert.match(await page.getAttribute('#honor-picture', 'alt'), /Vô địch: Nguyễn Văn An - Trần Thị Bình[\s\S]*Á quân: Lê Hoàng Cường - Phạm Minh Đức[\s\S]*Đồng hạng ba: Bùi Thanh Hà/);
  await published(page);
  const doc = await stored(page);
  assert.strictEqual(doc.honors_only, true);
  assert.deepStrictEqual([doc.events, doc.matches], [{}, {}], 'sơ đồ vẫn chưa công khai');
  assert.deepStrictEqual(doc.honors.e1.teams[0].names, ['Nguyễn Văn An', 'Trần Thị Bình']);
  assert.match(doc.honors.e1.teams[0].fact, /^Thắng chung kết 11–7/);
  assert.ok(!/phone|email|elo|rating/i.test(JSON.stringify(doc)));
  await page.waitForSelector('#honor-qr svg', { timeout: 12000 });
  await shot(page, 'honor-admin');
}, { data: setup() });

check('đóng rồi thì không hiện lại; đổi đội vô địch thì hiện lại với kết quả mới', async (page) => {
  await ceremony(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(3000);
  assert.strictEqual(await page.locator('#modal-honor.open').count(), 0);
  await finish(page, 7, 11);
  await ceremony(page);
  await page.waitForFunction(() => /Vô địch: Lê Hoàng Cường/.test(document.getElementById('honor-picture').alt));
}, { data: setup(over) });

check('không chen ngang khi đang mở hộp thoại khác', async (page) => {
  await page.evaluate(() => openModal('modal-player'));
  await finish(page, 11, 7);
  await page.waitForTimeout(3000);
  assert.strictEqual(await page.locator('#modal-honor.open').count(), 0);
  await page.evaluate(() => closeModal('modal-player'));
  await ceremony(page);
}, { data: setup() });

check('giải cũ không tự hiện, không tự công khai; vẫn xem được ở tab Xếp hạng', async (page) => {
  await page.waitForTimeout(7000);
  assert.strictEqual(await page.locator('#modal-honor.open').count(), 0);
  assert.strictEqual(await page.evaluate(() => window.__store.public_draws.length), 0);
  await page.evaluate(() => openTournamentPage('t1', 'e1', 'standings'));
  await page.click(act('honor-open'));
  await ceremony(page);
  await drawn(page, '#honor-picture');
  await page.click('#modal-honor ' + act('honor-pick', '[data-index="1"]'));
  await page.waitForFunction(() => /^Á quân/.test(document.getElementById('honor-picture').alt));
}, { data: setup((d) => { over(d); d.tournaments[0].start_date = d.tournaments[0].end_date = day(-60); }) });

check('sơ đồ đang công khai: giữ nguyên sơ đồ, thêm phần vinh danh; ngừng công khai thì ngừng hẳn', async (page) => {
  await ceremony(page);
  await page.keyboard.press('Escape');
  await published(page);
  await page.evaluate(() => { openTournamentPage('t1', 'e1', 'bracket'); return window.TourUI.actions['public-on'](); });
  let doc = await stored(page);
  assert.ok(!doc.honors_only && Object.keys(doc.matches).length === 9 && doc.honors.e1);
  await page.click(act('public-off'));
  await page.waitForFunction(() => window.__store.public_draws[0].off === true);
  await page.waitForTimeout(6000);
  doc = await stored(page);
  assert.deepStrictEqual(Object.keys(doc).sort(), ['id', 'off'], 'không tự công khai lại');
}, { data: setup(over) });

check('máy khác đã công khai cả sơ đồ thì không ghi đè', async (page) => {
  await page.evaluate(() => { window.__store.public_draws.push({ id: 't1', name: 'Giải mẫu tháng 12', events: { e1: { order: 0, name: 'x' } }, matches: { m0: {} }, honors: {} }); });
  await finish(page, 11, 7);
  await published(page);
  const doc = await stored(page);
  assert.ok(!doc.honors_only && doc.matches.m0);
}, { data: setup() });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC', 'base64');
check('VĐV: mở mã QR, bấm tên mình, đổi slogan, ghép ảnh, tải về; ảnh không rời điện thoại', async (page) => {
  await published(page);
  const view = await publicPage(page, { now: await stored(page) }, '#t1/e1'), pub = view.page;
  await pub.waitForSelector('.honor');
  assert.match(await pub.innerText('#view'), /Vô địch[\s\S]*Á quân[\s\S]*Đồng hạng ba/);
  assert.ok(await pub.isHidden('#search'), 'chưa công khai sơ đồ thì không có ô tìm trận');
  await shot(pub, 'honor-list-375');
  await pub.click('.honor button:has-text("Trần Thị Bình")');
  await drawn(pub, '#card-picture');
  const alt = () => pub.getAttribute('#card-picture', 'alt'), src = () => pub.getAttribute('#card-picture', 'src');
  assert.match(await alt(), /Vô địch, Trần Thị Bình/);
  const before = await alt(), first = await src();
  await pub.click('#card-slogan');
  await pub.waitForFunction((a) => document.getElementById('card-picture').alt !== a, before);
  await pub.setInputFiles('#card-photo', { name: 'toi.png', mimeType: 'image/png', buffer: PNG });
  await pub.waitForSelector('#card-zoom:visible');
  await pub.waitForFunction((s) => document.getElementById('card-picture').src !== s, first);
  await pub.click('#card-dialog button:has-text("Story")');
  await pub.waitForFunction(() => document.getElementById('card-picture').naturalHeight === 1920);
  const [file] = await Promise.all([pub.waitForEvent('download'), pub.click('#card-save')]);
  assert.strictEqual(file.suggestedFilename(), 'vo-dich-tran-thi-binh.jpg');
  assert.ok(fs.statSync(await file.path()).size > 60000);
  assert.ok(await pub.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.ok(await pub.evaluate(() => Array.from(document.querySelectorAll('#card-dialog button, #card-dialog input:not([type=file]), #card-dialog label')).filter((b) => b.offsetParent).every((b) => b.getBoundingClientRect().height >= 44)), 'nút đủ lớn');
  await shot(pub, 'honor-dialog-375');
  await pub.keyboard.press('Escape');
  await pub.waitForFunction(() => !document.getElementById('card-dialog').open);
  assert.match(await pub.evaluate(() => document.activeElement.textContent), /Trần Thị Bình/);
  assert.deepStrictEqual(view.sent, []);
  assert.deepStrictEqual(view.errors, []);
}, { data: setup(over) });

check('giải đơn: chỉ một tên nên không hỏi ảnh của ai', async (page) => {
  const honors = { e1: { order: 0, event: 'Đơn nam', joint: false, teams: [{ rank: 1, names: ['Đỗ Văn Ân'], fact: 'Toàn thắng 4 trận' }] } };
  const { page: pub } = await publicPage(page, { now: { name: 'Giải mẫu', date: '', honors_only: true, events: {}, matches: {}, honors } });
  await pub.click('.honor button');
  await drawn(pub, '#card-picture');
  assert.ok(await pub.isHidden('#card-who'));
}, { data: setup() });

check('tắt công khai: trang VĐV báo đã ngừng', async (page) => {
  const view = await publicPage(page, { now: { off: true } });
  await view.page.waitForFunction(() => /đã ngừng công khai/.test(document.body.innerText));
  assert.deepStrictEqual(view.errors, []);
}, { data: setup() });

(async () => {
  let passed = 0, failed = 0;
  const run = async (t) => {
    let s;
    try {
      s = await openAdmin({ width: t.options.width || 1280, height: 900, data: t.options.data });
      await t.fn(s.page);
      assert.deepStrictEqual(s.errors, []);
      passed++;
    } catch (e) { failed++; console.log(`FAIL: ${t.name} — ${e.message.slice(0, 500)}`); }
    finally { if (s) await s.close(); }
  };
  const queue = tests.slice();
  await Promise.all([1, 2, 3].map(async () => { while (queue.length) await run(queue.shift()); }));
  await closeBrowser();
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
