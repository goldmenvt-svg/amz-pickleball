#!/usr/bin/env node
// Ngày thi đấu: điều phối sân, trình chiếu bốc thăm, công khai sơ đồ. Máy chủ Firebase giả.
// Usage: node scripts/admin-courts-ui.test.js [một phần tên bài]

/* global window, document, innerWidth, openTournamentPage, loadAll, matches */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const core = require('../js/referee-core.js');
const { openAdmin, closeBrowser, sampleData } = require('./helpers/admin-page');

const only = process.argv[2];
const tests = [];
const check = (name, fn, options = {}) => { if (!only || name.includes(only)) tests.push({ name, fn, options }); };
const setup = (edit) => { const data = sampleData(); data.registrations.forEach((r) => { r.status = 'confirmed'; }); data.referee_boards = []; data.score_sheets = []; data.settings = []; data.public_draws = []; if (edit) edit(data); return data; };
const act = (name, extra = '') => `[data-action="${name}"]${extra}`;
const openTour = async (page, tab) => { await page.evaluate((t) => openTournamentPage('t1', 'e1', t), tab); await page.waitForSelector('#page-tournament.active'); };
const match = (page, id) => page.evaluate((i) => window.__store.matches.find((m) => m.id === i), id);
const court = (n) => `.court[aria-label="Sân ${n}"]`;
const shot = (page, name) => (process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, name + '.png'), fullPage: true }) : null);

check('đưa trận vào sân, chặn người đang đánh, nhập điểm xong sân tự trống', async (page) => {
  await openTour(page, 'courts');
  assert.strictEqual(await page.locator('.court').count(), 8);
  const id = await page.getAttribute(act('court-call', '[data-court="1"].btn'), 'data-id');
  await page.click(act('court-call', '[data-court="1"].btn'));
  await page.waitForSelector(court(1) + '.live');
  const saved = await match(page, id);
  assert.strictEqual(saved.court_number, 1);
  assert.ok(Date.parse(saved.on_court_at));
  assert.match(await page.innerText(court(1)), /Vừa vào sân/);
  assert.match(await page.innerText('#tour-body'), /đang đánh ở sân 1/);
  await shot(page, 'courts');
  await page.click(court(1) + ' ' + act('score'));
  await page.waitForSelector('.modal-overlay.open .score-input, .open .score-input');
  const boxes = page.locator('.open .score-input');
  await boxes.nth(0).fill('11');
  await boxes.nth(1).fill('4');
  await page.click('.open ' + act('modal-score') + ', .open .btn-primary');
  await page.waitForFunction((i) => window.__store.matches.find((m) => m.id === i).status === 'completed', id);
  await page.waitForFunction((s) => !document.querySelector(s).classList.contains('live'), court(1));
}, { data: setup() });
check('chọn sân khác ở danh sách chờ, rồi cho rời sân', async (page) => {
  await openTour(page, 'courts');
  const chip = page.locator(act('court-call', '.tour-chip[data-court="5"]')).first(), id = await chip.getAttribute('data-id');
  await chip.click();
  await page.waitForSelector(court(5) + '.live');
  await page.click(act('court-leave'));
  await page.waitForFunction((i) => window.__store.matches.find((m) => m.id === i).on_court_at === null, id);
  assert.strictEqual((await match(page, id)).status, 'scheduled');
}, { data: setup() });
check('mất mạng thì không đổi gì; trang vừa màn hình điện thoại, nút đủ lớn', async (page) => {
  await openTour(page, 'courts');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.ok(await page.$$eval('.courts button, .court-wait button', (els) => els.every((e) => e.offsetHeight >= 44 && e.offsetWidth >= 44)));
  await shot(page, 'courts-375');
  await page.evaluate(() => { window.__offline = true; });
  await page.click(act('court-call', '[data-court="1"].btn'));
  await page.waitForFunction(() => /Chưa lưu được/.test(document.body.innerText));
  assert.strictEqual(await page.locator('.court.live').count(), 0);
}, { data: setup(), width: 375 });

check('trình chiếu: từng đội vào bảng, tự chạy, hiện hết; không ghi gì vào dữ liệu', async (page) => {
  await openTour(page, 'bracket');
  const writes = await page.evaluate(() => window.__writes.length);
  await page.click(act('draw-show'));
  const filled = () => page.$$eval('#draw-show li', (els) => els.filter((e) => e.textContent).length);
  assert.strictEqual(await filled(), 0);
  await page.click('[data-show="next"]');
  assert.strictEqual(await filled(), 1);
  assert.match(await page.innerText('.show-now'), /vào Bảng A/);
  await page.evaluate(() => { window.DrawShow.pace = 60; });
  await page.click('[data-show="auto"]');
  await page.waitForFunction(() => document.querySelector('[data-show="next"]').disabled);
  assert.strictEqual(await filled(), 4);
  await page.click('[data-show="again"]');
  await page.click('[data-show="next"]');
  await page.click('[data-show="next"]');
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'show.png') });
  await page.click('[data-show="all"]');
  assert.strictEqual(await filled(), 4);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.getElementById('draw-show'));
  assert.strictEqual(await page.evaluate(() => window.__writes.length), writes);
}, { data: setup() });

