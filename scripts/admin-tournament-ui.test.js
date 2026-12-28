#!/usr/bin/env node
// Browser tests for the tournament page of admin.html against an in-memory Firebase stand-in.
// Usage: node scripts/admin-tournament-ui.test.js

/* global window, tournaments, document, innerWidth, goPage, matches, registrations, events, openTournamentPage, openTournamentWizard, openEventModal, saveEvent, MatchesUI, TourUI, goStep, closeModal, openReg2Modal, renderRegistrations2, sessionStorage, loadAll */

const assert = require('assert');
const { openAdmin, closeBrowser, sampleData } = require('./helpers/admin-page');

let passCount = 0;
let failCount = 0;
const only = process.argv[2];
const tests = [];
const check = (label, options, fn) => { if (!only || label.includes(only)) tests.push({ label, options, fn }); };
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
    console.log(`FAIL: ${label} — ${err.message.split('\n').slice(0, 12).join('\n')}`);
  } finally {
    if (session) await session.close();
  }
}

const phone = { width: 375, height: 812 };
const LONG = 'Nguyễn Hoàng Phương Thảo Nguyên Trần Lê Đặng Bảo Châu';
const EVIL = '<img src=x onerror="window.__hacked=1">';
const openTour = async (page, tab, evId = 'e1') => {
  await page.evaluate(([e, t]) => openTournamentPage(events.find((x) => x.id === e).tournament_id, e, t), [evId, tab]);
  await page.waitForSelector('#page-tournament.active');
};
const body = (page) => page.innerText('#page-tournament');
const toastText = (page) => page.textContent('#toast');
const writes = (page, col) => page.evaluate((c) => window.__writes.filter((w) => !c || w.col === c), col);
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const act = (action, extra = '') => `[data-action="${action}"]${extra}`;
const settle = (page) => page.waitForFunction(() => !document.querySelector('#loadingOverlay.show'));

// n đội đã xác nhận, chưa chốt bảng.
const teamsData = (n, eventFields, regFields) => {
  const base = sampleData();
  return { data: {
    players: Array.from({ length: n * 2 }, (_, i) => ({ id: 'p' + i, full_name: 'Người ' + i, club: 'CLB ' + i, gender: i % 2 ? 'female' : 'male', amz_rating: 3, elo_score: 2000 - i, created_at: '2026-12-01T01:00:00Z' })),
    events: [Object.assign({}, base.events[0], eventFields)],
    registrations: Array.from({ length: n }, (_, i) => Object.assign({ id: 'r' + i, event_id: 'e1', player_1_id: 'p' + i * 2, player_2_id: 'p' + (i * 2 + 1), status: 'confirmed', payment_status: 'paid', checkin_status: 'pending', seed_number: null }, regFields && regFields(i))),
    groups: [], matches: [], web_registrations: [],
  } };
};
const draw = async (page) => { await openTour(page, 'bracket'); await page.click(act('draw')); await page.waitForSelector('.slot'); };
const confirmDraw = async (page) => { await page.click(act('confirm-draw')); await settle(page); };
const slotTexts = (page) => page.$$eval('.slot', (els) => els.map((e) => e.querySelector('.slot-name').textContent.trim()));

