#!/usr/bin/env node
// Browser tests for admin.html against an in-memory Firebase stand-in (no live services).
// Usage: node scripts/admin-ui.test.js

/* global window, document, innerWidth, getComputedStyle, goPage, matches, openReg2Modal, saveReg2, submitScore, renderScores, _scoreDrafts, rejectWebReg, getConfirmedTeamsForDraw, registrations, generateBracketPreview, confirmBracket, resetBracket, generateKnockout, events, groups */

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

  // ---- Dữ liệu đổi ở máy khác ----
  const toastText = (page) => page.textContent('#toast');
  check('chốt bảng ghi mã, cách xếp và số lần bốc', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(() => confirmBracket());
    const ev = await page.evaluate(() => window.__store.events[0]);
    assert.strictEqual(ev.bracket_revision, 1);
    assert.strictEqual(ev.draw_method, 'seeded');
    assert.strictEqual(ev.draw_adjusted, false);
    assert.match(ev.draw_seed, /^\w{4}-\w{4}$/);
    assert.strictEqual(await page.evaluate(() => window.__store.matches.length), 6);
    assert.match(await toastText(page), /Đã chốt 1 bảng, 6 trận/);
  });
  check('máy khác đã chốt: không ghi gì và báo', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => { window.__store.events[0].bracket_revision = 1; await confirmBracket(); });
    assert.strictEqual(await groupWrites(page), 0);
    assert.match(await toastText(page), /Dữ liệu đã đổi ở máy khác/);
    assert.strictEqual(await page.isVisible('#bracket-preview'), false);
    assert.strictEqual(await page.evaluate(() => events[0].bracket_revision), 1);
  });
  check('máy khác thêm một đội: không ghi gì và báo', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => {
      window.__store.registrations.push({ id: 'r9', event_id: 'e1', player_1_id: 'p0', player_2_id: 'p3', status: 'confirmed' });
      await confirmBracket();
    });
    assert.strictEqual(await groupWrites(page), 0);
    assert.match(await toastText(page), /Dữ liệu đã đổi ở máy khác/);
    assert.strictEqual(await page.textContent('#bracket-team-count'), '5');
  });
  check('mất mạng lúc chốt: không ghi gì, bản bốc còn đó để thử lại', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => { window.__offline = true; await confirmBracket(); });
    assert.strictEqual(await groupWrites(page), 0);
    assert.match(await toastText(page), /chưa có gì được lưu/);
    assert.strictEqual(await page.isVisible('#bracket-preview'), true);
    await page.evaluate(async () => { window.__offline = false; await confirmBracket(); });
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
  const openFinished = (page) => page.evaluate(() => goPage('scores')).then(() => page.waitForFunction(() => document.getElementById('scores-event').value === 'e1'));
  const makeKnockout = async (page) => { await openFinished(page); await page.evaluate(() => generateKnockout()); };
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
      await generateKnockout();
    });
    assert.deepStrictEqual(await knockoutRounds(page), ['final']);
    assert.match(await toastText(page), /Dữ liệu đã đổi ở máy khác/);
    assert.match(await page.textContent('#scores-container'), /Chung kết/);
  });
  check('vòng tròn: không có nút và không tạo được vòng loại', finished({ format: 'round_robin' }), async (page) => {
    await openFinished(page);
    assert.strictEqual(await page.isVisible('#knockout-btn-wrap'), false);
    await page.evaluate(() => generateKnockout());
    assert.deepStrictEqual(await knockoutRounds(page), []);
  });
  check('máy khác đã nhập điểm: chia lại từ đầu bị từ chối, trận còn nguyên', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => {
      await confirmBracket();
      Object.assign(window.__store.matches[0], { status: 'completed', score_a: 11, score_b: 3, winner_id: window.__store.matches[0].team_a_id });
      await resetBracket();
    });
    assert.strictEqual(await page.evaluate(() => window.__store.matches.length), 6);
    assert.ok(page.dialogs.some((m) => /Không thể reset bảng đấu/.test(m)));
    assert.strictEqual(await page.evaluate(() => matches.filter((m) => m.status === 'completed').length), 1);
  });
  check('chia lại từ đầu xóa hết trận và bảng khi chưa có kết quả', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => { await confirmBracket(); await resetBracket(); });
    assert.deepStrictEqual(await page.evaluate(() => [window.__store.matches.length, window.__store.groups.length, matches.length, groups.length]), [0, 0, 0, 0]);
    await page.click('#btn-gen-bracket');
    await page.evaluate(() => confirmBracket());
    assert.strictEqual(await page.evaluate(() => window.__store.events[0].bracket_revision), 2);
  });
  check('mất mạng lúc chia lại: không xóa gì', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => { await confirmBracket(); window.__offline = true; await resetBracket(); });
    assert.deepStrictEqual(await page.evaluate(() => [window.__store.matches.length, matches.length]), [6, 6]);
  });
  check('lịch hiện tên vòng bằng tiếng Việt', finished({ advance_per_group: 1, third_place: true }), async (page) => {
    await makeKnockout(page);
    await page.evaluate(() => goPage('schedule'));
    await page.waitForSelector('.schedule-match');
    const text = await page.textContent('#schedule-container');
    assert.match(text, /Bán kết/);
    assert.match(text, /Tranh hạng 3/);
    assert.doesNotMatch(text, /semifinal|third_place|Knockout/);
  });
  const ticks = async (page) => {
    await page.evaluate(() => goPage('standings'));
    await page.waitForSelector('#standings-container table');
    return page.locator('#standings-container tr.standings-winner').count();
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
    await submitScore(mid);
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
    await page.evaluate(() => goPage('bracket'));
    await page.waitForSelector('#btn-gen-bracket:enabled');
    await page.click('#btn-gen-bracket');
    await page.evaluate(() => confirmBracket());
    await openFinished(page);
    await playAll(page);
    await page.evaluate(() => generateKnockout());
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
  const confirmed = async (page) => { await previewDraw(page); await page.evaluate(() => confirmBracket()); };
  check('máy khác lưu điểm ngay trước lúc xóa: không trận nào bị xóa', drawData, async (page) => {
    await confirmed(page);
    await page.evaluate(async () => {
      window.__beforeCommit = () => Object.assign(window.__store.matches[0], { status: 'completed', score_a: 11, score_b: 3, winner_id: window.__store.matches[0].team_a_id });
      await resetBracket();
    });
    assert.deepStrictEqual(await page.evaluate(() => [window.__store.matches.length, window.__store.groups.length]), [6, 1]);
    assert.match(await toastText(page), /Dữ liệu đã đổi ở máy khác/);
    assert.strictEqual(await page.evaluate(() => matches.filter((m) => m.status === 'completed').length), 1);
  });
  check('máy khác đã chia lại và chốt bản mới: bản mới không bị xóa', drawData, async (page) => {
    await confirmed(page);
    await page.evaluate(async () => { window.__store.events[0].bracket_revision = 2; await resetBracket(); });
    assert.strictEqual(await page.evaluate(() => window.__store.matches.length), 6);
    assert.match(await toastText(page), /Dữ liệu đã đổi ở máy khác/);
  });
  check('đã lưu nhưng mất phản hồi: báo đã chốt, không báo máy khác đổi', drawData, async (page) => {
    await previewDraw(page);
    await page.evaluate(async () => { window.__loseReply = true; await confirmBracket(); });
    assert.match(await toastText(page), /Đã chốt 1 bảng/);
    assert.deepStrictEqual(await page.evaluate(() => [window.__store.matches.length, matches.length]), [6, 6]);
  });
  check('ô chưa có đội trong lịch ghi bằng tiếng Việt', finished({ advance_per_group: 1, third_place: true }), async (page) => {
    await makeKnockout(page);
    await page.evaluate(() => goPage('schedule'));
    await page.waitForSelector('.schedule-match');
    const text = await page.textContent('#schedule-container');
    assert.doesNotMatch(text, /TBD/);
    assert.match(text, /Chờ đội thắng/);
    assert.match(text, /Chờ đội thua bán kết/);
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