const publicPage = async (admin, doc) => {
  const page = await admin.context().newPage(), errors = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === 'firestore.googleapis.com') return doc.now ? route.fulfill({ json: { fields: core.refToFirestore(doc.now).mapValue.fields } }) : route.fulfill({ status: 404, json: {} });
    if (url.hostname !== 'amz.test' || !/^\/(so-do\.html|js\/(public-draw|public-honor|honor-card|referee-core)\.js)$/.test(url.pathname)) return route.abort();
    return route.fulfill({ contentType: (url.pathname.endsWith('.js') ? 'text/javascript' : 'text/html') + '; charset=utf-8', body: fs.readFileSync(path.join(__dirname, '..', url.pathname), 'utf8') });
  });
  await page.goto('http://amz.test/so-do.html#t1');
  return { page, errors };
};
const stored = (page) => page.evaluate(() => window.__store.public_draws.find((d) => d.id === 't1'));
check('công khai: chỉ khi bấm, không lộ liên hệ hay Elo, tự cập nhật, ngừng là hết xem', async (page) => {
  await openTour(page, 'bracket');
  assert.strictEqual(await stored(page), undefined);
  await page.click(act('public-open'));
  await page.click(act('public-on'));
  await page.waitForSelector('#modal-referee svg');
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'public-modal.png') });
  const doc = { now: await stored(page) };
  assert.ok(!/phone|email|elo|09\d{8}|"r\d"/i.test(JSON.stringify(doc.now)));
  const view = await publicPage(page, doc), pub = view.page;
  await pub.waitForSelector('.group');
  assert.match(await pub.innerText('body'), /Giải mẫu tháng 12[\s\S]*Bảng A/);
  assert.doesNotMatch(await pub.innerText('#view'), /Đi tiếp/, 'bảng chưa đấu xong');
  await pub.fill('#find', 'bui thanh');
  assert.strictEqual(await pub.locator('.match').count(), 3);
  assert.doesNotMatch(await pub.innerText('#view'), /Vòng bảng/);
  await pub.setViewportSize({ width: 375, height: 812 });
  await shot(pub, 'public-find');
  await pub.fill('#find', 'không có ai');
  assert.match(await pub.innerText('#view'), /Không thấy trận nào/);
  await pub.fill('#find', '');
  await pub.click('summary');
  await shot(pub, 'public-375');
  assert.ok(await pub.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.evaluate(async () => { const m = window.__store.matches.find((x) => x.status !== 'completed'); m.court_number = 3; await loadAll(); matches.find((x) => x.id === m.id).on_court_at = new Date().toISOString(); await window.PublicUI.sync(); });
  doc.now = await stored(page);
  await pub.click('#again');
  await pub.waitForSelector('.match.live');
  assert.ok(await pub.locator('details[open]').count(), 'cập nhật không đóng danh sách đang xem');
  await page.click(act('public-off'));
  await page.waitForFunction(() => window.__store.public_draws.length === 0);
  doc.now = null;
  await pub.click('#again');
  await pub.waitForFunction(() => /đã ngừng công khai/.test(document.body.innerText));
  assert.deepStrictEqual(view.errors, []);
}, { data: setup() });
check('sơ đồ công khai có nhánh loại trực tiếp', async (page) => {
  await openTour(page, 'bracket');
  await page.evaluate(() => window.TourUI.actions['public-on']());
  const view = await publicPage(page, { now: await stored(page) });
  await view.page.waitForSelector('.round');
  assert.match(await view.page.innerText('.rounds'), /Bán kết[\s\S]*Chung kết[\s\S]*Thắng BK1/);
  assert.match(await view.page.innerText('.group'), /Đi tiếp/);
  await shot(view.page, 'public-tree');
  assert.deepStrictEqual(view.errors, []);
}, { data: setup((d) => {
  d.matches.forEach((m) => { if (m.status !== 'completed') Object.assign(m, { status: 'completed', score_a: 11, score_b: 5, winner_id: m.team_a_id }); });
  const ko = (id, round, pos, a, b) => ({ id, event_id: 'e1', round_type: round, bracket_pos: pos, team_a_id: a, team_b_id: b, status: 'scheduled', score_a: null, score_b: null, winner_id: null });
  d.matches.push(ko('s1', 'semifinal', 1, 'r0', 'r3'), ko('s2', 'semifinal', 2, 'r1', 'r2'), ko('f', 'final', 1, null, null));
}) });

(async () => {
  let passed = 0, failed = 0;
  const run = async (t) => {
    let s;
    try {
      s = await openAdmin({ width: t.options.width || 1280, height: 900, data: t.options.data });
      await t.fn(s.page);
      assert.deepStrictEqual(s.errors, []);
      passed++;
    } catch (e) { failed++; console.log(`FAIL: ${t.name} — ${e.message}`); }
    finally { if (s) await s.close(); }
  };
  const queue = tests.slice();
  await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) await run(queue.shift()); }));
  await closeBrowser();
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
