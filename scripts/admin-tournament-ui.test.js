#!/usr/bin/env node
// Browser tests for the tournament page of admin.html against an in-memory Firebase stand-in.
// Usage: node scripts/admin-tournament-ui.test.js

/* global window, document, innerWidth, goPage, matches, registrations, events, openTournamentPage, openTournamentWizard, openEventModal, saveEvent, closeModal, openReg2Modal, renderRegistrations2, sessionStorage, loadAll */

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
    assert.strictEqual(await page.getAttribute('#tab-bracket', 'aria-selected'), 'true');
  });
  check('giải đang nhớ đã bị xóa: về danh sách giải, không lỗi', {}, async (page) => {
    await page.evaluate(() => sessionStorage.setItem('amz_admin_tour', JSON.stringify({ tournamentId: 'mất', eventId: 'x', tab: 'teams', open: true })));
    await page.reload();
    await page.waitForSelector('#page-tournaments.active');
  });
  check('Lịch, Nhập điểm, Xếp hạng mở đúng giải và nội dung', { data: { events: two.events } }, async (page) => {
    for (const pg of ['schedule', 'scores', 'standings']) {
      await page.evaluate((p) => { goPage(p); const t = document.getElementById(p + '-tournament'); t.value = 't1'; t.dispatchEvent(new window.Event('change')); const e = document.getElementById(p + '-event'); e.value = 'e2'; e.dispatchEvent(new window.Event('change')); }, pg);
      await openTour(page, 'teams', 'e1');
      await page.click(act('go', `[data-to="${pg}"]`));
      await page.waitForFunction((p) => document.getElementById(p + '-event').value === 'e1', pg);
    }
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
    for (const tab of ['teams', 'bracket']) { await openTour(page, tab); assert.ok(await noOverflow(page), tab); }
  });
  check('vùng chạm từ 44px ở điện thoại', phone, async (page) => {
    for (const tab of ['teams', 'bracket']) {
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
    assert.match(await page.innerText('#tour-teams'), /Đặng Thị Mỹ \/ Lý Hải/);
    assert.strictEqual(await page.isVisible('#modal-team'), false);
  });
  check('VĐV đã có đội trong nội dung: không chọn được, nêu tên đội', freeData, async (page) => {
    await openAdd(page);
    await page.fill('#team-q-0', 'nguyen van an');
    const option = page.locator('#modal-team .pick-option').first();
    assert.ok(await option.isDisabled());
    assert.match(await option.innerText(), /Đã có trong đội Nguyễn Văn An \/ Trần Thị Bình/);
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
    for (const tab of ['teams', 'bracket']) await openTour(page, tab);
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
    assert.strictEqual(await page.locator('#draw-advance').count(), 0, 'một bảng luôn lấy 4 đội');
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
    assert.match(await body(page), /Chờ đội thắng/);
    assert.match(await body(page), /Chờ đội thua bán kết/);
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
  check('các bước trên trang Lịch dẫn về đúng tab của giải', {}, async (page) => {
    await page.evaluate(() => goPage('schedule'));
    await page.waitForSelector('#schedule-container .schedule-match');
    const steps = page.locator('#page-schedule .tour-step');
    assert.deepStrictEqual(await steps.evaluateAll((els) => els.map((e) => e.lastChild.textContent)), ['Đội', 'Sơ đồ', 'Xếp lịch', 'Nhập điểm', 'Xếp hạng']);
    await steps.nth(1).click();
    await page.waitForSelector('#page-tournament.active');
    assert.strictEqual(await page.getAttribute('#tab-bracket', 'aria-selected'), 'true');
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

  check('tệp trang giải không tải được: hiện thông báo', { drawCoreStatus: 401 }, async (page) => {
    assert.ok(page.dialogs.some((m) => /Hãy tải lại trang/.test(m)));
  });

  const PARALLEL = 8;
  await Promise.all(Array.from({ length: PARALLEL }, async () => { while (tests.length) await run(tests.shift()); }));
  await closeBrowser();
  console.log(`\n${passCount} passed, ${failCount} failed`);
  process.exit(failCount ? 1 : 0);
})();