(async () => {
  // ---- Trình bày ----
  check('hộp nhập điểm ở 375px: mọi nút đủ 44px', Object.assign({}, phone, teamsData(4, { format: 'knockout' })), async (page) => {
    await draw(page);
    await confirmDraw(page);
    await page.click('button.mcard');
    const small = await page.$$eval('#modal-score button', (els) => els.filter((e) => e.offsetWidth < 44 || e.offsetHeight < 44).map((e) => e.className));
    assert.deepStrictEqual(small, []);
  });
  check('đường nối sơ đồ chỉ có hai cạnh', teamsData(4, { format: 'knockout' }), async (page) => {
    await draw(page);
    await confirmDraw(page);
    const border = (i) => page.$$eval('.bk-col:first-child .bk-cell', (els, n) => window.getComputedStyle(els[n], '::after').borderWidth, i);
    assert.deepStrictEqual([await border(0), await border(1)], ['2px 2px 0px 0px', '0px 2px 2px 0px']);
  });
  check('ở 375px cột thắng thua nằm trên một dòng', phone, async (page) => {
    await openTour(page, 'bracket');
    assert.ok(await page.$eval('.group-table tbody td:nth-child(3)', (td) => window.getComputedStyle(td).whiteSpace === 'nowrap'));
  });

  // ---- Thẻ giải và khung trang ----
  check('thẻ giải hiện đủ thông tin và mở trang giải', {}, async (page) => {
    await page.evaluate(() => goPage('tournaments'));
    const card = page.locator('.tour-card');
    const text = await card.innerText();
    for (const part of ['Giải mẫu tháng 12', '27/12/2026', '8 sân', '1 nội dung', '4 đội', '2/6 trận đã xong', 'Mở đăng ký']) assert.ok(text.includes(part), part + ' | ' + text);
    await card.click();
    await page.waitForSelector('#page-tournament.active');
    assert.match(await page.textContent('#page-tournament h1'), /Giải mẫu tháng 12/);
    assert.ok(await page.locator('.sidebar [data-page="tournaments"].active').count());
  });
  check('chưa có giải: có nút tạo giải đầu tiên', { data: { tournaments: [], events: [], registrations: [{ id: 'r', event_id: 'x', player_1_id: 'p0' }], groups: [], matches: [] } }, async (page) => {
    await page.evaluate(() => goPage('tournaments'));
    await page.click('#tournaments-list ' + act('new-tournament'));
    assert.ok(await page.isVisible('#modal-wizard'));
  });
  check('dòng tóm tắt và thanh tiến độ dưới tên nội dung', {}, async (page) => {
    await openTour(page, 'teams');
    assert.match(await body(page), /4 đội · Vòng bảng \(1 bảng\) → Loại trực tiếp/);
    const bar = page.locator('#page-tournament [role="progressbar"]');
    assert.strictEqual(await bar.getAttribute('aria-valuenow'), '2');
    assert.strictEqual(await bar.getAttribute('aria-valuemax'), '6');
    assert.match(await body(page), /2\/6 trận đã xong/);
  });
  const two = sampleData();
  two.events.push({ id: 'e2', tournament_id: 't1', name: 'Đơn nam', event_type: 'mens_singles', status: 'open' });
  check('đổi nội dung và tab rồi tải lại trang: vẫn ở đúng chỗ', { data: { events: two.events } }, async (page) => {
    await openTour(page, 'teams');
    await page.click(act('event', '[data-id="e2"]'));
    await page.click('#tab-bracket');
    await page.reload();
    await page.waitForSelector('#page-tournament.active');
    assert.strictEqual(await page.getAttribute(act('event', '[data-id="e2"]'), 'aria-pressed'), 'true');
    assert.strictEqual(await page.getAttribute('#tab-bracket', 'aria-selected'), 'true');
  });
  check('tự mở tab của việc cần làm tiếp', { data: { events: two.events } }, async (page) => {
    await openTour(page, null, 'e2');
    assert.strictEqual(await page.getAttribute('#tab-teams', 'aria-selected'), 'true');
    await openTour(page, null, 'e1');
    assert.strictEqual(await page.getAttribute('#tab-matches', 'aria-selected'), 'true');
  });
  check('giải đang nhớ đã bị xóa: về danh sách giải, không lỗi', {}, async (page) => {
    await page.evaluate(() => sessionStorage.setItem('amz_admin_tour', JSON.stringify({ tournamentId: 'mất', eventId: 'x', tab: 'teams', open: true })));
    await page.reload();
    await page.waitForSelector('#page-tournaments.active');
  });
  check('tab dùng được bằng phím mũi tên', {}, async (page) => {
    await openTour(page, 'teams');
    await page.focus('#tab-teams');
    await page.keyboard.press('ArrowRight');
    assert.strictEqual(await page.getAttribute('#tab-bracket', 'aria-selected'), 'true');
    assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'tab-bracket');
    assert.strictEqual(await page.getAttribute('#tour-panel', 'aria-labelledby'), 'tab-bracket');
  });
  check('giải chưa có nội dung: hiện nút thêm nội dung', { data: { events: [], registrations: [{ id: 'r', event_id: 'x', player_1_id: 'p0' }], groups: [], matches: [] } }, async (page) => {
    await page.evaluate(() => openTournamentPage('t1'));
    await page.click('#tour-body ' + act('new-event'));
    assert.strictEqual(await page.inputValue('#ev-tournament'), 't1');
  });
  const long = sampleData();
  long.tournaments[0].name = 'Giải ' + LONG;
  long.players.forEach((p) => { p.full_name = LONG; p.club = LONG; });
  check('không tràn ngang ở 375px với tên rất dài', { ...phone, data: { tournaments: long.tournaments, players: long.players } }, async (page) => {
    await page.evaluate(() => goPage('tournaments'));
    assert.ok(await noOverflow(page), 'danh sách');
    for (const tab of ['teams', 'bracket', 'matches', 'standings']) { await openTour(page, tab); assert.ok(await noOverflow(page), tab); }
  });
  check('vùng chạm từ 44px ở điện thoại', phone, async (page) => {
    for (const tab of ['teams', 'bracket', 'matches', 'standings']) {
      await openTour(page, tab);
      const small = await page.$$eval('#page-tournament button, #page-tournament summary, #page-tournament input, #page-tournament select', (els) => els
        .filter((e) => e.offsetParent && e.getBoundingClientRect().height < 44 && !e.closest('label')).map((e) => e.outerHTML.slice(0, 90)));
      assert.deepStrictEqual(small, [], tab);
    }
  });

  // ---- Tạo giải ----
  const next = (page) => page.click(act('wiz-next'));
  const fillStep1 = async (page) => {
    await page.evaluate(() => openTournamentWizard());
    await page.fill('#wiz-name', 'Giải Mùa Xuân');
    await page.fill('#wiz-start_date', '2027-01-15');
    await next(page);
  };
  const toStep3 = async (page) => {
    await fillStep1(page);
    await page.click(act('wiz-add', '[data-type="mens_doubles"]'));
    await page.click(act('wiz-add', '[data-type="mixed"]'));
    await page.fill('#wiz-events-0-entry_fee', '200000');
    await next(page);
  };
  check('tạo giải với hai nội dung: lưu cùng lúc rồi mở trang giải', {}, async (page) => {
    await toStep3(page);
    await page.check('input[name="wiz-format-1"][value="knockout"]');
    await page.click(act('wiz-save'));
    await page.waitForSelector('#page-tournament.active');
    const w = await writes(page);
    assert.deepStrictEqual(w.map((x) => x.col), ['tournaments', 'events', 'events']);
    assert.deepStrictEqual([w[0].data.name, w[0].data.start_date, w[0].data.court_count, w[0].data.status], ['Giải Mùa Xuân', '2027-01-15', 8, 'open']);
    assert.deepStrictEqual(w.slice(1).map((x) => [x.data.tournament_id === w[0].id, x.data.name, x.data.format, x.data.third_place, x.data.entry_fee]),
      [[true, 'Đôi nam', 'groups_knockout', true, 200000], [true, 'Đôi nam nữ', 'knockout', true, 0]]);
    assert.match(await page.textContent('#page-tournament h1'), /Giải Mùa Xuân/);
    assert.strictEqual(await page.isVisible('#modal-wizard'), false);
  });
  check('mất mạng lúc tạo: không lưu gì, chữ còn nguyên, bấm lại chỉ có một giải', {}, async (page) => {
    await toStep3(page);
    await page.evaluate(() => { window.__offline = true; });
    await page.click(act('wiz-save'));
    await settle(page);
    assert.strictEqual((await writes(page)).length, 0);
    assert.match(await page.textContent('#wiz-error'), /chưa có gì được lưu/i);
    await page.click(act('wiz-back'));
    assert.strictEqual(await page.inputValue('#wiz-events-0-entry_fee'), '200000');
    await page.evaluate(() => { window.__offline = false; });
    await next(page);
    await page.click(act('wiz-save'));
    await page.waitForSelector('#page-tournament.active');
    assert.strictEqual(await page.evaluate(() => window.__store.tournaments.length), 2);
  });
  check('đã lưu nhưng mất phản hồi: không sinh giải thứ hai', {}, async (page) => {
    await toStep3(page);
    await page.evaluate(() => { window.__loseReply = true; });
    await page.click(act('wiz-save'));
    await page.waitForSelector('#page-tournament.active');
    assert.deepStrictEqual(await page.evaluate(() => [window.__store.tournaments.length, window.__store.events.length, events.length]), [2, 3, 3]);
  });
  check('bấm Tạo giải hai lần liền: chỉ một giải', {}, async (page) => {
    await toStep3(page);
    await page.evaluate(() => { const b = document.querySelector('[data-action="wiz-save"]'); b.click(); b.click(); });
    await page.waitForSelector('#page-tournament.active');
    assert.deepStrictEqual(await page.evaluate(() => [window.__store.tournaments.length, events.length]), [2, 3]);
  });
  check('thiếu tên giải: đứng ở bước 1, con trỏ vào ô tên, có dòng báo', {}, async (page) => {
    await page.evaluate(() => openTournamentWizard());
    await next(page);
    assert.strictEqual(await page.getAttribute('#wiz-name', 'aria-invalid'), 'true');
    assert.strictEqual(await page.getAttribute('#wiz-name', 'aria-describedby'), 'wiz-error');
    assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'wiz-name');
    assert.match(await page.textContent('#wiz-error'), /tên giải/);
  });
  check('chưa chọn nội dung thì chưa sang bước 3', {}, async (page) => {
    await fillStep1(page);
    await next(page);
    assert.match(await page.textContent('#wiz-error'), /nội dung/);
    assert.ok(await page.isVisible(act('wiz-add', '[data-type="mixed"]')));
  });
  check('quay lại bước trước không mất dữ liệu', {}, async (page) => {
    await fillStep1(page);
    await page.click(act('wiz-add', '[data-type="mixed"]'));
    await page.fill('#wiz-events-0-name', 'Đôi nam nữ 3.5');
    await page.click(act('wiz-back'));
    assert.strictEqual(await page.inputValue('#wiz-name'), 'Giải Mùa Xuân');
    await next(page);
    assert.strictEqual(await page.inputValue('#wiz-events-0-name'), 'Đôi nam nữ 3.5');
  });
  check('cùng một loại thêm hai lần với hai tên, bỏ được từng dòng', {}, async (page) => {
    await fillStep1(page);
    for (let i = 0; i < 3; i++) await page.click(act('wiz-add', '[data-type="mens_doubles"]'));
    const names = () => page.$$eval('[id^="wiz-events-"][id$="-name"]', (els) => els.map((e) => e.value));
    assert.deepStrictEqual(await names(), ['Đôi nam', 'Đôi nam 2', 'Đôi nam 3']);
    await page.click(act('wiz-remove', '[data-index="1"]'));
    assert.deepStrictEqual(await names(), ['Đôi nam', 'Đôi nam 3']);
  });
  check('đóng hộp thoại khi đã gõ thì hỏi trước', {}, async (page) => {
    await page.evaluate(() => openTournamentWizard());
    await page.keyboard.press('Escape');
    assert.deepStrictEqual(page.dialogs, []);
    assert.strictEqual(await page.isVisible('#modal-wizard'), false);
    await page.evaluate(() => openTournamentWizard());
    await page.fill('#wiz-name', 'A');
    await page.evaluate(() => { window.confirm = () => false; closeModal('modal-wizard'); });
    assert.ok(await page.isVisible('#modal-wizard'));
    assert.strictEqual(await page.inputValue('#wiz-name'), 'A');
  });
  check('trạng thái Mở đăng ký: bước 3 nhắc nội dung hiện trên trang chủ', {}, async (page) => {
    await toStep3(page);
    assert.match(await page.innerText('#modal-wizard'), /hiện ngay trên trang chủ/);
    await page.click(act('wiz-back'));
    await page.click(act('wiz-back'));
    await page.click('#modal-wizard summary');
    await page.selectOption('#wiz-status', 'draft');
    await next(page);
    await next(page);
    assert.doesNotMatch(await page.innerText('#modal-wizard'), /hiện ngay trên trang chủ/);
  });
  check('vòng tròn không có ô tranh hạng 3', {}, async (page) => {
    await toStep3(page);
    assert.strictEqual(await page.locator('#modal-wizard [id$="-third_place"]').count(), 2);
    await page.check('input[name="wiz-format-0"][value="round_robin"]');
    assert.strictEqual(await page.locator('#modal-wizard [id$="-third_place"]').count(), 1);
  });
  check('tạo giải không tràn ngang ở 375px', phone, async (page) => {
    await fillStep1(page);
    await page.click(act('wiz-add', '[data-type="mixed"]'));
    assert.ok(await noOverflow(page));
    await next(page);
    assert.ok(await page.evaluate(() => { const m = document.querySelector('#modal-wizard .modal'); return m.scrollWidth <= m.clientWidth && m.getBoundingClientRect().right <= innerWidth; }));
  });

  // ---- Sửa nội dung ----
  const editFormat = (page, format) => page.evaluate(async (f) => {
    openEventModal('e1');
    document.getElementById('ev-format').value = f;
    await saveEvent();
  }, format);
  check('sửa nội dung chưa chốt đổi được thể thức', teamsData(4), async (page) => {
    await editFormat(page, 'knockout');
    assert.deepStrictEqual(await page.evaluate(() => [window.__store.events[0].format, events[0].format]), ['knockout', 'knockout']);
  });
  check('nội dung đã chốt: thể thức bị khóa và nêu lý do, vẫn sửa được tên', {}, async (page) => {
    await page.evaluate(() => openEventModal('e1'));
    assert.ok(await page.isDisabled('#ev-format'));
    assert.match(await page.innerText('#modal-event'), /Chia lại từ đầu/);
    await page.fill('#ev-name', 'Tên mới');
    await page.evaluate(() => saveEvent());
    const [w] = await writes(page, 'events');
    assert.strictEqual(w.data.name, 'Tên mới');
    assert.strictEqual('format' in w.data, false);
  });
  check('máy khác vừa chốt bảng: đổi thể thức bị từ chối, không ghi gì', teamsData(4), async (page) => {
    await page.evaluate(() => { window.__store.groups.push({ id: 'gx', event_id: 'e1', name: 'Bảng A', group_order: 1, team_ids: [] }); window.__store.events[0].bracket_revision = 1; });
    await editFormat(page, 'knockout');
    assert.strictEqual((await writes(page, 'events')).length, 0);
    assert.match(await toastText(page), /Dữ liệu đã đổi ở máy khác/);
  });
  check('lưu nội dung bị lỗi: hộp thoại còn mở, chữ còn nguyên', teamsData(4), async (page) => {
    await page.evaluate(() => { openEventModal('e1'); window.__offline = true; });
    await page.fill('#ev-name', 'Tên đang gõ');
    await page.evaluate(() => saveEvent());
    assert.ok(await page.isVisible('#modal-event'));
    assert.strictEqual(await page.inputValue('#ev-name'), 'Tên đang gõ');
  });

  // ---- Tab Đội ----
  const web = sampleData();
  web.web_registrations[2].event_id = 'e2';
  check('chỉ hiện đơn website của nội dung đang mở; duyệt xong thì vào danh sách đội', { data: { events: two.events, web_registrations: web.web_registrations } }, async (page) => {
    await openTour(page, 'teams');
    assert.strictEqual(await page.locator('.web-card').count(), 2);
    await page.click(act('web-approve', '[data-id="w0"]'));
    await page.waitForFunction(() => document.querySelectorAll('.web-card').length === 1);
    assert.match(await page.innerText('#tour-teams'), /Đơn mẫu 1/);
    await page.click(act('web-reject', '[data-id="w1"]'));
    await page.waitForFunction(() => document.querySelectorAll('.web-card').length === 0);
  });
  const free = sampleData();
  free.players.push({ id: 'p8', full_name: 'Đặng Thị Mỹ', gender: 'female', elo_score: 1000, phone: '0912345678' }, { id: 'p9', full_name: 'Lý Hải', gender: 'male', elo_score: 1000 });
  const openAdd = async (page) => { await openTour(page, 'teams'); await page.click(act('team-add')); };
  const freeData = { data: { players: free.players } };
  check('gõ tên không dấu vẫn tìm ra VĐV; chọn bằng phím Enter rồi thêm đội', freeData, async (page) => {
    await openAdd(page);
    await page.fill('#team-q-0', 'dang thi');
    await page.keyboard.press('Enter');
    await page.fill('#team-q-1', 'ly hai');
    await page.keyboard.press('Enter');
    await page.click(act('team-save'));
    await settle(page);
    const [w] = await writes(page, 'registrations');
    assert.deepStrictEqual([w.data.event_id, w.data.player_1_id, w.data.player_2_id, w.data.status, w.data.payment_status, w.data.checkin_status], ['e1', 'p8', 'p9', 'confirmed', 'pending', 'pending']);
    assert.match(await page.innerText('#tour-teams'), /Đặng Thị Mỹ - Lý Hải/);
    assert.strictEqual(await page.isVisible('#modal-team'), false);
  });
  check('VĐV đã có đội trong nội dung: không chọn được, nêu tên đội', freeData, async (page) => {
    await openAdd(page);
    await page.fill('#team-q-0', 'nguyen van an');
    const option = page.locator('#modal-team .pick-option').first();
    assert.ok(await option.isDisabled());
    assert.match(await option.innerText(), /Đã có trong đội Nguyễn Văn An - Trần Thị Bình/);
    await page.keyboard.press('Enter');
    assert.strictEqual(await page.locator('#modal-team .pick-chosen').count(), 0);
  });
  check('nội dung đôi chỉ chọn một người: vẫn thêm và ghi "Chờ ghép cặp"', freeData, async (page) => {
    await openAdd(page);
    await page.fill('#team-q-0', 'ly hai');
    await page.keyboard.press('Enter');
    await page.click(act('team-save'));
    await settle(page);
    assert.match(await page.locator('#tour-teams tr', { hasText: 'Lý Hải' }).innerText(), /Chờ ghép cặp/);
    assert.ok(await page.isVisible('#autopair-block'));
  });
  const quickAdd = async (page, name, tel) => {
    await openAdd(page);
    await page.fill('#team-q-0', name);
    await page.click(act('pick-new', '[data-slot="0"]'));
    assert.strictEqual(await page.inputValue('#team-new-name'), name);
    await page.fill('#team-new-phone', tel);
    await page.selectOption('#team-new-gender', 'female');
    await page.click(act('pick-create'));
    await settle(page);
  };
  check('thêm nhanh VĐV: số điện thoại vào player_contacts, không vào players', freeData, async (page) => {
    await quickAdd(page, 'Người Mới Tinh', '0987654321');
    const p = (await writes(page, 'players'))[0].data;
    const c = (await writes(page, 'player_contacts'))[0].data;
    assert.strictEqual(p.full_name, 'Người Mới Tinh');
    assert.strictEqual(p.gender, 'female');
    assert.strictEqual('phone' in p, false);
    assert.strictEqual(c.phone, '0987654321');
    assert.match(await page.innerText('#modal-team .pick-chosen'), /Người Mới Tinh/);
  });
  check('thêm nhanh trùng số điện thoại: chọn VĐV đã có thay vì tạo mới', freeData, async (page) => {
    await quickAdd(page, 'Tên Khác', '0912 345 678');
    assert.strictEqual((await writes(page, 'players')).length, 0);
    assert.match(await page.innerText('#modal-team .pick-chosen'), /Đặng Thị Mỹ/);
  });
  check('sửa hạt giống trên dòng: chỉ ghi seed_number; trùng số thì báo ngay tại ô', {}, async (page) => {
    await openTour(page, 'teams');
    await page.fill('#seed-r0', '1');
    await page.press('#seed-r0', 'Tab');
    await page.waitForFunction(() => window.__writes.length === 1);
    assert.deepStrictEqual((await writes(page, 'registrations'))[0].data, { seed_number: 1 });
    await page.fill('#seed-r1', '1');
    await page.press('#seed-r1', 'Tab');
    assert.match(await page.textContent('#seed-err-r1'), /đã dùng/);
    assert.strictEqual(await page.getAttribute('#seed-r1', 'aria-invalid'), 'true');
    assert.strictEqual((await writes(page)).length, 1);
  });
  check('đang gõ hạt giống mà danh sách vẽ lại: chữ và con trỏ không mất', {}, async (page) => {
    await openTour(page, 'teams');
    await page.fill('#seed-r2', '7');
    await page.evaluate(() => renderRegistrations2());
    assert.strictEqual(await page.inputValue('#seed-r2'), '7');
    assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'seed-r2');
  });
  check('đã chốt bảng: nhắc đội mới không tự vào bảng', {}, async (page) => {
    await openTour(page, 'teams');
    assert.match(await page.innerText('#tour-body'), /Đội mới không tự vào bảng/);
  });
  check('thanh toán, check-in, từ chối ngay trên danh sách', {}, async (page) => {
    await openTour(page, 'teams');
    await page.click(act('reg-pay', '[data-id="r3"]'));
    await settle(page);
    assert.strictEqual(await page.evaluate(() => window.__store.registrations.find((r) => r.id === 'r3').status), 'confirmed');
    await page.click(act('reg-checkin', '[data-id="r3"]'));
    await settle(page);
    assert.strictEqual(await page.evaluate(() => registrations.find((r) => r.id === 'r3').checkin_status), 'checked_in');
    await page.locator('#tour-teams tr', { has: page.locator('#seed-r3') }).locator('summary').click();
    await page.click(act('reg-reject', '[data-id="r3"]'));
    await settle(page);
    assert.match(await page.innerText('#tour-teams'), /Từ chối/);
  });
  const evil = sampleData();
  evil.players[0].full_name = EVIL; evil.players[0].club = EVIL;
  evil.tournaments[0].name = EVIL; evil.events[0].name = EVIL; evil.web_registrations[0].player_name = EVIL;
  check('tên chứa mã HTML hiện thành chữ', { data: evil }, async (page) => {
    await page.evaluate(() => goPage('tournaments'));
    for (const tab of ['teams', 'bracket', 'matches', 'standings']) await openTour(page, tab);
    await openTour(page, 'teams');
    await page.click(act('team-add'));
    await page.fill('#team-q-0', 'img');
    await page.waitForTimeout(100);
    assert.strictEqual(await page.evaluate(() => window.__hacked), undefined);
    assert.ok((await body(page)).includes('<img src=x'));
  });
  check('Tải từ Excel mở trang nhập với đúng giải và nội dung', { data: { events: two.events } }, async (page) => {
    await openTour(page, 'teams', 'e2');
    await page.click(act('team-import'));
    await page.waitForSelector('#page-import.active');
    assert.deepStrictEqual(await page.evaluate(() => ['imp-tournament', 'imp-event', 'imp-mode'].map((i) => document.getElementById(i).value)), ['t1', 'e2', 'B']);
  });
  const singles = teamsData(4, {}, (i) => (i < 2 ? { player_2_id: null } : {}));
  singles.data.registrations[1].player_1_id = 'p3';
  check('ghép cặp chạy trong tab Đội', singles, async (page) => {
    await openTour(page, 'teams');
    await page.click('#btn-autopair-preview');
    await page.click('#btn-autopair-save');
    await settle(page);
    assert.strictEqual(await page.evaluate(() => window.__store.registrations.filter((r) => r.status === 'merged').length), 1);
    assert.strictEqual(await page.isVisible('#autopair-block'), false);
    assert.strictEqual(await page.locator('#tour-teams tbody tr').count(), 3);
  });
  check('danh sách đội không tràn ngang ở 375px, ô hạt giống đủ lớn', phone, async (page) => {
    await openTour(page, 'teams');
    assert.ok(await noOverflow(page));
    const size = await page.evaluate(() => parseFloat(window.getComputedStyle(document.getElementById('seed-r0')).fontSize));
    assert.ok(size >= 16);
  });

  // ---- Tab Sơ đồ, chưa chốt ----
  check('ba thể thức hiện đúng lựa chọn', teamsData(8), async (page) => {
    await openTour(page, 'bracket');
    assert.ok(await page.isVisible('#draw-groups') && await page.isVisible('#draw-advance') && await page.isVisible('#draw-club'));
    await editFormat(page, 'round_robin');
    assert.strictEqual(await page.locator('#draw-groups, #draw-advance, #draw-club').count(), 0);
    assert.match(await body(page), /28 trận/);
    await editFormat(page, 'knockout');
    assert.strictEqual(await page.locator('#draw-groups, #draw-advance').count(), 0);
    assert.ok(await page.isVisible('#draw-club'));
    assert.match(await body(page), /7 trận/);
  });
  check('đổi số bảng hoặc số đội đi tiếp: tổng số trận đổi ngay', teamsData(8), async (page) => {
    await openTour(page, 'bracket');
    assert.match(await page.innerText('#draw-total'), /12 trận vòng bảng \+ 3 trận loại trực tiếp = 15 trận/);
    await page.selectOption('#draw-advance', '1');
    assert.match(await page.innerText('#draw-total'), /12 trận vòng bảng \+ 1 trận loại trực tiếp = 13 trận/);
    await page.selectOption('#draw-groups', '1');
    assert.match(await page.innerText('#draw-total'), /28 trận vòng bảng \+ 3/);
    assert.strictEqual(await page.inputValue('#draw-advance'), '4', 'một bảng mặc định lấy 4 đội');
  });
  check('bảng 5 đội: chọn lấy 3 hoặc 4 đội trước khi chốt, chốt xong vẫn giữ', { ...phone, ...teamsData(10, { format: 'groups_knockout' }) }, async (page) => {
    await openTour(page, 'bracket');
    await page.selectOption('#draw-groups', '2');
    assert.deepStrictEqual(await page.$$eval('#draw-advance option', (els) => els.map((e) => e.value)), ['1', '2', '3', '4', '5']);
    await page.selectOption('#draw-advance', '4');
    assert.match(await page.innerText('#draw-total'), /20 trận vòng bảng \+ 7/);
    await page.selectOption('#draw-advance', '3');
    assert.match(await page.innerText('#draw-total'), /20 trận vòng bảng \+ 5/);
    await page.click(act('draw'));
    await page.waitForSelector('.ko-preview');
    assert.match(await page.innerText('.ko-preview'), /Hạng 3 bảng A/);
    await confirmDraw(page);
    assert.strictEqual(await page.evaluate(() => window.__store.events[0].advance_per_group), 3);
    await page.click(act('part', '[data-part="knockout"]'));
    assert.strictEqual(await page.inputValue('#ko-advance'), '3');
    assert.ok(await noOverflow(page));
  });
  check('một bảng 5 đội: chọn lấy 3 đội, chốt xong vẫn giữ', teamsData(5, { format: 'groups_knockout' }), async (page) => {
    await openTour(page, 'bracket');
    await page.selectOption('#draw-groups', '1');
    await page.selectOption('#draw-advance', '3');
    assert.match(await page.innerText('#draw-total'), /10 trận vòng bảng \+ 2/);
    await page.click(act('draw'));
    await page.waitForSelector('.ko-preview');
    assert.strictEqual(await page.inputValue('#draw-advance'), '3');
    await confirmDraw(page);
    await page.click(act('part', '[data-part="knockout"]'));
    assert.strictEqual(await page.inputValue('#ko-advance'), '3');
  });
  check('đã chốt bảng: đổi từ 2 sang 4 đội đi tiếp, tạo vòng loại đúng 8 đội', teamsData(10, { format: 'groups_knockout' }), async (page) => {
    await openTour(page, 'bracket');
    await page.selectOption('#draw-groups', '2');
    await page.click(act('draw'));
    await page.waitForSelector('.ko-preview');
    await confirmDraw(page);
    await page.click(act('part', '[data-part="knockout"]'));
    await page.selectOption('#ko-advance', '4');
    await settle(page);
    assert.strictEqual((await page.evaluate(() => window.__store.events[0].knockout_slots)).filter(Boolean).length, 8);
    assert.strictEqual(await page.inputValue('#ko-advance'), '4');
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/adv.png' });
    await page.evaluate(() => {
      const finish = (m) => Object.assign(m, { status: 'completed', score_a: 11, score_b: 5, winner_id: m.team_a_id });
      matches.forEach(finish); window.__store.matches.forEach(finish); window.refreshTournamentPage();
    });
    const top = await page.evaluate(() => window.eventStandingRows('e1').flatMap((r) => r.slice(0, 4).map((s) => s.regId)).sort());
    await page.click(act('make-knockout'));
    await settle(page);
    const first = await page.evaluate(() => window.__store.matches.filter((m) => m.round_type !== 'group').flatMap((m) => [m.team_a_id, m.team_b_id]).filter(Boolean).sort());
    assert.deepStrictEqual(first, top);
  });
  check('bốc thăm hiện bảng, khung vòng loại và mã; chưa ghi gì', teamsData(8), async (page) => {
    await draw(page);
    const text = await body(page);
    assert.match(text, /Mã bốc thăm: \w{4}-\w{4}/);
    assert.match(text, /Chưa lưu/);
    assert.match(text, /Bảng A/);
    assert.match(text, /Nhất bảng A/);
    assert.match(text, /Nhì bảng B/);
    assert.strictEqual(new Set(await slotTexts(page)).size, 8);
    assert.strictEqual((await writes(page)).length, 0);
  });
  check('hiện số đội chưa xác nhận bị bỏ ra ngoài', teamsData(6, {}, (i) => (i > 3 ? { status: 'pending' } : {})), async (page) => {
    await openTour(page, 'bracket');
    assert.match(await body(page), /2 đội chưa xác nhận/);
    await page.click(act('draw'));
    assert.strictEqual(await page.locator('.slot').count(), 4);
  });
  check('đôi còn người lẻ: nút Bốc thăm khóa, có đường dẫn sang tab Đội', teamsData(5, {}, (i) => (i ? {} : { player_2_id: null })), async (page) => {
    await openTour(page, 'bracket');
    assert.ok(await page.isDisabled(act('draw')));
    await page.click('#tour-body ' + act('tab', '[data-tab="teams"]'));
    assert.ok(await page.isVisible('#autopair-block'));
  });
  check('chia bảng có 3 đội: báo cần 4 đội và gợi ý Vòng tròn', teamsData(3), async (page) => {
    await openTour(page, 'bracket');
    assert.ok(await page.isDisabled(act('draw')));
    assert.match(await body(page), /ít nhất 4 đội/);
    assert.match(await body(page), /Vòng tròn/);
  });
  check('trùng hạt giống: báo lý do, không hiện bản bốc', teamsData(8, {}, (i) => (i < 2 ? { seed_number: 1 } : {})), async (page) => {
    await openTour(page, 'bracket');
    await page.click(act('draw'));
    assert.match(await toastText(page), /Trùng số hạt giống: 1/);
    assert.strictEqual(await page.locator('.slot').count(), 0);
  });
  const oneClub = teamsData(8);
  oneClub.data.players.forEach((p) => { p.club = 'CLB Chung'; });
  check('không tránh hết cùng CLB: liệt kê', oneClub, async (page) => {
    await draw(page);
    assert.match(await body(page), /Bảng A: CLB Chung/);
  });
  check('đổi tab rồi quay lại: bản bốc chưa chốt còn nguyên', teamsData(8), async (page) => {
    await draw(page);
    const before = await slotTexts(page);
    await page.click('#tab-teams');
    await page.click('#tab-bracket');
    assert.deepStrictEqual(await slotTexts(page), before);
  });
  check('loại trực tiếp 5 đội: ba ô ghi "Miễn vòng 1"', teamsData(5, { format: 'knockout' }), async (page) => {
    await draw(page);
    assert.strictEqual((await body(page)).match(/Miễn vòng 1/g).length, 3);
    assert.strictEqual(await page.locator('.slot').count(), 5);
  });

  // ---- Đổi chỗ, tự xếp, chốt ----
  check('chạm hai đội để đổi chỗ, có dòng đọc cho trình đọc màn hình', teamsData(8), async (page) => {
    await draw(page);
    const before = await slotTexts(page);
    await page.click('#slot-0-0');
    assert.strictEqual(await page.getAttribute('#slot-0-0', 'aria-pressed'), 'true');
    assert.match(await page.textContent('#tour-live'), /Đã chọn/);
    await page.click('#slot-1-2');
    const after = await slotTexts(page);
    assert.deepStrictEqual([after[0], after[6]], [before[6], before[0]]);
    assert.match(await page.textContent('#tour-live'), /Đã đổi chỗ/);
    assert.match(await body(page), /Đã chỉnh tay/);
  });
  check('đổi chỗ bằng bàn phím; Escape bỏ chọn', teamsData(4, { format: 'knockout' }), async (page) => {
    await draw(page);
    const before = await slotTexts(page);
    await page.focus('#slot-k-0');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    assert.strictEqual(await page.locator('.slot[aria-pressed="true"]').count(), 0);
    await page.keyboard.press('Enter');
    assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'slot-k-0');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    const after = await slotTexts(page);
    assert.deepStrictEqual([after[0], after[1]], [before[1], before[0]]);
  });
  check('kéo thả trên máy tính cho cùng kết quả với chạm', teamsData(8), async (page) => {
    await draw(page);
    const before = await slotTexts(page);
    await page.dragAndDrop('#slot-0-0', '#slot-1-0');
    const after = await slotTexts(page);
    assert.deepStrictEqual([after[0], after[4]], [before[4], before[0]]);
  });
  check('chốt lưu mã, cách xếp, "đã chỉnh tay" và số đội đi tiếp', teamsData(8), async (page) => {
    await openTour(page, 'bracket');
    await page.selectOption('#draw-advance', '1');
    await page.click(act('draw'));
    await page.click('#slot-0-0');
    await page.click('#slot-1-0');
    const shown = await page.$$eval('.group-card', (els) => els.map((g) => [...g.querySelectorAll('.slot')].map((s) => s.dataset.team)));
    await confirmDraw(page);
    const saved = await page.evaluate(() => ({ ev: window.__store.events[0], groups: window.__store.groups.map((g) => g.team_ids) }));
    assert.deepStrictEqual(saved.groups, shown);
    assert.deepStrictEqual([saved.ev.draw_adjusted, saved.ev.draw_method, saved.ev.advance_per_group, saved.ev.bracket_revision], [true, 'seeded', 1, 1]);
    assert.match(await body(page), /Đã chỉnh tay/);
  });
  check('tự xếp: chạm đội chưa xếp rồi chạm ô; còn đội thì nút Chốt khóa', teamsData(4, { format: 'round_robin' }), async (page) => {
    await openTour(page, 'bracket');
    await page.check('input[name="draw-method"][value="manual"]');
    await page.click(act('draw'));
    assert.strictEqual(await page.locator('.unplaced ' + act('pick-team')).count(), 4);
    assert.ok(await page.isDisabled(act('confirm-draw')));
    for (let i = 0; i < 4; i++) {
      assert.match(await body(page), new RegExp(`Còn ${4 - i} đội chưa xếp`));
      await page.locator('.unplaced ' + act('pick-team')).first().click();
      await page.click('#slot-0-' + i);
    }
    await confirmDraw(page);
    const ev = await page.evaluate(() => window.__store.events[0]);
    assert.deepStrictEqual([ev.draw_method, ev.draw_seed], ['manual', null]);
    assert.match(await body(page), /Xếp tay/);
  });
  check('chốt loại trực tiếp: tạo sơ đồ ngay, không tạo bảng', teamsData(6, { format: 'knockout', third_place: true }), async (page) => {
    await draw(page);
    await confirmDraw(page);
    assert.deepStrictEqual(await page.evaluate(() => [window.__store.groups.length, window.__store.matches.length, window.__store.events[0].knockout_generated]), [0, 6, true]);
    assert.match(await body(page), /Tứ kết[\s\S]*Bán kết[\s\S]*Chung kết[\s\S]*Tranh hạng 3/);
  });
  const change = (label, mutate, expected) => check(label, teamsData(8), async (page) => {
    await draw(page);
    await page.evaluate(mutate);
    await page.click(act('confirm-draw'));
    await settle(page);
    assert.strictEqual((await writes(page, 'groups')).length, 0);
    assert.match(await toastText(page), expected);
  });
  change('máy khác đổi thể thức trước lúc chốt: không ghi gì và báo', () => { window.__store.events[0].format = 'knockout'; }, /Dữ liệu đã đổi ở máy khác/);
  change('máy khác bật tranh hạng 3 trước lúc chốt: không ghi gì và báo', () => { window.__store.events[0].third_place = true; }, /Dữ liệu đã đổi ở máy khác/);
  change('máy khác đã chốt trước: không ghi gì và báo', () => { window.__store.events[0].bracket_revision = 1; }, /Dữ liệu đã đổi ở máy khác/);
  check('đổi hạt giống sau khi bốc: bản bốc bị bỏ và nêu lý do', teamsData(8), async (page) => {
    await draw(page);
    await page.click('#tab-teams');
    await page.fill('#seed-r7', '1');
    await page.press('#seed-r7', 'Tab');
    await page.waitForFunction(() => window.__writes.length === 1);
    await page.click('#tab-bracket');
    assert.strictEqual(await page.locator('.slot').count(), 0);
    assert.match(await body(page), /đã đổi[\s\S]*Hãy bốc lại/);
  });
  check('bấm bốc lại khi đã chỉnh tay thì hỏi trước', teamsData(8), async (page) => {
    await draw(page);
    await page.click('#slot-0-0');
    await page.click('#slot-1-0');
    const before = await slotTexts(page);
    await page.evaluate(() => { window.confirm = () => false; });
    await page.click(act('draw'));
    assert.deepStrictEqual(await slotTexts(page), before);
  });

  // ---- Tab Sơ đồ, đã chốt ----
  check('vòng bảng: thẻ bảng có thứ hạng, "Đi tiếp" và các trận', {}, async (page) => {
    await openTour(page, 'bracket');
    const card = page.locator('.group-card');
    assert.strictEqual(await card.locator('tbody tr').count(), 4);
    assert.strictEqual(await card.locator('.mcard').count(), 6);
    assert.match(await card.innerText(), /Đi tiếp/);
    assert.match(await card.innerText(), /Đã xong[\s\S]*Sẵn sàng/);
  });
  const five = sampleData();
  five.registrations.push({ id: 'r4', event_id: 'e1', player_1_id: 'p0', player_2_id: 'p2', status: 'confirmed' });
  five.registrations.push({ id: 'r5', event_id: 'e1', player_1_id: 'p1', player_2_id: 'p3', status: 'confirmed' });
  five.groups[0].team_ids.push('r4', 'r5');
  check('một bảng 6 đội đánh dấu 4 đội đi tiếp', { data: { registrations: five.registrations, groups: five.groups } }, async (page) => {
    await openTour(page, 'bracket');
    assert.strictEqual(await page.locator('.group-card tr.advancing').count(), 4);
  });
  const koPage = async (page) => { await draw(page); await confirmDraw(page); };
  const ko8 = (third = true) => teamsData(8, { format: 'knockout', third_place: third });
  const playCard = async (page, id, a, b) => {
    await page.click(act('score', `[data-id="${id}"]`));
    await page.fill('#ma-' + id, String(a));
    await page.fill('#mb-' + id, String(b));
    await page.click(act('score-save'));
    await settle(page);
  };
  const byRound = (page, type) => page.evaluate((t) => matches.filter((m) => m.round_type === t).map((m) => m.id), type);
  check('sơ đồ nhánh: đúng cột, đội thắng in đậm, ô chờ có chữ', ko8(), async (page) => {
    await koPage(page);
    assert.deepStrictEqual(await page.$$eval('.bk-title', (els) => els.map((e) => e.textContent)), ['Tứ kết', 'Bán kết', 'Chung kết']);
    const [q] = await byRound(page, 'quarterfinal');
    await playCard(page, q, 11, 4);
    const card = page.locator(`.mcard[data-id="${q}"]`);
    assert.strictEqual(await card.locator('.mcard-team.win').count(), 1);
    assert.match(await card.innerText(), /11[\s\S]*4/);
    assert.match(await body(page), /Thắng TK2/);
    assert.match(await body(page), /Thua BK1/);
  });
  check('chạm trận để nhập điểm: đội thắng vào vòng sau, đội thua vào hạng 3', teamsData(4, { format: 'knockout', third_place: true }), async (page) => {
    await koPage(page);
    const [semi] = await byRound(page, 'semifinal');
    await playCard(page, semi, 5, 11);
    assert.strictEqual(await page.isVisible('#modal-score'), false);
    const r = await page.evaluate((id) => {
      const m = (t) => window.__store.matches.find((x) => x.round_type === t);
      const s = window.__store.matches.find((x) => x.id === id);
      return [[m('final').team_a_id, m('final').team_b_id].includes(s.team_b_id), [m('third_place').team_a_id, m('third_place').team_b_id].includes(s.team_a_id)];
    }, semi);
    assert.deepStrictEqual(r, [true, true]);
    assert.match(await body(page), /1\/4 trận đã xong/);
  });
  check('lưu điểm lỗi: hộp thoại còn mở, điểm đã gõ còn nguyên', ko8(), async (page) => {
    await koPage(page);
    const [q] = await byRound(page, 'quarterfinal');
    await page.evaluate(() => { window.__offline = true; });
    await playCard(page, q, 11, 4);
    assert.ok(await page.isVisible('#modal-score'));
    assert.strictEqual(await page.inputValue('#ma-' + q), '11');
  });
  check('trận chưa đủ đội hoặc đã xong: không mở ô nhập điểm', ko8(), async (page) => {
    await koPage(page);
    const [q] = await byRound(page, 'quarterfinal');
    const [f] = await byRound(page, 'final');
    await playCard(page, q, 11, 4);
    assert.strictEqual(await page.locator(act('score', `[data-id="${q}"]`)).count(), 0);
    assert.strictEqual(await page.locator(act('score', `[data-id="${f}"]`)).count(), 0);
  });
  const done = sampleData();
  done.matches.forEach((m) => Object.assign(m, { status: 'completed', score_a: 11, score_b: 5, winner_id: m.team_a_id }));
  check('xong vòng bảng: hiện nút và tạo được vòng loại', { data: { matches: done.matches } }, async (page) => {
    await openTour(page, 'bracket');
    await page.click(act('make-knockout'));
    await settle(page);
    assert.deepStrictEqual(await page.$$eval('.bk-title', (els) => els.map((e) => e.textContent)), ['Bán kết', 'Chung kết']);
    await page.click(act('part', '[data-part="groups"]'));
    assert.strictEqual(await page.locator('.group-card').count(), 1);
    assert.strictEqual(await page.locator(act('make-knockout')).count(), 0);
  });
  check('chưa xong vòng bảng: chưa có nút tạo vòng loại', {}, async (page) => {
    await openTour(page, 'bracket');
    assert.strictEqual(await page.locator(act('make-knockout')).count(), 0);
    await page.click(act('part', '[data-part="knockout"]'));
    assert.match(await page.innerText('#tour-body'), /khi mọi trận vòng bảng đã xong/);
  });
  check('đã có kết quả: Chia lại từ đầu bị từ chối', {}, async (page) => {
    await openTour(page, 'bracket');
    await page.click(act('reset-draw'));
    assert.ok(page.dialogs.some((m) => /Không thể reset bảng đấu/.test(m)));
    assert.strictEqual((await writes(page)).length, 0);
  });
  check('chia lại từ đầu rồi bốc lại được', ko8(), async (page) => {
    await koPage(page);
    await page.click(act('reset-draw'));
    await settle(page);
    assert.strictEqual(await page.evaluate(() => window.__store.matches.length), 0);
    await page.click(act('draw'));
    await confirmDraw(page);
    assert.strictEqual(await page.evaluate(() => window.__store.events[0].bracket_revision), 2);
  });
  check('tìm tên VĐV: trận khớp nổi lên, có số trận tìm thấy', {}, async (page) => {
    await openTour(page, 'bracket');
    await page.fill('#bracket-search', 'nguyen van an');
    assert.strictEqual(await page.locator('.mcard.is-hit').count(), 3);
    assert.match(await page.textContent('#bracket-found'), /3 trận/);
    await page.fill('#bracket-search', 'không có ai');
    assert.match(await page.textContent('#bracket-found'), /Không tìm thấy/);
  });
  check('giải cũ chỉ có bán kết và chung kết không round_index vẫn vẽ', { data: { matches: done.matches.concat([
    { id: 's1', event_id: 'e1', round_type: 'semifinal', team_a_id: 'r0', team_b_id: 'r1', status: 'completed', score_a: 11, score_b: 2, winner_id: 'r0' },
    { id: 's2', event_id: 'e1', round_type: 'semifinal', team_a_id: 'r2', team_b_id: 'r3', status: 'scheduled', score_a: null, score_b: null, winner_id: null },
    { id: 'f', event_id: 'e1', round_type: 'final', team_a_id: 'r0', team_b_id: null, status: 'scheduled', score_a: null, score_b: null, winner_id: null },
  ]) } }, async (page) => {
    await openTour(page, 'bracket');
    assert.deepStrictEqual(await page.$$eval('.bk-title', (els) => els.map((e) => e.textContent)), ['Bán kết', 'Chung kết']);
    assert.strictEqual(await page.locator('.mcard').count(), 3);
  });
  check('sơ đồ 64 đội ở 375px: cuộn trong khung, trang không tràn', { ...phone, ...teamsData(64, { format: 'knockout' }) }, async (page) => {
    await koPage(page);
    assert.ok(await noOverflow(page));
    assert.ok(await page.evaluate(() => { const s = document.querySelector('.bk-scroll'); return s.scrollWidth > s.clientWidth; }));
    assert.strictEqual(await page.locator('.mcard').count(), 63);
  });
  check('bốc thăm 6 bảng: vòng loại dự kiến là sơ đồ nhánh, trang không tràn ở 375px', { ...phone, ...teamsData(24, { format: 'groups_knockout', third_place: true }) }, async (page) => {
    await openTour(page, 'bracket');
    await page.selectOption('#draw-groups', '6');
    await page.click(act('draw'));
    await page.waitForSelector('.ko-preview');
    assert.deepStrictEqual(await page.$$eval('.ko-preview .bk-title', (els) => els.map((e) => e.textContent)), ['Vòng 16 đội', 'Tứ kết', 'Bán kết', 'Chung kết']);
    assert.deepStrictEqual(await page.$$eval('.ko-preview .bk-col', (cols) => cols.map((c) => c.querySelectorAll('.bk-cell').length)), [8, 4, 2, 1]);
    assert.deepStrictEqual(await page.$$eval('.ko-preview .slot-bye', (els) => els.map((e) => e.textContent)), ['A', 'D', 'B', 'C'].map((g) => 'Nhất bảng ' + g + 'Miễn vòng 1, vào thẳng Tứ kết'));
    const text = await page.$eval('.ko-preview', (e) => e.textContent);
    ['Nhì bảng B', 'Thắng trận 1', 'Thắng TK4', 'Thua BK2'].forEach((t) => assert.ok(text.includes(t), t));
    assert.strictEqual(await page.locator('.ko-preview .bk button').count(), 0);
    assert.ok(await noOverflow(page));
    assert.ok(await page.$eval('.ko-preview .bk-scroll', (s) => s.scrollWidth > s.clientWidth));
  });
  const OWNER_SLOTS = ['r1g0', 'r3b1', 'r1g2', 'r3g1', 'r1g1', 'r3g0', 'r2g3', 'r2g2', 'r1g4', 'r3b2', 'r1g5', 'r2g1', 'r1g3', 'r2g5', 'r2g4', 'r2g0'];
  const draw6 = async (page) => {
    await openTour(page, 'bracket');
    await page.selectOption('#draw-groups', '6');
    await page.click(act('draw'));
    await page.waitForSelector('.ko-preview');
  };
  check('tự chọn cặp: xếp đúng sơ đồ 16 đội, chốt, xong vòng bảng thì tạo đúng cặp đó', { ...phone, ...teamsData(26, { format: 'groups_knockout' }) }, async (page) => {
    await draw6(page);
    await page.click(act('edit-pairs'));
    await page.selectOption('#ko-size', '16');
    for (let i = 0; i < 16; i++) await page.selectOption('#kslot-' + i, OWNER_SLOTS[i]);
    assert.deepStrictEqual(await page.$$eval('[data-kslot]', (els) => els.map((e) => e.value)), OWNER_SLOTS);
    assert.deepStrictEqual(await page.$$eval('[data-kslot]', (els) => els.filter((e) => e.offsetHeight < 44).length), 0);
    assert.ok(await noOverflow(page));
    assert.match(await page.innerText('#draw-total'), /15 trận loại trực tiếp/);
    await confirmDraw(page);
    assert.deepStrictEqual(await page.evaluate(() => window.__store.events[0].knockout_slots), OWNER_SLOTS);
    await page.evaluate(() => {
      const finish = (m) => Object.assign(m, { status: 'completed', score_a: 11, score_b: 5, winner_id: m.team_a_id });
      matches.forEach(finish); window.__store.matches.forEach(finish); window.refreshTournamentPage();
    });
    const expected = await page.evaluate((slots) => window.resolveKnockoutSlots(slots, window.eventStandingRows('e1')), OWNER_SLOTS);
    await page.click(act('make-knockout'));
    await settle(page);
    const got = await page.evaluate(() => window.__store.matches.filter((m) => m.round_type === 'round_of_16').sort((a, b) => a.bracket_pos - b.bracket_pos).flatMap((m) => [m.team_a_id, m.team_b_id]));
    assert.deepStrictEqual(got, expected);
    assert.strictEqual(new Set(got).size, 16);
  });
  check('chọn đội hạng 5 của bảng 5 đội sau khi bốc: lựa chọn được giữ', teamsData(37, { format: 'groups_knockout' }), async (page) => {
    await openTour(page, 'bracket');
    await page.click(act('draw'));
    await page.click(act('edit-pairs'));
    const last = await page.$$eval('#kslot-1 option', (els) => els.map((e) => e.value).filter((v) => /^r5g/.test(v)).pop());
    await page.selectOption('#kslot-1', last);
    assert.strictEqual(await page.inputValue('#kslot-1'), last);
  });
  const LIST = 'BẢNG A - Sân 3\nA1 Người 0 - Người 1\nA2 Người 3 - Người 2\nBẢNG B - Sân 4\nB1 Người 4 - Người 5\nB2 Lê Mới - Trần Mới';
  const readMyList = async (page, text) => {
    await page.click(act('list-open'));
    await page.fill('#list-text', text);
    await page.click(act('list-read'));
  };
  check('tải bản chia: đội có sẵn vào đúng bảng, đội mới được thêm, sân được ghi vào trận', teamsData(3, { format: 'groups_knockout' }), async (page) => {
    await openTour(page, 'bracket');
    await readMyList(page, LIST);
    assert.match(await page.innerText('#group-list'), /2 bảng · 4 đội[\s\S]*1 đội mới/);
    assert.strictEqual((await writes(page)).length, 0, 'xem trước không lưu gì');
    await page.click(act('list-use'));
    await settle(page);
    assert.deepStrictEqual(await slotTexts(page), ['Người 0 - Người 1', 'Người 2 - Người 3', 'Người 4 - Người 5', 'Lê Mới - Trần Mới']);
    assert.strictEqual((await writes(page, 'players')).length, 2);
    await confirmDraw(page);
    const r = await page.evaluate(() => window.__store.matches.map((m) => m.court_number).sort());
    assert.deepStrictEqual(r, [3, 4]);
  });
  check('tải bản chia: chưa có đội nào vẫn dùng được', teamsData(0, { format: 'groups_knockout' }), async (page) => {
    await openTour(page, 'bracket');
    await readMyList(page, LIST);
    await page.click(act('list-use'));
    await settle(page);
    assert.strictEqual((await slotTexts(page)).length, 4);
  });
  check('tải bản chia: tên viết khác thì chọn được đội đã đăng ký, không tạo trùng', teamsData(4, { format: 'groups_knockout' }), async (page) => {
    await openTour(page, 'bracket');
    await readMyList(page, LIST);
    assert.strictEqual(await page.isDisabled(act('list-use')), true);
    assert.match(await page.innerText('#group-list'), /Người 6 - Người 7/);
    await page.selectOption('#group-list select', 'r3');
    await page.click(act('list-use'));
    await settle(page);
    assert.strictEqual((await writes(page)).length, 0);
    assert.strictEqual((await slotTexts(page))[3], 'Người 6 - Người 7');
  });
  check('tải bản chia: sửa chữ sau khi đọc thì phải đọc lại mới dùng được', teamsData(3, { format: 'groups_knockout' }), async (page) => {
    await openTour(page, 'bracket');
    await readMyList(page, LIST);
    await page.fill('#list-text', LIST.replace('Sân 4', 'Sân 8'));
    assert.strictEqual(await page.isDisabled(act('list-use')), true);
    await page.click(act('list-read'));
    assert.strictEqual(await page.isDisabled(act('list-use')), false);
    assert.match(await page.innerText('#group-list'), /Bảng B · Sân 8/);
  });
  check('tải bản chia: đội chưa xác nhận thì không cho dùng', teamsData(3, { format: 'groups_knockout' }, () => ({ status: 'pending' })), async (page) => {
    await openTour(page, 'bracket');
    await readMyList(page, LIST);
    assert.match(await page.innerText('#group-list'), /chưa xác nhận/);
    assert.strictEqual(await page.isDisabled(act('list-use')), true);
  });
  check('tải bản chia: đọc tệp, và ở 375px không tràn, nút đủ 44px', Object.assign({}, phone, teamsData(3, { format: 'groups_knockout' })), async (page) => {
    await openTour(page, 'bracket');
    await page.click(act('list-open'));
    await page.setInputFiles('#list-file', { name: 'chia.txt', mimeType: 'text/plain', buffer: Buffer.from(LIST) });
    await page.waitForSelector(act('list-use'));
    assert.strictEqual(await noOverflow(page), true);
    const small = await page.$$eval('#group-list button, #group-list .imp-file-btn, #group-list select', (els) => els.filter((e) => e.offsetHeight < 44).map((e) => e.outerHTML.slice(0, 80)));
    assert.deepStrictEqual(small, []);
  });
  check('tự xếp lịch: xem trước không lưu, bấm lưu thì mọi trận có sân và giờ', Object.assign({}, phone, teamsData(8, { format: 'groups_knockout' })), async (page) => {
    await draw(page);
    await confirmDraw(page);
    await openTour(page, 'schedule');
    await page.click(act('auto-open'));
    const cell = await page.innerText('.auto-table td:not(:empty)');
    assert.match(cell, /Người \d+ - Người \d+\s+gặp\s+Người \d+ - Người \d+/, 'dấu "-" chỉ nối hai người cùng đội');
    const before = (await writes(page, 'matches')).length;
    await page.fill('#auto-start', '10:30');
    await page.fill('#auto-minutes', '20');
    await page.waitForFunction(() => /12 trận · 10:30 đến 12:30/.test(document.querySelector('#auto-schedule').innerText));
    assert.strictEqual(await noOverflow(page), true);
    const small = await page.$$eval('#auto-schedule button, #auto-schedule label.court-pick, #auto-schedule input:not([type=checkbox])', (els) => els.filter((e) => e.offsetHeight < 44).map((e) => e.outerHTML.slice(0, 80)));
    assert.deepStrictEqual(small, []);
    assert.strictEqual((await writes(page, 'matches')).length, before);
    await page.click(act('auto-save'));
    await settle(page);
    const r = await page.evaluate(() => ({ all: window.__store.matches.every((m) => m.court_number && /T1[0-2]:/.test(m.scheduled_time)), clash: Object.keys(window.findScheduleConflicts(matches, registrations)).length, first: matches.map((m) => m.scheduled_time.slice(11)).sort()[0] }));
    assert.deepStrictEqual(r, { all: true, clash: 0, first: '10:30' });
  });
  check('tự xếp lịch: gõ số phút rồi bấm Lưu ngay vẫn lưu đúng số vừa gõ', teamsData(8, { format: 'groups_knockout' }), async (page) => {
    await draw(page);
    await confirmDraw(page);
    await openTour(page, 'schedule');
    await page.click(act('auto-open'));
    await page.fill('#auto-minutes', '25');
    await page.click(act('auto-save'));
    await page.waitForFunction(() => matches.every((m) => m.scheduled_time));
    assert.deepStrictEqual(await page.evaluate(() => matches.map((m) => m.scheduled_time.slice(11)).sort().slice(1, 3)), ['08:00', '08:25']);
    // Vòng loại tạo sau thì gợi ý bắt đầu ngay khi vòng bảng xong.
    await page.evaluate(() => { matches.push(Object.assign({}, matches[0], { id: 'ko', round_type: 'final', group_id: null, scheduled_time: null })); });
    await page.click(act('auto-open'));
    assert.strictEqual(await page.inputValue('#auto-start'), '10:30');
  });
  check('tự xếp lịch: xếp lại thì bắt đầu từ giờ cũ, và nhắc khi đổi sân xong sớm hơn', teamsData(8, { format: 'groups_knockout' }), async (page) => {
    await draw(page);
    await confirmDraw(page);
    await page.evaluate(() => matches.forEach((m, i) => { m.court_number = 6; m.scheduled_time = '2026-12-27T' + String(9 + i).padStart(2, '0') + ':00'; }));
    await openTour(page, 'schedule');
    await page.click(act('auto-open'));
    await page.evaluate(() => matches.forEach((m) => { m.scheduled_time = m.scheduled_time.replace(/^.{10}/, tournaments[0].start_date); }));
    await page.check('[data-auto="redo"]');
    assert.strictEqual(await page.inputValue('#auto-start'), '09:00');
    assert.match(await page.innerText('#auto-schedule'), /09:00 đến 12:00[\s\S]*Bỏ chọn "Giữ sân đã chọn sẵn" thì xong lúc 10:30/);
  });
  check('tự xếp lịch: bỏ chọn sân thì không dùng sân đó', teamsData(8, { format: 'groups_knockout' }), async (page) => {
    await draw(page);
    await confirmDraw(page);
    await openTour(page, 'schedule');
    await page.click(act('auto-open'));
    await page.click('label.court-pick:has(input[value="1"])');
    await page.click(act('auto-save'));
    await settle(page);
    assert.strictEqual(await page.evaluate(() => matches.some((m) => m.court_number === 1)), false);
  });
  check('37 cặp: số bảng ghi rõ số đội, chia 12 bảng rồi vào khung 16 đội đến hết', teamsData(37, { format: 'groups_knockout' }), async (page) => {
    await openTour(page, 'bracket');
    assert.match(await page.textContent('#draw-groups option:checked'), /^8 bảng: 5 bảng 5 đội, 3 bảng 4 đội \(gợi ý\)$/);
    await page.selectOption('#draw-groups', '12');
    await page.click(act('draw'));
    await page.click(act('edit-pairs'));
    await page.selectOption('#ko-size', '16');
    await confirmDraw(page);
    await page.evaluate(() => {
      const finish = (m) => Object.assign(m, { status: 'completed', score_a: 11, score_b: 5, winner_id: m.team_a_id });
      matches.forEach(finish); window.__store.matches.forEach(finish); window.refreshTournamentPage();
    });
    await page.click(act('make-knockout'));
    await settle(page);
    const r = await page.evaluate(() => [window.__store.groups.length, window.__store.matches.filter((m) => m.round_type === 'round_of_16' && m.team_a_id && m.team_b_id).length]);
    assert.deepStrictEqual(r, [12, 8]);
  });
  check('tự chọn cặp: không cho bỏ trống cả trận, cảnh báo đội nhất bảng bị bỏ sót', teamsData(8, { format: 'groups_knockout' }), async (page) => {
    await openTour(page, 'bracket');
    await page.click(act('draw'));
    await page.click(act('edit-pairs'));
    await page.selectOption('#kslot-0', '');
    assert.match(await page.innerText('.ko-preview'), /Nhất bảng A/);
    await page.selectOption('#kslot-1', '');
    assert.match(await toastText(page), /ít nhất một đội/);
    assert.notStrictEqual(await page.inputValue('#kslot-1'), '');
    assert.match(await body(page), /Chưa có trong sơ đồ: Nhất bảng A/);
    await page.selectOption('#ko-size', '');
    assert.strictEqual(await page.inputValue('#kslot-0'), 'r1g0');
  });
  check('tự chọn cặp sau khi chốt bảng: lưu ngay; máy khác vừa đổi thì không ghi đè', teamsData(8, { format: 'groups_knockout' }), async (page) => {
    await draw(page);
    await confirmDraw(page);
    await page.click(act('part', '[data-part="knockout"]'));
    await page.click(act('edit-pairs'));
    await page.selectOption('#kslot-1', 'r3g1');
    await settle(page);
    const saved = () => page.evaluate(() => window.__store.events[0].knockout_slots);
    assert.strictEqual((await saved())[1], 'r3g1');
    await page.evaluate(() => { window.__store.events[0].knockout_slots = ['r1g1', 'r1g0']; });
    await page.selectOption('#kslot-1', 'r4g1');
    await settle(page);
    assert.deepStrictEqual(await saved(), ['r1g1', 'r1g0']);
    assert.match(await toastText(page), /máy khác/);
  });
  check('đã chốt bảng, chưa có vòng loại: ba tab đều có sơ đồ dự kiến', {}, async (page) => {
    await openTour(page, 'bracket');
    await page.click(act('part', '[data-part="knockout"]'));
    assert.strictEqual(await page.locator('#bracket-view .ko-preview .bk').count(), 1);
    for (const tab of ['matches', 'standings']) {
      await page.click(act('tab', `[data-tab="${tab}"]`));
      assert.strictEqual(await page.locator('#tour-body .ko-preview .bk').count(), 1, tab);
    }
  });
  check('nhập điểm ở Lịch & điểm: sơ đồ nhánh cập nhật đội thắng ở cả hai tab', { ...phone, ...teamsData(6, { format: 'knockout', third_place: true }) }, async (page) => {
    await koPage(page);
    assert.strictEqual(await page.locator('#bracket-view .slot-bye', { hasText: 'vào thẳng Bán kết' }).count(), 2);
    assert.match(await page.innerText('#bracket-view'), /TK1[\s\S]*Thắng TK1/);
    await page.click(act('tab', '[data-tab="matches"]'));
    const [q] = await byRound(page, 'quarterfinal');
    const winner = await page.evaluate((id) => window.getTeamName(window.__store.matches.find((m) => m.id === id).team_a_id), q);
    const tree = () => page.$eval('#tour-body .bk', (e) => e.querySelectorAll('.bk-col')[1].textContent);
    assert.ok(!(await tree()).includes(winner));
    await playCard(page, q, 11, 4);
    assert.ok((await tree()).includes(winner));
    assert.ok(await noOverflow(page));
    await page.click(act('tab', '[data-tab="standings"]'));
    assert.ok((await tree()).includes(winner));
    assert.ok(await noOverflow(page));
  });
  check('vòng tròn: không có sơ đồ nhánh ở Lịch & điểm', teamsData(4, { format: 'round_robin' }), async (page) => {
    await draw(page);
    await confirmDraw(page);
    await page.click(act('tab', '[data-tab="matches"]'));
    assert.strictEqual(await page.locator('#tour-body .bk').count(), 0);
  });
  check('trận đã xếp lịch hiện giờ và sân', { data: { matches: sampleData().matches.map((m) => (m.id === 'm2' ? { ...m, court_number: 3, scheduled_time: '2026-12-27T09:30' } : m)) } }, async (page) => {
    await openTour(page, 'bracket');
    assert.match(await page.innerText('.mcard[data-id="m2"]'), /09:30 · Sân 3/);
  });

  // ---- Đi trọn ----
  for (const [format, n] of [['groups_knockout', 8], ['round_robin', 4], ['knockout', 6]]) {
    check('đi trọn trong trang giải: ' + format, teamsData(n, { format, third_place: format !== 'round_robin' }), async (page) => {
      await koPage(page);
      for (let i = 0; i < 40; i++) {
        const card = page.locator(act('score')).first();
        if (await card.count()) { await playCard(page, await card.getAttribute('data-id'), 11, i % 9); continue; }
        if (!await page.locator(act('make-knockout')).count()) break;
        await page.click(act('make-knockout'));
        await settle(page);
      }
      const r = await page.evaluate(() => [window.__store.matches.every((m) => m.status === 'completed'), window.__store.matches.length]);
      assert.deepStrictEqual(r, [true, { groups_knockout: 16, round_robin: 6, knockout: 6 }[format]]);
    });
  }

  // ---- Đường đi trong trang quản trị ----
  check('menu không còn Nội dung, Chia bảng', {}, async (page) => {
    assert.strictEqual(await page.locator('[data-page="events"], [data-page="bracket"], #page-events, #page-bracket').count(), 0);
  });
  check('Hôm nay: nút làm tiếp mở đúng tab', teamsData(4), async (page) => {
    await page.evaluate(() => goPage('dashboard'));
    await page.getByRole('button', { name: 'Tiếp: Sơ đồ' }).click();
    await page.waitForSelector('#page-tournament.active');
    assert.strictEqual(await page.getAttribute('#tab-bracket', 'aria-selected'), 'true');
  });
  check('Hôm nay: Tạo giải mở hộp thoại 3 bước', {}, async (page) => {
    await page.evaluate(() => goPage('dashboard'));
    await page.locator('#today-panel').getByRole('button', { name: '+ Tạo giải' }).first().click();
    assert.ok(await page.isVisible('#modal-wizard'));
  });
  check('không còn onclick, onchange trỏ tới hàm đã gỡ', {}, async (page) => {
    await page.evaluate(() => { openReg2Modal('r0'); closeModal('modal-reg2'); });
    const missing = await page.evaluate(() => [...document.querySelectorAll('[onclick],[onchange],[oninput]')]
      .flatMap((e) => ['onclick', 'onchange', 'oninput'].map((a) => e.getAttribute(a)).filter(Boolean))
      .flatMap((code) => [...code.matchAll(/(?:^|[;\s])([A-Za-z_$][\w$]*)\(/g)].map((m) => m[1]))
      .filter((name) => typeof window[name] !== 'function'));
    assert.deepStrictEqual(missing, []);
  });
  // ---- Lỗi tìm thấy khi soát ----
  const focused = (page) => page.evaluate(() => { const el = document.activeElement; return el === document.body ? 'body' : (el.id || el.dataset.id || el.dataset.action); });
  check('nhấn Enter hai lần ở Lưu nội dung: chỉ một nội dung', teamsData(4), async (page) => {
    await openTour(page, 'teams');
    await page.click(act('new-event'));
    await page.fill('#ev-name', 'Đôi nữ X');
    await page.evaluate(() => { window.__delay = 200; });
    await page.focus('#modal-event .modal-footer .btn-primary');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(700);
    assert.strictEqual(await page.evaluate(() => window.__store.events.filter((e) => e.name === 'Đôi nữ X').length), 1);
  });
  check('con trỏ bàn phím không rơi về đầu trang sau khi chốt và nhập điểm', teamsData(4, { format: 'knockout' }), async (page) => {
    await draw(page);
    await confirmDraw(page);
    assert.strictEqual(await focused(page), 'tab-bracket');
    const id = await page.getAttribute('button.mcard', 'data-id');
    await page.click('button.mcard');
    await page.fill('#ma-' + id, '11');
    await page.fill('#mb-' + id, '4');
    await page.click(act('score-save'));
    await page.waitForSelector('#modal-score', { state: 'hidden' });
    assert.strictEqual(await focused(page), id);
  });
  check('con trỏ bàn phím ở lại đúng dòng sau khi nhận tiền và thêm đội', freeData, async (page) => {
    await openTour(page, 'teams');
    const id = await page.evaluate(() => { registrations[0].payment_status = 'pending'; renderRegistrations2(); return registrations[0].id; });
    await page.click(act('reg-pay', `[data-id="${id}"]`));
    await page.waitForSelector(act('reg-pay', `[data-id="${id}"]`), { state: 'detached' });
    assert.strictEqual(await focused(page), id);
    await page.click(act('team-add'));
    await page.fill('#team-q-0', 'dang thi');
    await page.click('.pick-option:not(:disabled)');
    await page.click(act('team-save'));
    await page.waitForSelector('#modal-team', { state: 'hidden' });
    assert.strictEqual(await focused(page), 'team-add');
  });
  check('mở trang giải từ thẻ: con trỏ vào tên giải', {}, async (page) => {
    await page.evaluate(() => goPage('tournaments'));
    await page.click('.tour-card');
    assert.strictEqual(await focused(page), 'tour-name');
  });
  check('tải lại dữ liệu: thứ tự trận trong bảng và thứ tự nội dung không đổi', teamsData(5, { format: 'round_robin' }), async (page) => {
    await draw(page);
    await confirmDraw(page);
    const names = () => page.$$eval('.mcard', (els) => els.map((e) => e.innerText));
    const before = await names();
    await page.evaluate(() => loadAll());
    assert.deepStrictEqual(await names(), before);
    await page.evaluate(() => { ['e9', 'e8'].forEach((id, i) => window.__store.events.push({ id, tournament_id: 't1', name: 'Đơn nam ' + (i + 1), event_type: 'mens_singles', status: 'open' })); return loadAll(); });
    assert.deepStrictEqual((await page.$$eval(act('event'), (els) => els.map((e) => e.dataset.id))).slice(1), ['e9', 'e8']);
  });
  check('đang lưu đội thì Escape không đóng hộp thoại; lỗi vẫn hiện', freeData, async (page) => {
    await openTour(page, 'teams');
    await page.click(act('team-add'));
    await page.fill('#team-q-0', 'dang thi');
    await page.click('.pick-option:not(:disabled)');
    await page.evaluate(() => { window.__delay = 200; window.__offline = true; });
    await page.focus('#team-save');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    assert.ok(await page.isVisible('#modal-team'));
    assert.match(await page.innerText('#team-error'), /Chưa lưu được/);
  });
  check('gõ hạt giống không phải số: báo lỗi, số cũ còn nguyên', teamsData(4, {}, (i) => (i ? {} : { seed_number: 3 })), async (page) => {
    await openTour(page, 'teams');
    await page.focus('#seed-r0');
    await page.keyboard.press('Control+A');
    await page.keyboard.type('-');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.getElementById('seed-err-r0').textContent);
    assert.strictEqual(await page.evaluate(() => window.__store.registrations.find((r) => r.id === 'r0').seed_number), 3);
  });
  check('báo trùng hạt giống không còn sót lại khi đổi tab', teamsData(4, {}, (i) => (i ? {} : { seed_number: 1 })), async (page) => {
    await openTour(page, 'teams');
    await page.fill('#seed-r1', '1');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.getElementById('seed-err-r1').textContent);
    await page.click('#tab-bracket');
    await page.click('#tab-teams');
    assert.strictEqual(await page.textContent('#seed-err-r1'), '');
  });
  check('trận đã được máy khác nhập điểm: tải lại và đóng hộp thoại', ko8(), async (page) => {
    await koPage(page);
    const id = await page.getAttribute('button.mcard', 'data-id');
    await page.click('button.mcard');
    await page.fill('#ma-' + id, '11');
    await page.fill('#mb-' + id, '4');
    await page.evaluate((mid) => { const m = window.__store.matches.find((x) => x.id === mid); Object.assign(m, { status: 'completed', score_a: 3, score_b: 11, winner_id: m.team_b_id }); }, id);
    await page.click(act('score-save'));
    await page.waitForSelector('#modal-score', { state: 'hidden' });
    assert.match(await page.innerText(`.mcard[data-id="${id}"]`), /Đã xong/);
  });
  check('Hôm nay: xong vòng bảng thì dẫn về Sơ đồ để tạo vòng loại', { data: { matches: done.matches } }, async (page) => {
    assert.match(await page.innerText('#page-dashboard, .page.active'), /Tiếp: Sơ đồ/);
  });
  check('đội đi tiếp có nền riêng', {}, async (page) => {
    await openTour(page, 'bracket');
    assert.notStrictEqual(await page.$eval('tr.advancing td', (td) => window.getComputedStyle(td).backgroundColor), 'rgba(0, 0, 0, 0)');
  });
  check('sơ đồ đã chốt vẫn ghi "Miễn vòng 1"', teamsData(5, { format: 'knockout' }), async (page) => {
    await draw(page);
    await confirmDraw(page);
    assert.strictEqual((await page.innerText('.bk')).match(/Miễn vòng 1/g).length, 3);
  });
  check('ra danh sách rồi mở lại giải: vẫn ở tab cũ', teamsData(4), async (page) => {
    await openTour(page, 'teams');
    await page.click(act('back'));
    await page.click('.tour-card');
    assert.strictEqual(await page.getAttribute('#tab-teams', 'aria-selected'), 'true');
  });
  check('nút nội dung hiện số đội; đăng ký muộn không tính vào tóm tắt sơ đồ', {}, async (page) => {
    await openTour(page, 'teams');
    assert.match(await page.innerText(act('event')), /4 đội/);
    await page.evaluate(() => { registrations.push({ id: 'late', event_id: 'e1', player_1_id: 'p0', status: 'pending' }); renderRegistrations2(); });
    assert.match(await page.innerText(act('event')), /5 đội/);
    assert.match(await page.innerText('.tour-summary'), /^4 đội/);
  });
  check('đổi phần sơ đồ khi đang tìm: vẫn hiện số trận tìm thấy', { data: { matches: done.matches } }, async (page) => {
    await openTour(page, 'bracket');
    await page.fill('#bracket-search', 'an');
    const found = await page.innerText('#bracket-found');
    assert.match(found, /Tìm thấy/);
    await page.click(act('part', '[data-part="knockout"]'));
    await page.click(act('part', '[data-part="groups"]'));
    assert.strictEqual(await page.innerText('#bracket-found'), found);
  });
  check('đơn website hiện email và ngày gửi', { data: { web_registrations: [Object.assign({}, sampleData().web_registrations[0], { player_email: 'mau@amz.test' })] } }, async (page) => {
    await openTour(page, 'teams');
    assert.match(await page.innerText('.web-card'), /mau@amz\.test/);
    assert.match(await page.innerText('.web-card'), /25\/12\/2026/);
  });

  // ---- Bốn tab ----
  const tabOn = (page) => page.getAttribute('[role="tab"][aria-selected="true"]', 'id');
  const row = (id, rest = '') => `#tour-body .mrow[data-id="${id}"] ${rest}`;
  const stored = (page, id) => page.evaluate((x) => window.__store.matches.find((m) => m.id === x), id);
  const waitStored = (page, id, field, value) => page.waitForFunction(([x, f, v]) => window.__store.matches.find((m) => m.id === x)[f] === v, [id, field, value]);
  const openMatches = async (page, evId) => { await openTour(page, 'matches', evId); await page.waitForSelector('#tour-body .mrow'); };
  const court = (id) => row(id, '[data-schedule="court"]');
  const time = (id) => row(id, '[data-schedule="time"]');
  const withMatches = (changes, extra = {}) => ({ data: Object.assign({ matches: sampleData().matches.map((m) => Object.assign(m, changes[m.id])) }, extra) });
  const last = (ids) => ({ id: 'f', event_id: 'e1', round_type: 'final', team_a_id: ids[0], team_b_id: ids[1], status: 'completed', score_a: 7, score_b: 11, winner_id: ids[1] });

  check('trang giải có đúng năm tab, đi vòng bằng bàn phím', {}, async (page) => {
    await openTour(page, 'teams');
    assert.deepStrictEqual(await page.$$eval('#page-tournament [role="tab"]', (els) => els.map((e) => e.textContent)), ['Đội', 'Sơ đồ', 'Lịch & điểm', 'Sân', 'Xếp hạng']);
    assert.strictEqual(await page.locator(act('go')).count(), 0);
    await page.focus('#tab-teams');
    const seen = [];
    for (const key of ['ArrowLeft', 'ArrowRight', 'End', 'ArrowLeft', 'Home']) { await page.keyboard.press(key); seen.push(await focused(page)); }
    assert.deepStrictEqual(seen, ['tab-standings', 'tab-teams', 'tab-standings', 'tab-courts', 'tab-teams']);
  });
  check('mở giải ở tab của việc còn lại', { data: { matches: done.matches } }, async (page) => {
    await openTour(page, null);
    assert.strictEqual(await tabOn(page), 'tab-bracket');
    await page.click(act('make-knockout'));
    await settle(page);
    await openTour(page, null);
    assert.strictEqual(await tabOn(page), 'tab-matches');
    await page.evaluate(() => { matches.forEach((m) => { m.status = 'completed'; }); });
    await openTour(page, null);
    assert.strictEqual(await tabOn(page), 'tab-standings');
  });
  check('tải lại trang vẫn ở tab Lịch & điểm; tab lạ thì tự chọn', {}, async (page) => {
    await openMatches(page);
    await page.reload();
    await page.waitForSelector('#page-tournament.active');
    assert.strictEqual(await tabOn(page), 'tab-matches');
    await page.evaluate(() => sessionStorage.setItem('amz_admin_tour', JSON.stringify({ tournamentId: 't1', eventId: 'e1', tab: 'constructor', open: true })));
    await page.reload();
    await page.waitForSelector('#page-tournament.active');
    assert.strictEqual(await tabOn(page), 'tab-matches');
  });
  check('chưa bốc thăm: hai tab mới dẫn về Sơ đồ', teamsData(4), async (page) => {
    for (const tab of ['matches', 'standings']) {
      await openTour(page, tab);
      await page.click('#tour-body ' + act('tab'));
      assert.strictEqual(await tabOn(page), 'tab-bracket');
    }
  });

  // ---- Lịch & điểm ----
  check('đổi sân: tự lưu đúng một ô, giờ máy khác vừa đặt còn nguyên', {}, async (page) => {
    await openMatches(page);
    await page.evaluate(() => { window.__store.matches.find((m) => m.id === 'm3').scheduled_time = '2026-12-27T09:00'; });
    await page.selectOption(court('m3'), '3');
    await waitStored(page, 'm3', 'court_number', 3);
    assert.strictEqual((await stored(page, 'm3')).scheduled_time, '2026-12-27T09:00');
    assert.deepStrictEqual((await writes(page, 'matches')).map((w) => w.data), [{ court_number: 3 }]);
    await page.selectOption(court('m3'), '');
    await waitStored(page, 'm3', 'court_number', null);
  });
  check('giải một ngày chỉ nhập giờ; xóa giờ thì lưu trống', {}, async (page) => {
    await openMatches(page);
    await page.fill(time('m3'), '08:30');
    await page.keyboard.press('Tab');
    await waitStored(page, 'm3', 'scheduled_time', '2026-12-27T08:30');
    await page.fill(time('m3'), '');
    await page.keyboard.press('Tab');
    await waitStored(page, 'm3', 'scheduled_time', null);
  });
  check('giải nhiều ngày hoặc trận ghi ngày khác: nhập cả ngày', withMatches({ m3: { scheduled_time: '2026-12-28T10:00' } }), async (page) => {
    await openMatches(page);
    assert.strictEqual(await page.getAttribute(time('m3'), 'type'), 'datetime-local');
    assert.strictEqual(await page.inputValue(time('m3')), '2026-12-28T10:00');
    assert.strictEqual(await page.getAttribute(time('m4'), 'type'), 'time');
    await page.fill(time('m3'), '2026-12-28T11:15');
    await page.keyboard.press('Enter');
    await waitStored(page, 'm3', 'scheduled_time', '2026-12-28T11:15');
  });
  check('giờ gõ dở: báo chưa lưu, giờ cũ còn nguyên', withMatches({ m3: { scheduled_time: '2026-12-27T08:00' } }), async (page) => {
    await openMatches(page);
    await page.focus(time('m3'));
    await page.keyboard.press('Delete');
    await page.focus(court('m4'));
    assert.match(await page.innerText(row('m3', '.mrow-note')), /Giờ chưa đủ, chưa lưu/);
    assert.strictEqual((await writes(page)).length, 0);
    assert.strictEqual((await stored(page, 'm3')).scheduled_time, '2026-12-27T08:00');
  });
  check('mất mạng khi đổi sân: ô giữ sân vừa chọn, báo chưa lưu; có mạng thì lưu lại được', {}, async (page) => {
    await openMatches(page);
    await page.evaluate(() => { window.__offline = true; });
    await page.selectOption(court('m3'), '5');
    await page.waitForFunction(() => /Chưa lưu được/.test(document.querySelector('.mrow[data-id="m3"] .mrow-note').textContent));
    assert.strictEqual(await page.evaluate(() => matches.find((m) => m.id === 'm3').court_number), null);
    await page.click('#tab-teams');
    await page.click('#tab-matches');
    assert.strictEqual(await page.inputValue(court('m3')), '5');
    assert.match(await page.innerText(row('m3', '.mrow-note')), /Chưa lưu được/);
    await page.evaluate(() => { window.__offline = false; });
    await page.click(row('m3', act('schedule-retry')));
    await waitStored(page, 'm3', 'court_number', 5);
    await page.waitForFunction(() => !document.querySelector('.mrow[data-id="m3"] .mrow-note').textContent.trim());
  });
  check('mạng chậm: báo đang lưu rồi báo kiểm tra mạng', {}, async (page) => {
    await openMatches(page);
    await page.evaluate(() => { window.__delay = 900; MatchesUI.slowMs = 300; });
    await page.selectOption(court('m3'), '5');
    assert.match(await page.innerText(row('m3', '.mrow-note')), /Đang lưu/);
    await page.waitForFunction(() => /kiểm tra mạng/.test(document.querySelector('.mrow[data-id="m3"] .mrow-note').textContent));
    await waitStored(page, 'm3', 'court_number', 5);
  });
  check('đang gõ điểm thì lịch trận khác lưu xong: không mất chữ, không mất con trỏ', {}, async (page) => {
    await openMatches(page);
    await page.evaluate(() => { window.__delay = 250; });
    await page.selectOption(court('m3'), '5');
    await page.focus('#ta-m4');
    await page.keyboard.type('1');
    await waitStored(page, 'm3', 'court_number', 5);
    await page.waitForTimeout(100);
    await page.keyboard.type('2');
    assert.strictEqual(await page.inputValue('#ta-m4'), '12');
  });
  const pickTime = (page) => page.evaluate(() => {
    const input = document.getElementById('time-m3');
    input.focus();
    input.value = input.type === 'time' ? '08:30' : '2026-12-27T08:30';
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  check('vừa chọn giờ thì màn hình vẽ lại: giờ vẫn được lưu', {}, async (page) => {
    await openMatches(page);
    await pickTime(page);
    await page.evaluate(() => renderRegistrations2());
    await page.waitForFunction(() => /T08:30$/.test(window.__store.matches.find((m) => m.id === 'm3').scheduled_time || ''));
    assert.strictEqual((await writes(page, 'matches')).length, 1);
  });
  check('vừa chọn giờ rồi đổi tab ngay: giờ vẫn được lưu', {}, async (page) => {
    await openMatches(page);
    await pickTime(page);
    await page.evaluate(() => document.getElementById('tab-bracket').click());
    await page.waitForFunction(() => /T08:30$/.test(window.__store.matches.find((m) => m.id === 'm3').scheduled_time || ''));
  });
  check('màn hình vẽ lại khi đang gõ điểm: gõ tiếp vẫn đúng số', {}, async (page) => {
    await openMatches(page);
    await page.focus('#ta-m4');
    await page.keyboard.type('1');
    await page.evaluate(() => renderRegistrations2());
    await page.keyboard.type('2');
    assert.strictEqual(await page.inputValue('#ta-m4'), '12');
  });
  check('trận đã bị máy khác xóa: báo và tải lại', {}, async (page) => {
    await openMatches(page);
    await page.evaluate(() => { window.__store.matches = window.__store.matches.filter((m) => m.id !== 'm3'); });
    await page.selectOption(court('m3'), '5');
    await page.waitForSelector(row('m3'), { state: 'detached' });
    assert.match(await toastText(page), /Dữ liệu đã đổi ở máy khác/);
  });
  const clash = { court_number: 1, scheduled_time: '2026-12-27T08:00' };
  check('trùng sân, trùng VĐV: cảnh báo hai dòng, đổi thì hết', withMatches({ m2: clash, m4: clash }), async (page) => {
    await openMatches(page);
    for (const id of ['m2', 'm4']) {
      assert.match(await page.innerText(row(id, '.mrow-note')), /Trùng sân 1 lúc 08:00/);
      assert.match(await page.innerText(row(id, '.mrow-note')), /VĐV có trận khác lúc 08:00/);
    }
    await page.selectOption(court('m4'), '2');
    await page.waitForFunction(() => !/Trùng sân/.test(document.querySelector('.mrow[data-id="m2"] .mrow-note').textContent));
    assert.match(await page.innerText(row('m2', '.mrow-note')), /VĐV có trận khác/);
  });
  check('trùng sân với nội dung khác và trận vòng loại cũng được báo', withMatches({ m3: clash }, { events: two.events }), async (page) => {
    await page.evaluate((c) => { matches.push(Object.assign({ id: 'k1', event_id: 'e2', round_type: 'final', team_a_id: null, team_b_id: null, status: 'scheduled' }, c)); }, clash);
    await openMatches(page);
    assert.match(await page.innerText(row('m3', '.mrow-note')), /Trùng sân 1/);
    await openMatches(page, 'e2');
    assert.match(await page.innerText(row('k1', '.mrow-note')), /Trùng sân 1/);
    assert.match(await page.innerText(row('k1')), /Chờ đội thắng/);
    assert.strictEqual(await page.locator(row('k1', '.score-input')).count(), 0);
    assert.strictEqual(await page.locator(court('k1')).count(), 1);
  });
  check('lọc trận theo trạng thái, nhớ theo nội dung', { data: { events: two.events } }, async (page) => {
    await openMatches(page);
    const count = () => page.locator('#tour-body .mrow').count();
    assert.strictEqual(await count(), 6);
    await page.click(act('match-filter', '[data-filter="done"]'));
    assert.strictEqual(await count(), 2);
    await page.click(act('match-filter', '[data-filter="pending"]'));
    assert.strictEqual(await count(), 4);
    assert.strictEqual(await page.getAttribute(act('match-filter', '[data-filter="pending"]'), 'aria-pressed'), 'true');
    await page.click(act('event', '[data-id="e2"]'));
    await page.click(act('event', '[data-id="e1"]'));
    assert.strictEqual(await count(), 4);
    await page.evaluate(() => { matches.forEach((m) => { m.status = 'completed'; }); renderRegistrations2(); });
    assert.match(await page.innerText('#tour-body'), /Không còn trận nào chưa đấu/);
  });
  check('tìm tên không dấu trong Lịch & điểm', {}, async (page) => {
    await openMatches(page);
    await page.fill('#match-search', 'nguyen van an');
    assert.strictEqual(await page.locator('.mrow.is-hit').count(), 3);
    assert.match(await page.textContent('#match-found'), /3 trận/);
  });
  check('nhập điểm ngay trên dòng', {}, async (page) => {
    await openMatches(page);
    await page.fill('#ta-m3', '11');
    await page.fill('#tb-m3', '6');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__store.matches.find((m) => m.id === 'm3').status === 'completed');
    await settle(page);
    assert.match(await page.innerText(row('m3')), /Đã xong/);
    assert.strictEqual(await page.locator(row('m3', '.win')).count(), 1);
    assert.strictEqual(await page.locator(row('m3', ':is(select, input)')).count(), 0);
    assert.match(await body(page), /3\/6 trận đã xong/);
    assert.strictEqual(await focused(page), 'm3');
  });
  check('Lịch & điểm: xong vòng bảng thì tạo được vòng loại', { data: { matches: done.matches } }, async (page) => {
    await openMatches(page);
    await page.click('#tour-body ' + act('make-knockout'));
    await settle(page);
    assert.match(await page.innerText('#tour-body'), /Bán kết[\s\S]*Chung kết/);
  });
  check('Lịch & điểm ở điện thoại: ô nhập từ 16px, nút đủ 44px', { ...phone, ...withMatches({ m3: clash }) }, async (page) => {
    await openMatches(page);
    const bad = await page.$$eval('#tour-body .mrow button, #tour-body .mrow input, #tour-body .mrow select', (els) => els
      .filter((e) => e.offsetHeight < 44 || e.offsetWidth < 44 || (e.tagName !== 'BUTTON' && parseFloat(window.getComputedStyle(e).fontSize) < 16)).map((e) => e.outerHTML.slice(0, 90)));
    assert.deepStrictEqual(bad, []);
    assert.ok(await noOverflow(page));
  });

  // ---- Xếp hạng ----
  const podium = (page) => page.$$eval('.podium li', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
  check('xếp hạng: hạng 1, 2 khi chung kết xong, thêm hạng 3', { data: { matches: done.matches.concat(last(['r0', 'r1'])) } }, async (page) => {
    await openTour(page, 'standings');
    assert.deepStrictEqual(await podium(page), ['Hạng 1 Lê Hoàng Cường - Phạm Minh Đức', 'Hạng 2 Nguyễn Văn An - Trần Thị Bình']);
    await page.evaluate((m) => { matches.push(m); renderRegistrations2(); }, Object.assign(last(['r2', 'r3']), { id: 't', round_type: 'third_place' }));
    assert.match((await podium(page))[2], /^Hạng 3 Bùi Thanh Hà/);
    const order = await page.$$eval('.group-table tbody tr', (els) => els.map((e) => e.dataset.id));
    await openTour(page, 'bracket');
    await page.click(act('part', '[data-part="groups"]'));
    assert.deepStrictEqual(await page.$$eval('.group-table tbody tr', (els) => els.map((e) => e.dataset.id)), order);
  });
  check('xếp hạng: chung kết chưa xong thì chưa có hạng', {}, async (page) => {
    await openTour(page, 'standings');
    assert.deepStrictEqual(await podium(page), []);
    assert.match(await page.innerText('#tour-body'), /Hạng chung cuộc hiện khi chung kết xong/);
    assert.match(await page.innerText('.group-table'), /Phong độ TB/i);
  });
  check('xếp hạng vòng tròn: ba đội đầu, không ghi Đi tiếp', { data: { matches: done.matches, events: [Object.assign({}, sampleData().events[0], { format: 'round_robin' })] } }, async (page) => {
    await openTour(page, 'standings');
    assert.strictEqual((await podium(page)).length, 3);
    assert.doesNotMatch(await page.innerText('#tour-body'), /Đi tiếp/);
  });
  check('xếp hạng loại trực tiếp chưa có kết quả: có lời giải thích, không có bảng', ko8(), async (page) => {
    await koPage(page);
    await openTour(page, 'standings');
    assert.strictEqual(await page.locator('.group-table').count(), 0);
    assert.match(await page.innerText('#tour-body'), /Hạng chung cuộc hiện khi chung kết xong/);
  });

  // ---- Gỡ trang cũ ----
  check('menu chỉ còn Giải đấu và Nhập điểm cho phần giải', {}, async (page) => {
    for (const pg of ['registrations', 'schedule', 'standings']) assert.strictEqual(await page.locator(`[data-page="${pg}"], #page-${pg}`).count(), 0, pg);
    const items = await page.$$eval('.sidebar > *', (els) => { const i = els.findIndex((e) => e.textContent.trim() === 'Giải đấu' && e.classList.contains('nav-group-title')); const rest = els.slice(i + 1); return rest.slice(0, rest.findIndex((e) => e.classList.contains('nav-group-title'))).map((e) => e.textContent.trim()); });
    assert.deepStrictEqual(items, ['Giải đấu', 'Nhập điểm']);
  });
  const orphan = sampleData();
  Object.assign(orphan.web_registrations[0], { event_id: 'mất', event_name: 'Đôi cũ ' + EVIL });
  orphan.registrations.push({ id: 'lost', event_id: 'mất', player_1_id: 'p0', status: 'pending', payment_status: 'pending' });
  check('đơn và đăng ký của nội dung đã xóa: xử lý ở trang Giải đấu', { data: { web_registrations: orphan.web_registrations, registrations: orphan.registrations } }, async (page) => {
    await page.evaluate(() => goPage('tournaments'));
    const box = page.locator('#tour-orphans');
    assert.match(await box.innerText(), /Đơn mẫu 1[\s\S]*Đôi cũ/);
    assert.strictEqual(await page.evaluate(() => window.__hacked), undefined);
    await box.locator(act('web-reject')).click();
    await box.locator(act('reg-delete')).click();
    await page.waitForFunction(() => !document.getElementById('tour-orphans').textContent.trim());
    assert.match(await page.innerText('.tour-card'), /2 đơn chờ duyệt/);
  });
  check('Hôm nay: mỗi việc mở đúng nội dung có việc đó', { data: { events: two.events, registrations: sampleData().registrations.concat([0, 1, 2].map((i) => ({ id: 'x' + i, event_id: 'e2', player_1_id: 'p' + i, status: 'pending', payment_status: 'pending' }))) } }, async (page) => {
    const see = async (label) => {
      await page.evaluate(() => goPage('dashboard'));
      await page.locator('.todo-list li', { hasText: label }).getByRole('button').click();
      return [await tabOn(page), await page.getAttribute('.tour-chip[aria-pressed="true"]', 'data-id')];
    };
    assert.deepStrictEqual(await see('đơn từ website'), ['tab-teams', 'e1']);
    assert.deepStrictEqual(await see('đăng ký chờ duyệt'), ['tab-teams', 'e2']);
    assert.deepStrictEqual(await see('chưa thanh toán'), ['tab-teams', 'e2']);
  });
  check('đăng ký của nội dung đã xóa mà còn vướng trận cũ: từ chối hoặc chuyển nội dung được', { data: { registrations: orphan.registrations.concat({ id: 'lost2', event_id: 'mất', player_1_id: 'p1', status: 'confirmed', payment_status: 'pending' }), matches: sampleData().matches.concat({ id: 'mx', event_id: 'mất', team_a_id: 'lost', team_b_id: 'lost2', status: 'scheduled' }) } }, async (page) => {
    await page.evaluate(() => goPage('tournaments'));
    await page.click('#tour-orphans ' + act('reg-reject', '[data-id="lost"]'));
    await page.waitForFunction(() => window.__store.registrations.find((r) => r.id === 'lost').status === 'rejected');
    await settle(page);
    await page.click('#tour-orphans ' + act('reg-edit', '[data-id="lost2"]'));
    await page.selectOption('#r2-tournament', 't1');
    await page.selectOption('#r2-event', 'e1');
    assert.strictEqual(await page.inputValue('#r2-p1'), 'p1');
  });
  check('Hôm nay: Tiếp mở nội dung còn việc, không phải nội dung đã xong', { data: { events: two.events } }, async (page) => {
    await page.evaluate(() => { matches.forEach((m) => { m.scheduled_time = '2026-12-27T08:00'; m.status = 'completed'; }); matches.push({ id: 'f1', event_id: 'e1', round_type: 'final', team_a_id: 'r0', team_b_id: 'r1', status: 'completed', winner_id: 'r0' }, { id: 'k1', event_id: 'e2', round_type: 'final', team_a_id: 'r0', team_b_id: 'r1', status: 'scheduled' }); goStep(2); });
    assert.strictEqual(await tabOn(page), 'tab-matches');
    assert.strictEqual(await page.evaluate(() => TourUI.state.eventId), 'e2');
  });
  check('Sửa và xóa giải nằm trong một nút, bấm ra ngoài hoặc Esc thì đóng', {}, async (page) => {
    await openTour(page);
    const remove = page.locator(act('delete-tournament')), menu = page.locator('.tour-band .tour-menu summary');
    assert.ok(!await remove.isVisible());
    await menu.click();
    assert.ok(await remove.isVisible());
    await page.keyboard.press('Escape');
    assert.ok(!await remove.isVisible());
    await menu.click();
    await page.click('#tour-body');
    assert.ok(!await remove.isVisible());
  });
  check('Lịch: trận chưa đấu đứng trước trận đã xong', {}, async (page) => {
    await openTour(page, 'matches');
    const states = await page.$$eval('#tour-body .tour-block', (all) => all.map((s) => [...s.querySelectorAll('.mrow')].map((r) => r.classList.contains('done'))));
    assert.ok(states.flat().includes(true) && states.flat().includes(false));
    states.forEach((s) => assert.deepStrictEqual(s, s.slice().sort()));
  });
  check('Hôm nay: Tiếp mở đúng tab theo tình trạng giải', {}, async (page) => {
    const next = async () => {
      await page.evaluate(() => goPage('dashboard'));
      await page.locator('#today-panel').getByRole('button', { name: /^(Tiếp:|Xem xếp hạng)/ }).click();
      return tabOn(page);
    };
    assert.strictEqual(await next(), 'tab-matches');
    await page.evaluate(() => { matches.forEach((m) => { m.status = 'completed'; m.scheduled_time = '2026-12-27T08:00'; }); matches.push({ id: 'f', event_id: 'e1', round_type: 'final', status: 'completed', team_a_id: 'r0', team_b_id: 'r1', winner_id: 'r0' }); });
    assert.strictEqual(await next(), 'tab-standings');
  });
  check('Điểm phong độ toàn CLB nằm ở trang Vận động viên', {}, async (page) => {
    await page.evaluate(() => goPage('players'));
    assert.strictEqual(await page.isVisible('#elo-table'), false);
    await page.click('#page-players summary');
    assert.strictEqual(await page.locator('#elo-table tr').count(), 8);
    assert.match(await page.innerText('#elo-table tr:first-child'), /Hồ Ngọc Khánh/);
  });
  check('đi trọn từ tạo giải đến xếp hạng, không rời trang giải', { data: { tournaments: [], events: [], registrations: [], groups: [], matches: [], web_registrations: [] } }, async (page) => {
    await page.evaluate(() => openTournamentWizard());
    await page.fill('#wiz-name', 'Giải trọn');
    await page.fill('#wiz-start_date', '2026-12-30');
    await page.click(act('wiz-next'));
    await page.click(act('wiz-add', '[data-type="mens_singles"]'));
    await page.click(act('wiz-next'));
    await page.locator('#modal-wizard input[type="radio"][value="knockout"]').check();
    await page.click(act('wiz-save'));
    await page.waitForSelector('#page-tournament.active');
    for (const name of ['Nguyễn Văn An', 'Trần Thị Bình', 'Lê Hoàng Cường', 'Phạm Minh Đức']) {
      await page.click(act('team-add'));
      await page.fill('#team-q-0', name);
      await page.click('.pick-option:not(:disabled)');
      await page.click('#team-save');
      await page.waitForSelector('#modal-team', { state: 'hidden' });
    }
    await page.click('#tab-bracket');
    await page.click(act('draw'));
    await confirmDraw(page);
    await page.click('#tab-matches');
    const first = await page.getAttribute('.mrow.ready', 'data-id');
    await page.selectOption(court(first), '2');
    await page.fill(time(first), '07:30');
    await page.keyboard.press('Tab');
    await waitStored(page, first, 'scheduled_time', '2026-12-30T07:30');
    for (let i = 0; i < 4; i++) {
      const id = await page.getAttribute('.mrow.ready', 'data-id');
      await page.fill('#ta-' + id, '11');
      await page.fill('#tb-' + id, String(i));
      await page.click(row(id, act('row-score')));
      await page.waitForSelector('#tour-body .mrow.done[data-id="' + id + '"]');
      await settle(page);
    }
    await page.click('#tab-standings');
    assert.strictEqual((await podium(page)).length, 3);
    assert.ok(await page.isVisible('#page-tournament'));
  });

  check('xếp hạng ở 375px: tên đội không bị bóp từng chữ', phone, async (page) => {
    await openTour(page, 'standings');
    const widths = await page.$$eval('.group-table tbody td:nth-child(2)', (els) => els.map((e) => e.offsetWidth));
    assert.ok(widths.length && widths.every((w) => w >= 120), String(widths));
    assert.ok(await noOverflow(page));
  });
  for (const width of [375, 1280]) {
    check('giải nhiều ngày: ô ngày giờ đủ rộng ở ' + width + 'px', { width, ...withMatches({ m3: { scheduled_time: '2027-01-10T08:30' } }) }, async (page) => {
      await openMatches(page);
      const time = await page.$eval('#time-m3', (e) => [e.type, e.offsetWidth]);
      assert.strictEqual(time[0], 'datetime-local');
      assert.ok(time[1] >= 215, String(time));
      assert.ok(await noOverflow(page));
    });
  }
  check('tệp trang giải không tải được: hiện thông báo', { drawCoreStatus: 401 }, async (page) => {
    assert.ok(page.dialogs.some((m) => /Hãy tải lại trang/.test(m)));
  });

  const PARALLEL = 8;
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (tests.length) await run(tests.shift()); }));
  await closeBrowser();
  console.log(`\n${passCount} passed, ${failCount} failed`);
  process.exit(failCount ? 1 : 0);
})();
