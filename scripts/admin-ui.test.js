#!/usr/bin/env node
// Browser tests for admin.html against an in-memory Firebase stand-in (no live services).
// Usage: node scripts/admin-ui.test.js

/* global window, document, innerWidth, getComputedStyle, goPage, matches, openReg2Modal, saveReg2, submitScore, renderScores, _scoreDrafts, rejectWebReg, getConfirmedTeamsForDraw, registrations, generateBracketPreview, confirmBracket */

const assert = require('assert');
const { openAdmin, closeBrowser, sampleData } = require('./helpers/admin-page');

let passCount = 0;
let failCount = 0;
const tests = [];
const check = (label, options, fn) => tests.push({ label, options, fn });
async function run({ label, options, fn }) {
  let session;
  try {
    session = await openAdmin(Object.assign({ width: 1280, height: 900 }, options));
    await fn(session.page);
    assert.deepStrictEqual(session.errors, []);
    passCount++;
    console.log(`PASS: ${label}`);
  } catch (err) {
    failCount++;
    console.log(`FAIL: ${label} — ${err.message}`);
  } finally {
    if (session) await session.close();
  }
}

function contrast(rgbA, rgbB) {
  const luminance = (rgb) => {
    const [r, g, b] = rgb.match(/\d+/g).slice(0, 3).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [luminance(rgbA), luminance(rgbB)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

const openScores = (page) => page.evaluate(() => goPage('scores'))
  .then(() => page.waitForSelector('#sa-m3'));
const stubScoreCommit = (page, fails) => page.evaluate((shouldFail) => {
  window.commitScoreAndEloTransaction = async (matchId, scoreA, scoreB) => {
    if (shouldFail) throw new Error('mất mạng');
    return {
      scoreA, scoreB, winnerId: matches.find((m) => m.id === matchId).team_a_id, eloDelta: 0, playerIdsA: [], playerIdsB: [],
      eloPlayerUpdates: [], playerUpdates: [], resultRevision: 1, operationId: 'op', action: 'submit', advanced: null,
    };
  };
}, fails);

function withSchedule(times) {
  const matches = sampleData().matches;
  Object.keys(times).forEach((id) => Object.assign(matches.find((m) => m.id === id), times[id]));
  return { matches };
}

(async () => {
  // ---- Check-in ----
  check('sửa đăng ký giữ nguyên check-in', {}, async (page) => {
    await page.evaluate(async () => { openReg2Modal('r0'); await saveReg2(); });
    const w = await page.evaluate(() => window.__writes.find((x) => x.col === 'registrations' && x.id === 'r0'));
    // Not written at all, so a check-in made on another device is never overwritten.
    assert.strictEqual('checkin_status' in w.data, false);
    assert.strictEqual(await page.evaluate(() => registrations.find((r) => r.id === 'r0').checkin_status), 'checked_in');
  });
  check('đổi VĐV trong đăng ký thì phải check-in lại', { data: { registrations: sampleData().registrations.slice(0, 3) } }, async (page) => {
    await page.evaluate(async () => { openReg2Modal('r0'); document.getElementById('r2-p2').value = 'p7'; await saveReg2(); });
    const w = await page.evaluate(() => window.__writes.find((x) => x.col === 'registrations' && x.id === 'r0'));
    assert.strictEqual(w.data.checkin_status, 'pending');
  });

  // ---- Nhập điểm ----
  check('lưu một trận không xóa điểm đang gõ ở trận khác', {}, async (page) => {
    await openScores(page);
    await stubScoreCommit(page, false);
    await page.fill('#sa-m3', '9');
    const plus = page.locator('.score-side', { has: page.locator('#sb-m3') }).locator('.score-step').last();
    for (let i = 0; i < 3; i++) await plus.click();
    await page.fill('#sa-m2', '11');
    await page.fill('#sb-m2', '5');
    await page.evaluate(() => submitScore('m2'));
    assert.strictEqual(await page.locator('#sa-m2').count(), 0);
    assert.strictEqual(await page.inputValue('#sa-m3'), '9');
    assert.strictEqual(await page.inputValue('#sb-m3'), '3');
    assert.strictEqual(await page.evaluate(() => 'm2' in _scoreDrafts), false);
  });
  check('đổi bộ lọc không xóa điểm đang gõ', {}, async (page) => {
    await openScores(page);
    await page.fill('#sa-m3', '9');
    await page.selectOption('#scores-filter', 'completed');
    await page.selectOption('#scores-filter', 'pending');
    assert.strictEqual(await page.inputValue('#sa-m3'), '9');
  });
  check('lưu lỗi thì điểm của trận đó vẫn còn', {}, async (page) => {
    await openScores(page);
    await stubScoreCommit(page, true);
    await page.fill('#sa-m2', '11');
    await page.fill('#sb-m2', '5');
    await page.evaluate(async () => { await submitScore('m2'); renderScores(); });
    assert.strictEqual(await page.inputValue('#sa-m2'), '11');
    assert.strictEqual(await page.inputValue('#sb-m2'), '5');
  });
  check('tên đội thắng đủ tương phản', {}, async (page) => {
    await openScores(page);
    await page.selectOption('#scores-filter', 'completed');
    const color = await page.evaluate(() => getComputedStyle(document.querySelector('#scores-container .score-teams > span')).color);
    assert.ok(contrast(color, 'rgb(255, 255, 255)') >= 4.5, `${color} trên nền trắng`);
  });
  check('hạng 1–3 điểm phong độ đủ tương phản', {}, async (page) => {
    const color = await page.evaluate(() => getComputedStyle(document.querySelector('#elo-table .standings-rank')).color);
    assert.ok(contrast(color, 'rgb(255, 255, 255)') >= 4.5, `${color} trên nền trắng`);
  });

  // ---- Lịch ----
  const sameCourt = withSchedule({
    m2: { court_number: 1, scheduled_time: '2026-12-27T08:00' },
    m3: { court_number: 1, scheduled_time: '2026-12-27T08:00' },
  });
  check('cảnh báo trùng sân hiện ngay khi mở lịch và hết khi đổi trận kia', { data: sameCourt }, async (page) => {
    await page.evaluate(() => goPage('schedule'));
    await page.waitForSelector('.schedule-match');
    assert.match(await page.textContent('#conflict-m2'), /Trùng sân 1 lúc 08:00/);
    assert.match(await page.textContent('#conflict-m3'), /Trùng sân 1 lúc 08:00/);
    await page.selectOption('select[data-mid="m3"]', '2');
    assert.strictEqual((await page.textContent('#conflict-m2')).trim(), '');
  });
  const knockout = withSchedule({ m2: { court_number: 1, scheduled_time: '2026-12-27T08:00' } });
  knockout.matches.push({ id: 'k1', event_id: 'e1', group_id: null, round_type: 'final', team_a_id: null, team_b_id: null, status: 'scheduled', score_a: null, score_b: null, winner_id: null, court_number: 1, scheduled_time: '2026-12-27T08:00' });
  check('trận vòng loại cũng có cảnh báo trùng sân', { data: knockout }, async (page) => {
    await page.evaluate(() => goPage('schedule'));
    await page.waitForSelector('.schedule-match');
    assert.match(await page.textContent('#conflict-k1'), /Trùng sân 1/);
  });

  // ---- Hôm nay và đơn website ----
  const web = sampleData();
  web.tournaments.push({ id: 't2', name: 'Giải mẫu cũ', start_date: '2026-11-01', court_count: 8, status: 'open' });
  web.events.push({ id: 'e2', tournament_id: 't2', name: 'Đôi nam', event_type: 'mens_doubles', status: 'open' });
  Object.assign(web.web_registrations[2], { tournament_id: 't2', event_id: 'e2', event_name: 'Đôi nam' });
  const webData = { tournaments: web.tournaments, events: web.events, web_registrations: web.web_registrations };
  check('Hôm nay đếm đơn website, kể cả của giải khác', { data: webData }, async (page) => {
    await page.evaluate(() => goPage('dashboard'));
    const todo = page.locator('.todo-list li', { hasText: 'đơn từ website chờ duyệt' });
    assert.match(await todo.textContent({ timeout: 2000 }), /3\s*đơn từ website chờ duyệt/);
    await todo.getByRole('button', { name: 'Xem' }).click();
    await page.waitForTimeout(100);
    assert.strictEqual(await page.locator('#web-regs-table tr').count(), 3);
    assert.strictEqual(await page.textContent('#webRegCount'), '3');
    await page.evaluate(() => rejectWebReg('w0'));
    assert.match(await page.textContent('.todo-list'), /2\s*đơn từ website chờ duyệt/);
  });
  check('lọc đăng ký theo giải không giấu đơn website của giải khác', { data: webData }, async (page) => {
    await page.evaluate(() => goPage('registrations'));
    await page.selectOption('#filterTournament', 't1');
    assert.strictEqual(await page.locator('#web-regs-table tr').count(), 3);
    assert.match(await page.textContent('#web-regs-table'), /Giải mẫu cũ/);
  });
  check('VĐV đăng ký gần đây xếp mới nhất trước', {}, async (page) => {
    assert.match(await page.textContent('#recent-players tr:first-child'), /Hồ Ngọc Khánh/);
  });
  check('đơn website hiện dạng thẻ, không tràn ngang ở 375px', { width: 375, height: 812 }, async (page) => {
    await page.evaluate(() => goPage('registrations'));
    assert.strictEqual(await page.getAttribute('#web-regs-table td:nth-child(2)', 'data-label'), 'SĐT');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });

  // ---- Bốc thăm ----
  const seeded = sampleData().registrations;
  seeded.forEach((r) => { r.status = 'confirmed'; });
  seeded[0].seed_number = 1;
  check('bốc thăm nhận số hạt giống từ đăng ký', { data: { registrations: seeded, matches: [], groups: [] } }, async (page) => {
    const teams = await page.evaluate(() => getConfirmedTeamsForDraw('e1').map((t) => t.seed));
    assert.deepStrictEqual(teams, [1, null, null, null]);
  });

  const drawData = { data: { registrations: seeded, matches: [], groups: [] } };
  const previewDraw = (page) => page.evaluate(() => goPage('bracket'))
    .then(() => page.waitForSelector('#btn-gen-bracket:enabled'))
    .then(() => page.click('#btn-gen-bracket'))
    .then(() => page.waitForSelector('#bracket-preview', { state: 'visible' }));
  const groupWrites = (page) => page.evaluate(() => window.__writes.filter((w) => w.col === 'groups').length);
  check('chốt bảng khi danh sách không đổi', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(() => confirmBracket());
    assert.strictEqual(await groupWrites(page), 1);
  });
  check('bốc lại bị trùng hạt giống thì bản bốc cũ không chốt được nữa', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => { registrations.find((r) => r.id === 'r1').seed_number = 1; generateBracketPreview(); await confirmBracket(); });
    assert.strictEqual(await page.isVisible('#bracket-preview'), false);
    assert.strictEqual(await groupWrites(page), 0);
  });
  check('đổi hạt giống sau khi bốc thì phải bốc lại mới chốt được', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => { registrations.find((r) => r.id === 'r1').seed_number = 2; await confirmBracket(); });
    assert.strictEqual(await groupWrites(page), 0);
    assert.strictEqual(await page.isVisible('#bracket-preview'), false);
  });

  const PARALLEL = 4;
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (tests.length) await run(tests.shift()); }));
  await closeBrowser();
  console.log(`\n${passCount} passed, ${failCount} failed`);
  process.exit(failCount ? 1 : 0);
})();
