#!/usr/bin/env node
// Browser tests for admin.html against an in-memory Firebase stand-in (no live services).
// Usage: node scripts/admin-ui.test.js

/* global window, document, innerWidth, getComputedStyle, goPage, matches, openReg2Modal, saveReg2, saveRowScore, renderScores, renderToday, getTeamName, _scoreDrafts, rejectWebReg, getConfirmedTeamsForDraw, registrations, openTournamentPage, drawTeams, confirmDraw, resetBracket, generateKnockout, events, groups, writeImportData, planPairs, getEligiblePlayersForPairing, updateAutoPairStatus, openPlayerModal */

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
      matchId, scoreA, scoreB, winnerId: matches.find((m) => m.id === matchId).team_a_id, eloDelta: 0, playerIdsA: [], playerIdsB: [],
      eloPlayerUpdates: [], playerUpdates: [], resultRevision: 1, operationId: 'op', action: 'submit', advanced: null,
    };
  };
}, fails);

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
    await page.evaluate(() => saveRowScore('m2', 's'));
    assert.strictEqual(await page.locator('#sa-m2').count(), 0);
    assert.strictEqual(await page.inputValue('#sa-m3'), '9');
    assert.strictEqual(await page.inputValue('#sb-m3'), '3');
    assert.strictEqual(await page.evaluate(() => 'm2' in _scoreDrafts), false);
  });
  check('đổi bộ lọc không xóa điểm đang gõ', {}, async (page) => {
    await openScores(page);
    await page.fill('#sa-m3', '9');
    await page.selectOption('#scores-filter', 'done');
    await page.selectOption('#scores-filter', 'pending');
    assert.strictEqual(await page.inputValue('#sa-m3'), '9');
  });
  check('lưu lỗi thì điểm của trận đó vẫn còn', {}, async (page) => {
    await openScores(page);
    await stubScoreCommit(page, true);
    await page.fill('#sa-m2', '11');
    await page.fill('#sb-m2', '5');
    await page.evaluate(async () => { await saveRowScore('m2', 's'); renderScores(); });
    assert.strictEqual(await page.inputValue('#sa-m2'), '11');
    assert.strictEqual(await page.inputValue('#sb-m2'), '5');
  });
  check('tên đội thắng đủ tương phản', {}, async (page) => {
    await openScores(page);
    await page.selectOption('#scores-filter', 'done');
    const [color, ground] = await page.evaluate(() => { const s = getComputedStyle(document.querySelector('#scores-container .mrow .win')); return [s.color, s.backgroundColor]; });
    assert.ok(contrast(color, ground) >= 4.5, `${color} trên ${ground}`);
  });
  check('hạng 1–3 điểm phong độ đủ tương phản', {}, async (page) => {
    const color = await page.evaluate(() => getComputedStyle(document.querySelector('#elo-table .standings-rank')).color);
    assert.ok(contrast(color, 'rgb(255, 255, 255)') >= 4.5, `${color} trên nền trắng`);
  });

  // ---- Hôm nay và đơn website ----
  const web = sampleData();
  web.tournaments.push({ id: 't2', name: 'Giải mẫu cũ', start_date: '2026-11-01', court_count: 8, status: 'open' });
  web.events.push({ id: 'e2', tournament_id: 't2', name: 'Đôi nam', event_type: 'mens_doubles', status: 'open' });
  Object.assign(web.web_registrations[2], { tournament_id: 't2', event_id: 'e2', event_name: 'Đôi nam' });
  const webData = { tournaments: web.tournaments, events: web.events, web_registrations: web.web_registrations };
  check('Hôm nay: chỉ ra trận nên nhập điểm trước và mở đúng trận đó', {}, async (page) => {
    await page.evaluate(() => {
      Object.assign(matches.find((m) => m.id === 'm3'), { scheduled_time: '2020-01-05T09:00', court_number: 4 });
      goPage('dashboard');
      renderToday();
    });
    assert.match(await page.innerText('.today-next'), /Việc nên làm bây giờ[^]*09:00[^]*sân 4 chưa có điểm/);
    await page.getByRole('button', { name: 'Nhập điểm trận này' }).click();
    await page.waitForSelector('#page-scores.active');
    assert.strictEqual(await page.evaluate(() => document.activeElement.dataset.id), 'm3');
    await page.evaluate(() => { matches.forEach((m) => { m.scheduled_time = '2099-01-05T09:00'; }); goPage('dashboard'); renderToday(); });
    assert.match(await page.innerText('.today-next'), /Trận sắp tới[^]*09:00/);
    assert.ok(!/chưa có điểm/.test(await page.innerText('.today-next')));
  });
  check('nút lưu ghi rõ đội thắng khi đã đủ hai điểm', {}, async (page) => {
    await openScores(page);
    const button = page.locator('.mrow[data-id="m2"] [data-action="row-score"]');
    const winner = await page.evaluate(() => getTeamName(matches.find((m) => m.id === 'm2').team_a_id));
    assert.strictEqual(await button.innerText(), 'Bấm + để nhập điểm');
    await page.fill('#sa-m2', '11');
    assert.strictEqual(await button.innerText(), 'Lưu điểm');
    await page.fill('#sb-m2', '7');
    assert.strictEqual(await button.innerText(), `Lưu, ${winner} thắng 11–7`);
    await page.evaluate(() => renderScores());
    assert.strictEqual(await button.innerText(), `Lưu, ${winner} thắng 11–7`);
    await page.fill('#sb-m2', '11');
    assert.strictEqual(await button.innerText(), 'Lưu điểm');
  });
  check('Nhập điểm: khi xem tất cả, trận chưa có điểm đứng trước', {}, async (page) => {
    await openScores(page);
    await page.evaluate(() => matches.forEach((m) => { m.scheduled_time = m.status === 'completed' ? '2026-12-27T08:00' : '2026-12-27T09:00'; }));
    await page.selectOption('#scores-filter', 'all');
    const done = await page.$$eval('#scores-container .mrow', (rows) => rows.map((r) => r.classList.contains('done')));
    assert.ok(done.includes(true));
    assert.deepStrictEqual(done, done.slice().sort());
  });
  check('Hôm nay đếm đơn website, kể cả của giải khác', { data: webData }, async (page) => {
    await page.evaluate(() => goPage('dashboard'));
    const todo = page.locator('.todo-list li', { hasText: 'đơn từ website chờ duyệt' });
    assert.match(await todo.textContent({ timeout: 2000 }), /3\s*đơn từ website chờ duyệt/);
    await todo.getByRole('button', { name: 'Duyệt đơn' }).click();
    await page.waitForSelector('#page-tournament.active');
    assert.strictEqual(await page.locator('.web-card').count(), 2);
    await page.evaluate(() => rejectWebReg('w0'));
    assert.match(await page.textContent('.todo-list'), /2\s*đơn từ website chờ duyệt/);
  });
  check('VĐV đăng ký gần đây xếp mới nhất trước', {}, async (page) => {
    assert.match(await page.textContent('#recent-players tr:first-child'), /Hồ Ngọc Khánh/);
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
  const previewDraw = (page) => page.evaluate(() => openTournamentPage('t1', 'e1', 'bracket'))
    .then(() => page.click('[data-action="draw"]'))
    .then(() => page.waitForSelector('[data-action="confirm-draw"]'));
  const groupWrites = (page) => page.evaluate(() => window.__writes.filter((w) => w.col === 'groups').length);
  check('chốt bảng khi danh sách không đổi', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(() => confirmDraw());
    assert.strictEqual(await groupWrites(page), 1);
  });
  check('bốc lại bị trùng hạt giống thì bản bốc cũ không chốt được nữa', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => { registrations.find((r) => r.id === 'r1').seed_number = 1; drawTeams(); await confirmDraw(); });
    assert.strictEqual(await page.isVisible('[data-action="confirm-draw"]'), false);
    assert.strictEqual(await groupWrites(page), 0);
  });
  check('đổi hạt giống sau khi bốc thì phải bốc lại mới chốt được', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => { registrations.find((r) => r.id === 'r1').seed_number = 2; await confirmDraw(); });
    assert.strictEqual(await groupWrites(page), 0);
    assert.strictEqual(await page.isVisible('[data-action="confirm-draw"]'), false);
  });

  // ---- Dữ liệu đổi ở máy khác ----
  const toastText = (page) => page.textContent('#toast');
  check('chốt bảng ghi mã, cách xếp và số lần bốc', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(() => confirmDraw());
    const ev = await page.evaluate(() => window.__store.events[0]);
    assert.strictEqual(ev.bracket_revision, 1);
    assert.strictEqual(ev.draw_method, 'seeded');
    assert.strictEqual(ev.draw_adjusted, false);
    assert.match(ev.draw_seed, /^\w{4}-\w{4}$/);
    assert.strictEqual(await page.evaluate(() => window.__store.matches.length), 6);
    assert.match(await toastText(page), /Đã chốt và tạo 6 trận/);
  });
  check('máy khác đã chốt: không ghi gì và báo', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => { window.__store.events[0].bracket_revision = 1; await confirmDraw(); });
    assert.strictEqual(await groupWrites(page), 0);
    assert.match(await toastText(page), /Dữ liệu đã đổi ở máy khác/);
    assert.strictEqual(await page.isVisible('[data-action="confirm-draw"]'), false);
    assert.strictEqual(await page.evaluate(() => events[0].bracket_revision), 1);
  });
  check('máy khác thêm một đội: không ghi gì và báo', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => {
      window.__store.registrations.push({ id: 'r9', event_id: 'e1', player_1_id: 'p0', player_2_id: 'p3', status: 'confirmed' });
      await confirmDraw();
    });
    assert.strictEqual(await groupWrites(page), 0);
    assert.match(await toastText(page), /Dữ liệu đã đổi ở máy khác/);
    assert.match(await page.innerText('#tour-body'), /5 đội đã xác nhận/);
  });
  check('mất mạng lúc chốt: không ghi gì, bản bốc còn đó để thử lại', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => { window.__offline = true; await confirmDraw(); });
    assert.strictEqual(await groupWrites(page), 0);
    assert.match(await toastText(page), /chưa có gì được lưu/);
    assert.strictEqual(await page.isVisible('[data-action="confirm-draw"]'), true);
    await page.evaluate(async () => { window.__offline = false; await confirmDraw(); });
    assert.strictEqual(await groupWrites(page), 1);
  });

  // 4 bảng, mỗi bảng 2 đội, đã đấu xong vòng bảng.
  const finished = (eventFields) => {
    const base = sampleData();
    const names = 'ABCD'.split('');
    return { data: {
      players: Array.from({ length: 16 }, (_, i) => ({ id: 'p' + i, full_name: 'VĐV ' + i, gender: 'male', elo_score: 1000, created_at: '2026-12-01T01:00:00Z' })),
      events: [Object.assign({}, base.events[0], { bracket_revision: 1, knockout_generated: false, knockout_match_ids: [], final_match_id: null }, eventFields)],
      registrations: Array.from({ length: 8 }, (_, i) => ({ id: 'r' + i, event_id: 'e1', player_1_id: 'p' + i * 2, player_2_id: 'p' + (i * 2 + 1), status: 'confirmed', payment_status: 'paid' })),
      groups: names.map((n, i) => ({ id: 'g' + i, event_id: 'e1', name: 'Bảng ' + n, group_order: i + 1, team_ids: ['r' + i * 2, 'r' + (i * 2 + 1)] })),
      matches: names.map((_, i) => ({ id: 'm' + i, event_id: 'e1', group_id: 'g' + i, round_type: 'group', team_a_id: 'r' + i * 2, team_b_id: 'r' + (i * 2 + 1),
        status: 'completed', score_a: 11, score_b: 5, winner_id: 'r' + i * 2, court_number: null, scheduled_time: null })),
    } };
  };
  const knockoutRounds = (page) => page.evaluate(() => window.__store.matches.filter((m) => m.round_type !== 'group').map((m) => m.round_type));
  const openFinished = (page) => page.evaluate(() => goPage('scores')).then(() => page.waitForSelector('#scores-container .mrow, #scores-container .empty-state'));
  const makeKnockout = async (page) => { await openFinished(page); await page.evaluate(() => generateKnockout('e1')); };
  check('giải cũ không có trường mới: vòng loại như trước', finished({}), async (page) => {
    await makeKnockout(page);
    assert.deepStrictEqual(await knockoutRounds(page), ['quarterfinal', 'quarterfinal', 'quarterfinal', 'quarterfinal', 'semifinal', 'semifinal', 'final']);
  });
  check('tạo vòng loại theo 1 đội mỗi bảng và có tranh hạng 3', finished({ advance_per_group: 1, third_place: true }), async (page) => {
    await makeKnockout(page);
    assert.deepStrictEqual(await knockoutRounds(page), ['semifinal', 'semifinal', 'final', 'third_place']);
    assert.match(await page.textContent('#scores-container'), /Tranh hạng 3/);
    assert.match(await page.textContent('#scores-container'), /Chờ đội thua bán kết/);
  });
  check('máy khác đã tạo vòng loại: không tạo thêm', finished({}), async (page) => {
    await openFinished(page);
    await page.evaluate(async () => {
      Object.assign(window.__store.events[0], { knockout_generated: true, knockout_match_ids: ['k1'], final_match_id: 'k1' });
      window.__store.matches.push({ id: 'k1', event_id: 'e1', group_id: null, round_type: 'final', team_a_id: 'r0', team_b_id: 'r2', status: 'scheduled', score_a: null, score_b: null, winner_id: null });
      await generateKnockout('e1');
    });
    assert.deepStrictEqual(await knockoutRounds(page), ['final']);
    assert.match(await toastText(page), /Dữ liệu đã đổi ở máy khác/);
    assert.match(await page.textContent('#scores-container'), /Chung kết/);
  });
  check('vòng tròn: không có nút và không tạo được vòng loại', finished({ format: 'round_robin' }), async (page) => {
    await openFinished(page);
    assert.strictEqual(await page.isVisible('#page-scores [data-action="make-knockout"]'), false);
    await page.evaluate(() => generateKnockout('e1'));
    assert.deepStrictEqual(await knockoutRounds(page), []);
  });
  check('máy khác đã nhập điểm: chia lại từ đầu bị từ chối, trận còn nguyên', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => {
      await confirmDraw();
      Object.assign(window.__store.matches[0], { status: 'completed', score_a: 11, score_b: 3, winner_id: window.__store.matches[0].team_a_id });
      await resetBracket('e1');
    });
    assert.strictEqual(await page.evaluate(() => window.__store.matches.length), 6);
    assert.ok(page.dialogs.some((m) => /Không thể reset bảng đấu/.test(m)));
    assert.strictEqual(await page.evaluate(() => matches.filter((m) => m.status === 'completed').length), 1);
  });
  check('chia lại từ đầu xóa hết trận và bảng khi chưa có kết quả', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => { await confirmDraw(); await resetBracket('e1'); });
    assert.deepStrictEqual(await page.evaluate(() => [window.__store.matches.length, window.__store.groups.length, matches.length, groups.length]), [0, 0, 0, 0]);
    await page.click('[data-action="draw"]');
    await page.evaluate(() => confirmDraw());
    assert.strictEqual(await page.evaluate(() => window.__store.events[0].bracket_revision), 2);
  });
  check('mất mạng lúc chia lại: không xóa gì', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => { await confirmDraw(); window.__offline = true; await resetBracket('e1'); });
    assert.deepStrictEqual(await page.evaluate(() => [window.__store.matches.length, matches.length]), [6, 6]);
  });
  const ticks = async (page) => {
    await page.evaluate(() => openTournamentPage('t1', 'e1', 'standings'));
    return page.locator('#tour-body tr.advancing').count();
  };
  const five = sampleData();
  five.registrations.push({ id: 'r4', event_id: 'e1', player_1_id: 'p0', player_2_id: 'p2', status: 'confirmed' });
  five.matches.push({ id: 'm9', event_id: 'e1', group_id: 'g1', round_type: 'group', team_a_id: 'r0', team_b_id: 'r4', status: 'scheduled', score_a: null, score_b: null, winner_id: null });
  check('một bảng 5 đội: xếp hạng đánh dấu 4 đội đi tiếp', { data: { registrations: five.registrations, matches: five.matches } }, async (page) => {
    assert.strictEqual(await ticks(page), 4);
  });
  check('xếp hạng đánh dấu 1 đội mỗi bảng khi chọn 1 đội đi tiếp', finished({ advance_per_group: 1 }), async (page) => {
    assert.strictEqual(await ticks(page), 4);
  });

  // ---- Tranh hạng 3 ----
  const saveScore = (page, id, a, b) => page.evaluate(async ([mid, sa, sb]) => {
    document.getElementById('sa-' + mid).value = sa;
    document.getElementById('sb-' + mid).value = sb;
    await saveRowScore(mid, 's');
  }, [id, a, b]);
  const roundIds = (page, type) => page.evaluate((t) => window.__store.matches.filter((m) => m.round_type === t).map((m) => m.id), type);
  const teamsOf = (page, where, id) => page.evaluate(([w, i]) => {
    const m = (w === 'store' ? window.__store.matches : matches).find((x) => x.id === i);
    return [m.team_a_id, m.team_b_id];
  }, [where, id]);
  const withThird = finished({ advance_per_group: 1, third_place: true });
  check('lưu bán kết: đội thắng vào chung kết, đội thua vào tranh hạng 3 trong một giao dịch', withThird, async (page) => {
    await makeKnockout(page);
    const [semi] = await roundIds(page, 'semifinal');
    const [final] = await roundIds(page, 'final');
    const [third] = await roundIds(page, 'third_place');
    const [a, b] = await teamsOf(page, 'store', semi);
    await saveScore(page, semi, 11, 6);
    for (const where of ['store', 'screen']) {
      assert.deepStrictEqual(await teamsOf(page, where, final), [a, null], where);
      assert.deepStrictEqual(await teamsOf(page, where, third), [b, null], where);
    }
  });
  check('không có tranh hạng 3: lưu bán kết như trước', finished({ advance_per_group: 1 }), async (page) => {
    await makeKnockout(page);
    const [semi] = await roundIds(page, 'semifinal');
    const [final] = await roundIds(page, 'final');
    const [, b] = await teamsOf(page, 'store', semi);
    await saveScore(page, semi, 6, 11);
    assert.deepStrictEqual(await teamsOf(page, 'store', final), [b, null]);
  });
  check('ô tranh hạng 3 đã có đội khác: không ghi đè', withThird, async (page) => {
    await makeKnockout(page);
    const [semi] = await roundIds(page, 'semifinal');
    const [third] = await roundIds(page, 'third_place');
    await page.evaluate((id) => { window.__store.matches.find((m) => m.id === id).team_a_id = 'r7'; }, third);
    await saveScore(page, semi, 11, 6);
    assert.deepStrictEqual(await teamsOf(page, 'store', third), ['r7', null]);
    assert.strictEqual(await page.evaluate((id) => window.__store.matches.find((m) => m.id === id).status, semi), 'completed');
  });
  check('lưu bán kết lỗi: cả điểm, chung kết và tranh hạng 3 đều không đổi', withThird, async (page) => {
    await makeKnockout(page);
    const [semi] = await roundIds(page, 'semifinal');
    const snapshot = () => page.evaluate(() => JSON.stringify([window.__store.matches, matches]));
    const before = await snapshot();
    await page.evaluate(() => { window.__offline = true; });
    await saveScore(page, semi, 11, 6);
    assert.strictEqual(await snapshot(), before);
  });
  check('trận tranh hạng 3 lưu được và tính điểm phong độ', withThird, async (page) => {
    await makeKnockout(page);
    for (const id of await roundIds(page, 'semifinal')) await saveScore(page, id, 11, 6);
    const [third] = await roundIds(page, 'third_place');
    const elo = () => page.evaluate((id) => {
      const m = window.__store.matches.find((x) => x.id === id);
      const reg = window.__store.registrations.find((r) => r.id === m.team_a_id);
      return window.__store.players.find((p) => p.id === reg.player_1_id).elo_score;
    }, third);
    const before = await elo();
    await saveScore(page, third, 11, 9);
    assert.strictEqual(await page.evaluate((id) => window.__store.matches.find((m) => m.id === id).status, third), 'completed');
    assert.ok(await elo() > before);
  });

  // ---- Đi trọn một giải ----
  const playAll = async (page) => {
    for (let guard = 0; guard < 80; guard++) {
      const id = await page.evaluate(() => (matches.find((m) => m.status !== 'completed' && m.team_a_id && m.team_b_id) || {}).id);
      if (!id) return;
      await saveScore(page, id, 11, guard % 10);
    }
  };
  const fullData = (eventFields) => {
    const { data } = finished(Object.assign({ bracket_revision: 0 }, eventFields));
    return { data: Object.assign({}, data, { groups: [], matches: [] }) };
  };
  const fullRun = (knockoutRoundsExpected) => async (page) => {
    await previewDraw(page);
    await page.evaluate(() => confirmDraw());
    await openFinished(page);
    await playAll(page);
    await page.evaluate(() => generateKnockout('e1'));
    await playAll(page);
    assert.deepStrictEqual(await knockoutRounds(page), knockoutRoundsExpected);
    const same = await page.evaluate(() => window.__store.matches.every((s) => {
      const m = matches.find((x) => x.id === s.id);
      return s.status === 'completed' && s.team_a_id && s.team_b_id && m.winner_id === s.winner_id && m.team_a_id === s.team_a_id && m.team_b_id === s.team_b_id;
    }));
    assert.ok(same, 'mọi trận phải đủ đội, đã xong và khớp màn hình');
  };
  check('đi trọn giải có tranh hạng 3', fullData({ third_place: true }), fullRun(['semifinal', 'semifinal', 'final', 'third_place']));
  check('đi trọn giải cũ không có trường mới', fullData({}), fullRun(['semifinal', 'semifinal', 'final']));

  // ---- Hai máy thao tác cùng lúc ----
  const confirmed = async (page) => { await previewDraw(page); await page.evaluate(() => confirmDraw()); };
  check('máy khác lưu điểm ngay trước lúc xóa: không trận nào bị xóa', drawData, async (page) => {
    await confirmed(page);
    await page.evaluate(async () => {
      window.__beforeCommit = () => Object.assign(window.__store.matches[0], { status: 'completed', score_a: 11, score_b: 3, winner_id: window.__store.matches[0].team_a_id });
      await resetBracket('e1');
    });
    assert.deepStrictEqual(await page.evaluate(() => [window.__store.matches.length, window.__store.groups.length]), [6, 1]);
    assert.match(await toastText(page), /Dữ liệu đã đổi ở máy khác/);
    assert.strictEqual(await page.evaluate(() => matches.filter((m) => m.status === 'completed').length), 1);
  });
  check('máy khác đã chia lại và chốt bản mới: bản mới không bị xóa', drawData, async (page) => {
    await confirmed(page);
    await page.evaluate(async () => { window.__store.events[0].bracket_revision = 2; await resetBracket('e1'); });
    assert.strictEqual(await page.evaluate(() => window.__store.matches.length), 6);
    assert.match(await toastText(page), /Dữ liệu đã đổi ở máy khác/);
  });
  check('đã lưu nhưng mất phản hồi: báo đã chốt, không báo máy khác đổi', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => { window.__loseReply = true; await confirmDraw(); });
    assert.match(await toastText(page), /Đã chốt và tạo 6 trận/);
    assert.deepStrictEqual(await page.evaluate(() => [window.__store.matches.length, matches.length]), [6, 6]);
  });
  // ---- Nhập điểm cho cả giải ----
  const both = finished({ bracket_revision: 1 }).data;
  both.events.push({ id: 'e2', tournament_id: 't1', name: 'Đơn nam', event_type: 'mens_singles', status: 'open' });
  both.matches[0].status = 'scheduled';
  both.matches[0].scheduled_time = '2026-12-27T10:00';
  both.registrations.push({ id: 'x0', event_id: 'e2', player_1_id: 'p0', status: 'confirmed' }, { id: 'x1', event_id: 'e2', player_1_id: 'p1', status: 'confirmed' });
  both.matches.push({ id: 'n1', event_id: 'e2', round_type: 'final', team_a_id: 'x0', team_b_id: 'x1', status: 'scheduled', court_number: 4, scheduled_time: '2026-12-27T08:00' });
  const rowIds = (page) => page.$$eval('#scores-container .mrow', (els) => els.map((e) => e.dataset.id));
  check('Nhập điểm gom mọi nội dung, xếp theo giờ', { data: both }, async (page) => {
    await openFinished(page);
    assert.deepStrictEqual(await rowIds(page), ['n1', 'm0']);
    assert.match(await page.innerText('#scores-container .mrow'), /08:00 · Sân 4[\s\S]*Đơn nam/);
    await page.selectOption('#scores-event', 'e1');
    assert.deepStrictEqual(await rowIds(page), ['m0']);
  });
  check('đi từ trang giải sang Nhập điểm: chọn sẵn đúng giải; đổi giải thì về tất cả nội dung', { data: webData }, async (page) => {
    await page.evaluate(() => goPage('scores'));
    await page.selectOption('#scores-tournament', 't1');
    await page.selectOption('#scores-event', 'e1');
    await page.evaluate(() => { openTournamentPage('t2'); goPage('scores'); });
    assert.deepStrictEqual([await page.inputValue('#scores-tournament'), await page.inputValue('#scores-event')], ['t2', '']);
    await page.click('#scores-container [data-action="open-tournament"]');
    assert.match(await page.innerText('#tour-name'), /Giải mẫu cũ/);
  });
  check('Nhập điểm: nhắc tạo vòng loại cho nội dung đã xong vòng bảng', finished({ name: 'Đôi nam' }), async (page) => {
    await openFinished(page);
    const hint = page.locator('#page-scores .tour-next');
    assert.match(await hint.innerText(), /Đôi nam/);
    await hint.getByRole('button').click();
    await page.waitForFunction(() => window.__store.matches.some((m) => m.round_type === 'final'));
    await page.waitForFunction(() => !document.querySelector('#page-scores .tour-next'));
  });
  check('Nhập điểm: lưu một trận thì đang gõ trận khác vẫn đúng, con trỏ không về đầu trang', {}, async (page) => {
    await openScores(page);
    await stubScoreCommit(page, false);
    await page.fill('#sa-m2', '11');
    await page.fill('#sb-m2', '5');
    await page.click('.mrow[data-id="m2"] [data-action="row-score"]');
    await page.waitForSelector('#sa-m2', { state: 'detached' });
    assert.notStrictEqual(await page.evaluate(() => document.activeElement.tagName), 'BODY');
    await page.focus('#sa-m3');
    await page.keyboard.type('1');
    await page.evaluate(() => renderScores());
    await page.keyboard.type('1');
    assert.strictEqual(await page.inputValue('#sa-m3'), '11');
  });
  check('Nhập điểm không tràn ngang ở 375px, nút đủ 44px', { width: 375, height: 812 }, async (page) => {
    await openScores(page);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepStrictEqual(await page.$$eval('#scores-container button, #scores-container input', (els) => els.filter((e) => e.offsetHeight < 44 || e.offsetWidth < 44).map((e) => e.className)), []);
  });

  const importFile = (rows) => ({
    name: 'danh-sach.csv', mimeType: 'text/csv',
    buffer: Buffer.from(['Họ và tên,Giới tính,Trình'].concat(rows).join('\n'), 'utf8'),
  });
  const chooseImport = async (page, rows) => {
    await page.evaluate(() => goPage('import'));
    await page.setInputFiles('#imp-file', importFile(rows));
    await page.waitForSelector('#imp-preview-table tr');
  };
  check('nhập danh sách: để trống giới tính vẫn hợp lệ và ghi được', {}, async (page) => {
    await chooseImport(page, ['Người Mới Một,,3.5', 'Người Mới Hai,Nữ,3.0']);
    assert.strictEqual(await page.textContent('#imp-sum-ok'), '2');
    assert.strictEqual(await page.isDisabled('#btn-import-write'), false);
    await page.evaluate(() => writeImportData());
    const saved = await page.evaluate(() => window.__store.players.filter((p) => /^Người Mới/.test(p.full_name)).map((p) => p.gender));
    assert.deepStrictEqual(saved, ['', 'female']);
  });
  check('nhập danh sách: giới tính ghi sai vẫn báo lỗi', {}, async (page) => {
    await chooseImport(page, ['Người Mới Một,Khác,3.5']);
    assert.strictEqual(await page.textContent('#imp-sum-err'), '1');
    assert.match(await page.textContent('#imp-preview-table'), /Nam, Nữ hoặc để trống/);
  });
  const noGender = (type) => {
    const base = sampleData();
    return { data: {
      players: [0, 1].map((i) => ({ id: 'p' + i, full_name: 'VĐV ' + i, gender: '', amz_rating: 3 })),
      events: [Object.assign({}, base.events[0], { event_type: type })],
      registrations: [0, 1].map((i) => ({ id: 'r' + i, event_id: 'e1', player_1_id: 'p' + i, player_2_id: null, status: 'confirmed', payment_status: 'paid' })),
      groups: [], matches: [],
    } };
  };
  const pairs = (page) => page.evaluate(() => planPairs(getEligiblePlayersForPairing('e1'), { seed: 's', eventType: events[0].event_type }).pairs.map((p) => p.gender_adjustment));
  check('ghép cặp đôi nam: thiếu giới tính thì hiểu theo nội dung', noGender('mens_doubles'), async (page) => {
    assert.deepStrictEqual(await pairs(page), [0.3]);
    await page.evaluate(() => updateAutoPairStatus('e1'));
    assert.match(await page.textContent('#autopair-status'), /Thiếu giới tính: 0/);
  });
  check('ghép cặp đôi nam nữ: thiếu giới tính thì chưa ghép', noGender('mixed'), async (page) => {
    assert.deepStrictEqual(await pairs(page), []);
  });
  check('sửa VĐV chưa có giới tính: không tự đổi thành Nam', noGender('mixed'), async (page) => {
    await page.evaluate(() => openPlayerModal('p0'));
    assert.strictEqual(await page.inputValue('#p-gender'), '');
  });

  const PAIRS = ['Thương PVD - Ly PVD', 'Chi hay cúm - Ngọc báo đen', 'Lê Trang - Thanh Thẩm Mỹ', 'Ny Cùi bắp- Phương Cuì Miaa', 'Nguyên Phan - Thảo Phạm', 'Diệu Thúy - Ngọc Trà',
    'Kim Thoa - Hân newbie', 'Đỗ Loan - Nguyễn Thủy', 'Ục Oanh-Mi Nhỏ', 'Trần Thu - Minh Huong', 'Lê Trang - Lê soi', 'Nga Lê - Mỹ Khẩn', 'Trang - Moon'];
  const pairData = (extra, type) => ({ data: Object.assign({
    players: [], registrations: [], groups: [], matches: [], webRegistrations: [],
    events: [Object.assign({}, sampleData().events[0], { id: 'e1', event_type: type || 'womens_doubles' })],
  }, extra) });
  const teamNames = (page) => page.evaluate(() => {
    const name = (id) => (window.__store.players.find((p) => p.id === id) || {}).full_name;
    return window.__store.registrations.filter((r) => r.status === 'confirmed').map((r) => name(r.player_1_id) + ' / ' + name(r.player_2_id));
  });
  const EXPECTED = PAIRS.map((p) => p.split(/\s*-\s*/).join(' / ')).map((t) => (t === 'Lê Trang / Lê soi' ? 'Lê Trang (2) / Lê soi' : t));
  const chooseEvent = async (page) => {
    await page.selectOption('#imp-tournament', await page.evaluate(() => events[0].tournament_id));
    await page.selectOption('#imp-event', 'e1');
  };
  check('nhập danh sách cặp ghép sẵn: mỗi dòng thành một đội hai người', pairData(), async (page) => {
    await chooseImport(page, PAIRS.map((p) => p + ',Nữ,3.0'));
    assert.strictEqual(await page.inputValue('#imp-mode'), 'B');
    assert.match(await page.textContent('#imp-preview-table'), /Chưa chọn nội dung/);
    await chooseEvent(page);
    assert.strictEqual(await page.textContent('#imp-sum-err'), '0');
    assert.match(await page.textContent('#imp-banner'), /13 cặp/);
    assert.match(await page.textContent('#imp-preview-table'), /Lê Trang \(2\)/);
    await page.evaluate(() => writeImportData());
    assert.deepStrictEqual((await teamNames(page)).sort(), EXPECTED.slice().sort());
    assert.deepStrictEqual(await page.evaluate(() => [window.__store.players.length, window.__store.players.every((p) => p.gender === 'female' && p.amz_rating === 3)]), [26, true]);
    await chooseImport(page, PAIRS.map((p) => p + ',Nữ,3.0'));
    assert.strictEqual(await page.isDisabled('#btn-import-write'), true);
  });
  check('nhập danh sách: cột thanh toán được đọc, hiện tiếng Việt và ghi đúng', pairData(), async (page) => {
    await page.evaluate(() => goPage('import'));
    const csv = 'Họ tên,Trình,Trạng thái,Thanh toán\nAn A - Bi B,3,Đã xác nhận,Đã thanh toán\nCa C- Du D,3,Đã xác nhận,Chưa thanh toán\nEn E - Ga G,3,Đã xác nhận,hỏi lại';
    await page.setInputFiles('#imp-file', { name: 'mau.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.waitForFunction(() => document.querySelectorAll('#imp-preview-table tr').length === 3);
    await chooseEvent(page);
    const rows = await page.$$eval('#imp-preview-table tr', (all) => all.map((r) => r.innerText));
    assert.match(rows[0], /Đã xác nhận\s+Đã thanh toán\s+Hợp lệ/);
    assert.match(rows[1], /Chưa thanh toán\s+Hợp lệ/);
    assert.match(rows[2], /Chưa thanh toán\s+Lưu ý[^]*hỏi lại/);
    assert.match(await page.textContent('#imp-banner'), /2 dòng chưa thanh toán/);
    await page.evaluate(() => writeImportData());
    assert.deepStrictEqual(await page.evaluate(() => window.__store.registrations.map((r) => r.status + ' ' + r.payment_status)), ['confirmed paid', 'confirmed pending', 'confirmed pending']);
  });
  check('nhập cặp vào nội dung đơn hoặc chế độ A: báo lỗi dễ hiểu', pairData({}, 'womens_singles'), async (page) => {
    await chooseImport(page, ['An - Bình,,3']);
    await chooseEvent(page);
    assert.match(await page.textContent('#imp-preview-table'), /không phải nội dung đôi/);
    await page.selectOption('#imp-mode', 'A');
    assert.match(await page.textContent('#imp-preview-table'), /chế độ B/);
  });
  check('nhập cặp nam nữ với giới tính và trình ghi riêng', pairData({}, 'mixed'), async (page) => {
    await chooseImport(page, ['An - Bình,Nam / Nữ,3.5 / 3.0']);
    await chooseEvent(page);
    await page.evaluate(() => writeImportData());
    assert.deepStrictEqual(await page.evaluate(() => window.__store.players.map((p) => [p.full_name, p.gender, p.amz_rating])), [['An', 'male', 3.5], ['Bình', 'female', 3]]);
  });
  const joined = () => pairData({
    players: PAIRS.map((n, i) => ({ id: 'p' + i, full_name: n, gender: 'female', amz_rating: 3, elo_score: 1000 })),
    registrations: PAIRS.map((n, i) => ({ id: 'r' + (10 + i), event_id: 'e1', player_1_id: 'p' + i, player_2_id: null, status: 'confirmed', payment_status: 'paid', seed_number: i === 0 ? 1 : null })),
  });
  const openTeams = (page) => page.evaluate(() => openTournamentPage(events[0].tournament_id, 'e1', 'teams'));
  check('cặp đã lỡ nhập thành một VĐV: không đem ghép, tách được thành đội', joined(), async (page) => {
    await openTeams(page);
    assert.strictEqual(await page.isVisible('#autopair-block'), false);
    assert.deepStrictEqual(await page.evaluate(() => getEligiblePlayersForPairing('e1').length), 0);
    await page.click('[data-action="split-pairs"]');
    await page.waitForFunction(() => window.__store.registrations.every((r) => r.player_2_id));
    assert.deepStrictEqual(await teamNames(page), EXPECTED);
    assert.deepStrictEqual(await page.evaluate(() => [window.__store.players.length, window.__store.registrations[0].seed_number]), [26, 1]);
    await page.waitForFunction(() => !document.querySelector('[data-action="split-pairs"]'));
    assert.match(await page.textContent('#tour-teams'), /Thương PVD - Ly PVD|Thương PVD.*Ly PVD/);
  });
  check('tách cặp khi máy khác đã sửa đăng ký: không ghi đè', joined(), async (page) => {
    await openTeams(page);
    await page.evaluate(() => { window.__store.registrations[0].player_2_id = 'khac'; });
    await page.click('[data-action="split-pairs"]');
    await page.waitForFunction(() => !document.querySelector('[data-action="split-pairs"]:disabled'));
    assert.strictEqual(await page.evaluate(() => window.__store.players.length), 13);
  });

  check('tệp bốc thăm không tải được: hiện thông báo', { drawCoreStatus: 401 }, async (page) => {
    assert.ok(page.dialogs.some((m) => /Không tải được phần bốc thăm/.test(m)));
  });

  const PARALLEL = 6;
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (tests.length) await run(tests.shift()); }));
  await closeBrowser();
  console.log(`\n${passCount} passed, ${failCount} failed`);
  process.exit(failCount ? 1 : 0);
})();
