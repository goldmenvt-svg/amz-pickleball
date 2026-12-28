// Trang trọng tài trên trình duyệt thật, máy chủ Firestore giả. Không gọi máy chủ thật.
/* global window, document, navigator, localStorage, innerWidth */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const core = require('../js/referee-core.js');

const ROOT = path.join(__dirname, '..');
const CODE = 'abcdefghijklmnopqrstuvwxyz';
const MATCHES = {
  m1: { event: 'Đôi nam 3.6', place: 'Bảng A', court: 3, time: '2030-01-05T10:30', number: 1, team_a_id: 'ta', team_b_id: 'tb', names_a: ['An', 'Bình'], names_b: ['Cường', 'Đức'], done: false },
  m2: { event: 'Đơn nữ', place: 'Bán kết', court: 4, time: null, number: null, team_a_id: 'tc', team_b_id: 'td', names_a: ['Hà'], names_b: ['Lan'], done: false },
  m3: { event: 'Đôi nam 3.6', place: 'Bảng A', court: 3, time: null, number: 2, team_a_id: 'ta', team_b_id: 'te', names_a: ['An', 'Bình'], names_b: ['Giang', 'Khoa'], done: true },
};
const act = (name, extra = '') => `[data-act="${name}"]${extra}`;
const tests = [];
const only = process.argv[2];
const check = (name, fn, width = 375) => { if (!only || name.includes(only)) tests.push({ name, fn, width }); };

async function open(browser, width) {
  const context = await browser.newContext({ viewport: { width, height: 812 }, hasTouch: true, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const server = { online: true, loseReply: false, boards: { [CODE]: { name: 'Giải mẫu', date: '05/01/2030', matches: MATCHES } }, sheets: {}, posts: 0 };
  const errors = [], dialogs = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === 'amz.test') {
      const file = path.join(ROOT, url.pathname);
      if (!/^\/(trong-tai\.html|js\/referee(-core)?\.js)$/.test(url.pathname)) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ contentType: url.pathname.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8', body: fs.readFileSync(file, 'utf8') });
    }
    if (url.hostname !== 'firestore.googleapis.com') return route.abort();
    if (!server.online) return route.abort('internetdisconnected');
    const parts = url.pathname.split('/documents/')[1].split('/');
    const reply = (doc) => (doc ? route.fulfill({ json: { fields: core.refToFirestore(doc).mapValue.fields } }) : route.fulfill({ status: 404, json: {} }));
    if (req.method() === 'GET') return reply((parts[0] === 'referee_boards' ? server.boards : server.sheets)[parts[1]]);
    const id = url.searchParams.get('documentId'), sheet = core.refFromFirestore({ mapValue: { fields: req.postDataJSON().fields } });
    server.posts++;
    const board = server.boards[sheet.code];
    if (server.sheets[id] || !board || !board.matches[sheet.match_id]) return route.fulfill({ status: 403, json: {} });
    server.sheets[id] = sheet;
    if (server.loseReply) { server.loseReply = false; return route.abort('connectionreset'); }
    return reply(sheet);
  });
  await page.goto('http://amz.test/trong-tai.html#' + CODE);
  await page.waitForSelector('h1');
  return { page, server, errors, dialogs, context };
}
const start = async (page) => { await page.fill('#ref-name', 'Trọng tài mẫu'); await page.click(act('name')); await page.waitForSelector('.match'); };
const points = async (page, a, b) => {
  for (let i = 0; i < Math.max(a, b); i++) {
    if (i < b) await page.click(act('point', '[data-side="b"][data-by="1"]'));
    if (i < a) await page.click(act('point', '[data-side="a"][data-by="1"]'));
  }
};
const toScore = async (page, id = 'm1') => {
  await page.click(act('match', `[data-id="${id}"]`));
  await page.click(act('setup-done'));
  if (id === 'm1') {
    await page.click(act('first', '[data-side="a"][data-index="1"]'));
    await page.click(act('first', '[data-side="b"][data-index="0"]'));
    await page.click(act('place-done'));
  }
};
const sign = async (page) => {
  const box = await page.locator('#ref-sign').boundingBox();
  await page.mouse.move(box.x + 30, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + 110, { steps: 6 });
  await page.mouse.up();
};
const sent = (page) => page.waitForFunction(() => /Đã gửi, chờ/.test(document.body.innerText));
const text = (page) => page.innerText('#app');

check('trận 1 game: chấm, ký, gửi đủ thông tin', async ({ page, server, dialogs }) => {
  await start(page);
  assert.ok(!/Giang/.test(await text(page)), 'trận đã có kết quả không hiện');
  await toScore(page);
  assert.match(await text(page), /1\s*Bình\s*2\s*An/, 'ô 1 đứng trước');
  assert.strictEqual(await page.locator(act('game-done')).count(), 0, 'chưa đủ điểm thì chưa có nút kết thúc');
  await points(page, 6, 4);
  assert.match(await text(page), /đổi sân/);
  await page.click(act('tick', '[data-field="to_a"][data-n="1"]'));
  await points(page, 5, 3);
  assert.ok(await page.isDisabled(act('point', '[data-side="a"][data-by="1"]')), 'đủ điểm thì không cộng thêm');
  await page.click(act('game-done'));
  await page.click(act('to-sign'));
  await sign(page);
  await page.click(act('submit'));
  await sent(page);
  assert.match(dialogs.pop(), /đánh 1 game\. An - Bình thắng 11–7\. Lưu\?/);
  const [sheet] = Object.values(server.sheets);
  assert.deepStrictEqual(core.refSheetResult(sheet), { ok: true, a: 11, b: 7, games: [{ a: 11, b: 7 }] });
  assert.deepStrictEqual([sheet.match_id, sheet.team_a_id, sheet.team_b_id, sheet.referee, sheet.status, sheet.games[0].first_a, sheet.games[0].first_b, sheet.games[0].to_a], ['m1', 'ta', 'tb', 'Trọng tài mẫu', 'new', 1, 0, 1]);
  assert.ok(core.refSafeSignature(sheet.signature) && sheet.signature.length < 60000);
  assert.strictEqual(await page.locator(act('match', '[data-id="m1"]')).count(), 0, 'trận vừa gửi không còn trong danh sách');
});
const duties = (server) => Object.assign(server.boards[CODE], { referees: ['Trọng tài A', 'Trọng tài B'], matches: { m1: { ...MATCHES.m1, referee: 'Trọng tài A' }, m2: { ...MATCHES.m2, referee: null }, m3: { ...MATCHES.m3, done: false, referee: 'Trọng tài B' } } });
const claim = async (page, server) => { duties(server); await page.reload(); await page.waitForSelector(act('claim')); };
check('đã giao việc: chạm tên mình, chỉ thấy trận của mình, phiếu ghi đúng tên', async ({ page, server }) => {
  await claim(page, server);
  assert.strictEqual(await page.locator('#ref-name').count(), 0, 'không phải gõ tên');
  assert.ok(await page.$$eval('[data-act="claim"]', (els) => els.every((e) => e.offsetHeight >= 44)));
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'claim.png') });
  await page.click(act('claim', '[data-index="0"]'));
  assert.match(await text(page), /Bạn phụ trách[\s\S]*Bảng A/);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'mine.png') });
  assert.deepStrictEqual(await page.$$eval('[data-act="match"]', (els) => els.map((e) => e.dataset.id)), ['m1']);
  await toScore(page);
  await points(page, 11, 0);
  await page.click(act('game-done'));
  await page.click(act('to-sign'));
  await sign(page);
  await page.click(act('submit'));
  await sent(page);
  assert.strictEqual(Object.values(server.sheets)[0].referee, 'Trọng tài A');
  assert.match(await text(page), /đã chấm xong/);
});
const wait = (page, minutes) => page.evaluate((n) => { const real = Date.now(); Date.now = () => real + n * 60000; }, minutes);
const sheetOf = (server) => Object.values(server.sheets)[0];
const shot = (page, name) => (process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, name + '.png'), fullPage: true }) : null);

check('chấn thương: nghỉ y tế 15 phút, mỗi VĐV một lần, rồi không đánh tiếp được', async ({ page, server, dialogs }) => {
  await start(page);
  await toScore(page);
  await points(page, 8, 5);
  await page.click(act('incident'));
  await shot(page, 'incident');
  await page.click(act('medical'));
  await page.click(act('patient', '[data-side="a"][data-index="0"]'));
  assert.match(await text(page), /15:00/);
  await page.click(act('clock-start'));
  await wait(page, 5);
  await page.waitForFunction(() => /^(10:00|9:5\d)$/.test(document.getElementById('ref-clock').textContent));
  await shot(page, 'medical');
  await wait(page, 11);
  await page.waitForFunction(() => /Hết giờ/.test(document.getElementById('app').innerText));
  await page.click(act('resume'));
  assert.match(await text(page), /Kết thúc|Hoàn tác/, 'trở lại bảng điểm');
  await page.click(act('incident'));
  await page.click(act('medical'));
  assert.ok(await page.isDisabled(act('patient', '[data-side="a"][data-index="0"]')), 'mỗi VĐV chỉ một lần mỗi trận');
  await page.click(act('incident-back'));
  await page.click(act('retire'));
  assert.ok(await page.isDisabled(act('incident-done')));
  await page.click(act('loser', '[data-side="a"]'));
  assert.match(await text(page), /đánh tiếp một mình/);
  await page.click(act('best-of', '[data-n="1"]'));
  assert.match(await text(page), /Cường - Đức thắng 11–8/);
  await shot(page, 'retire');
  await page.click(act('incident-done'));
  await page.click(act('submit'));
  await sent(page);
  assert.match(dialogs.pop(), /An - Bình không đánh tiếp được\. Cường - Đức thắng 11–8\. Lưu\?/);
  const sheet = sheetOf(server), result = core.refSheetResult(sheet);
  assert.deepStrictEqual([sheet.incident, sheet.medical, result.a, result.b, result.rated], [{ type: 'retired', team: 'a', best_of: 1 }, ['An'], 8, 11, true]);
});

check('người còn lại đánh tiếp một mình: điểm giữ nguyên; quay lại từ bước ký không mất điểm', async ({ page }) => {
  await start(page);
  await toScore(page);
  await points(page, 3, 2);
  await page.click(act('incident'));
  await page.click(act('retire'));
  await page.click(act('loser', '[data-side="b"]'));
  await page.click(act('best-of', '[data-n="3"]'));
  await page.click(act('incident-done'));
  await page.click(act('back-end'));
  await page.reload();
  await page.click(act('incident-back'));
  await page.click(act('resume'));
  assert.deepStrictEqual(await page.evaluate(() => { const c = JSON.parse(localStorage.getItem(Object.keys(localStorage)[0])).draft; return [c.current.a, c.current.b, c.games.length, c.incident || null, c.step]; }), [3, 2, 0, null, 'score']);
});

check('giữa hai game: game đã xong không bị tính hai lần', async ({ page, server }) => {
  await start(page);
  await toScore(page);
  await points(page, 11, 4);
  await page.click(act('game-done'));
  await page.click(act('incident'));
  await page.click(act('retire'));
  await page.click(act('loser', '[data-side="a"]'));
  assert.strictEqual(await page.locator(act('best-of')).count(), 0, 'đã qua game 1 thì là trận 3 game');
  await page.click(act('incident-done'));
  await page.click(act('submit'));
  await sent(page);
  assert.deepStrictEqual(sheetOf(server).games.map((x) => [x.a, x.b]), [[11, 4]]);
  assert.deepStrictEqual(core.refSheetResult(sheetOf(server)).games, [{ a: 11, b: 4 }, { a: 0, b: 11 }, { a: 0, b: 11 }]);
});

check('vắng mặt: trễ 10 phút mất game 1, đội tới thì đánh game 2; trễ 15 phút mất trận', async ({ page, server, dialogs }) => {
  await start(page);
  await page.click(act('match', '[data-id="m1"]'));
  await page.click(act('incident'));
  assert.ok(await page.isDisabled(act('medical')) && await page.isDisabled(act('retire')), 'chưa vào trận');
  await page.click(act('no-show'));
  await page.click(act('loser', '[data-side="b"]'));
  await page.click(act('best-of', '[data-n="3"]'));
  await page.click(act('clock-start'));
  await wait(page, 4);
  await page.click(act('late-match'));
  assert.match(dialogs.pop(), /mới chờ 4 phút.*15 phút/i, 'chưa đủ giờ thì hỏi lại');
  await page.click(act('back-end'));
  await wait(page, 7);
  await page.click(act('late-game'));
  assert.strictEqual(dialogs.length, 0);
  assert.match(await text(page), /Đã xử thua game 1/);
  await shot(page, 'late');
  await wait(page, 5);
  await page.click(act('late-match'));
  assert.strictEqual(dialogs.length, 0);
  await page.click(act('submit'));
  await sent(page);
  assert.match(dialogs.pop(), /Cường - Đức vắng mặt\. An - Bình thắng 2–0/);
  const result = core.refSheetResult(sheetOf(server));
  assert.deepStrictEqual([result.a, result.b, result.rated, sheetOf(server).medical], [2, 0, false, undefined]);
});

check('vắng mặt rồi tới kịp: vào game 2 với game 1 thua 0–11', async ({ page }) => {
  await start(page);
  await page.click(act('match', '[data-id="m2"]'));
  await page.click(act('incident'));
  await page.click(act('no-show'));
  await page.click(act('loser', '[data-side="a"]'));
  await page.click(act('best-of', '[data-n="3"]'));
  await page.click(act('clock-start'));
  await wait(page, 11);
  await page.click(act('late-game'));
  await page.click(act('arrived'));
  assert.match(await text(page), /Game 2/);
  assert.match(await text(page), /0–11/);
});

check('chỉ nhận trận của bảng mình: không có lối sang bảng khác, đổi phân công là danh sách đổi theo', async ({ page, server }) => {
  await claim(page, server);
  await page.click(act('claim', '[data-index="0"]'));
  assert.strictEqual(await page.locator(act('others')).count(), 0);
  assert.doesNotMatch(await text(page), /Trọng tài B/);
  server.boards[CODE].matches.m2.referee = 'Trọng tài A';
  server.boards[CODE].matches.m1.referee = 'Trọng tài B';
  await page.click(act('reload'));
  await page.waitForSelector(act('match', '[data-id="m2"]'));
  assert.deepStrictEqual(await page.$$eval('[data-act="match"]', (els) => els.map((e) => e.dataset.id)), ['m2']);
});
check('không có tên trong danh sách thì không vào được, kể cả máy cũ từng gõ tên', async ({ page, server }) => {
  await start(page);
  await claim(page, server);
  assert.strictEqual(await page.locator(act('guest')).count(), 0);
  assert.strictEqual(await page.locator('#ref-name').count(), 0);
  assert.match(await text(page), /Không thấy tên mình\? Hãy báo ban tổ chức/);
  assert.strictEqual(await page.locator(act('match')).count(), 0);
});
const openOwn = async (page, name) => { await page.goto('about:blank'); await page.goto('http://amz.test/trong-tai.html#' + CODE + '/' + core.refNameKey(name)); await page.waitForSelector('h1'); };
check('mã riêng: quét là vào thẳng trận của mình, không chọn hay đổi tên được', async ({ page, server }) => {
  duties(server);
  await openOwn(page, 'Trọng tài B');
  assert.match(await text(page), /Chào Trọng tài B/);
  assert.strictEqual(await page.locator(act('claim')).count() + await page.locator(act('rename')).count(), 0);
  assert.deepStrictEqual(await page.$$eval('[data-act="match"]', (els) => els.map((e) => e.dataset.id)), ['m3']);
  await openOwn(page, 'Trọng tài A');
  assert.match(await text(page), /Chào Trọng tài A/, 'máy đã dùng tên khác vẫn theo mã vừa quét');
});
check('mã riêng của người đã bị bỏ khỏi danh sách thì không vào được', async ({ page, server }) => {
  duties(server);
  await openOwn(page, 'Trọng tài C');
  assert.match(await text(page), /không còn trong danh sách/);
  assert.strictEqual(await page.locator(act('claim')).count() + await page.locator(act('match')).count(), 0);
});
// Ghi lại tiếng, rung, lời đọc thay cho loa thật.
const listen = (page, voices = ['vi-VN']) => page.evaluate((langs) => {
  window.heard = { tones: 0, buzz: [], said: [] };
  const node = () => ({ connect: (x) => x, frequency: {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, start() { window.heard.tones++; }, stop() {} });
  window.AudioContext = function() { return { state: 'running', currentTime: 0, destination: {}, createOscillator: node, createGain: node, resume() {} }; };
  navigator.vibrate = (p) => window.heard.buzz.push(p);
  window.SpeechSynthesisUtterance = function(t) { this.text = t; };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speaking: false, cancel() {}, getVoices: () => langs.map((lang) => ({ lang })), speak(u) { window.heard.said.push([u.text, u.lang]); } } });
}, voices);
const heard = (page) => page.evaluate(() => window.heard);

check('mỗi lần bấm điểm có tiếng và rung; đến lúc đổi sân thì đọc tiếng Việt đúng một lần', async ({ page }) => {
  await start(page);
  await listen(page);
  await toScore(page);
  await points(page, 5, 5);
  let h = await heard(page);
  assert.strictEqual(h.tones, 10);
  assert.strictEqual(h.buzz.length, 10);
  assert.deepStrictEqual(h.said, []);
  await points(page, 1, 0);
  h = await heard(page);
  assert.ok(h.tones > 11, 'đổi sân có thêm chuông');
  assert.ok(Array.isArray(h.buzz[10]), 'đổi sân rung nhiều nhịp');
  assert.strictEqual(h.said.length, 1);
  assert.match(h.said[0][0], /đổi sân/i);
  assert.strictEqual(h.said[0][1], 'vi-VN');
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'swap.png') });
  await points(page, 0, 1);
  assert.strictEqual((await heard(page)).said.length, 1, '6–6 không đọc lại');
  await page.click(act('point', '[data-side="b"][data-by="-1"]'));
  assert.strictEqual((await heard(page)).buzz.length, 13, 'bớt điểm cũng rung');
});
check('tắt âm thanh: không tiếng, không đọc, vẫn rung; mở lại trang vẫn tắt', async ({ page }) => {
  await start(page);
  await listen(page);
  await toScore(page);
  await page.click(act('sound'));
  await points(page, 6, 0);
  const h = await heard(page);
  assert.deepStrictEqual([h.tones, h.said.length, h.buzz.length], [0, 0, 6]);
  await page.reload();
  await page.waitForSelector(act('sound'));
  assert.strictEqual(await page.getAttribute(act('sound'), 'aria-pressed'), 'false');
});
check('máy không có giọng Việt hoặc không có loa: vẫn chấm được, không đọc giọng nước ngoài', async ({ page }) => {
  await start(page);
  await listen(page, ['en-US']);
  await toScore(page);
  await points(page, 6, 0);
  assert.deepStrictEqual((await heard(page)).said, []);
  await page.evaluate(() => { window.AudioContext = function() { throw new Error('no audio'); }; });
  await page.reload();
  await page.evaluate(() => { window.AudioContext = function() { throw new Error('no audio'); }; });
  await page.click(act('point', '[data-side="a"][data-by="1"]'));
  assert.match(await text(page), /7/);
});
check('trận 3 game: 1–1 thì phải đánh game 3, tỷ số là số game thắng', async ({ page, server, dialogs }) => {
  await start(page);
  await toScore(page);
  await points(page, 11, 9);
  await page.click(act('game-done'));
  await page.click(act('next-game'));
  await page.click(act('place-done'));
  await points(page, 2, 11);
  await page.click(act('game-done'));
  assert.strictEqual(await page.locator(act('to-sign')).count(), 0);
  await page.click(act('next-game'));
  await page.click(act('place-done'));
  await points(page, 10, 10);
  await points(page, 2, 0);
  await page.click(act('game-done'));
  assert.strictEqual(await page.locator(act('next-game')).count(), 0);
  await page.click(act('to-sign'));
  await page.click(act('submit'));
  await sent(page);
  assert.match(dialogs.pop(), /thắng 2–1 \(11–9, 2–11, 12–10\)/);
  const [sheet] = Object.values(server.sheets);
  assert.deepStrictEqual([core.refSheetResult(sheet).a, core.refSheetResult(sheet).b, sheet.signature], [2, 1, null]);
});
check('đánh đơn: không hỏi ô 1, ô 2', async ({ page }) => {
  await start(page);
  await toScore(page, 'm2');
  assert.strictEqual(await page.locator('.points').count(), 2);
});
check('trận tiếp theo của sân lên đầu, máy nhớ sân và điểm chạm', async ({ page, server }) => {
  server.boards[CODE] = JSON.parse(JSON.stringify(server.boards[CODE]));
  Object.assign(server.boards[CODE].matches, { m4: { ...MATCHES.m1, time: '2030-01-05T09:00', names_a: ['Phúc', 'Tài'] } });
  await page.reload();
  await start(page);
  await page.click(act('court', '[data-court="3"]'));
  assert.match(await page.innerText('.next'), /Trận tiếp theo ở sân 3[^]*Phúc - Tài[^]*Chấm trận này/);
  assert.match(await page.innerText(act('court', '[data-court="3"]')), /2 trận/);
  await page.fill('#ref-search', 'duc');
  assert.strictEqual(await page.locator('.next').count(), 0, 'đang tìm thì chỉ liệt kê');
  await page.fill('#ref-search', '');
  await page.click('.next ' + act('match'));
  await page.click(act('target', '[data-target="15"]'));
  await page.click(act('setup-done'));
  await page.click(act('cancel'));
  await page.reload();
  await page.waitForSelector('.next');
  assert.strictEqual(await page.getAttribute(act('court', '[data-court="3"]'), 'aria-pressed'), 'true');
  await page.click('.next ' + act('match'));
  assert.strictEqual(await page.getAttribute(act('target', '[data-target="15"]'), 'aria-pressed'), 'true');
});
check('trang nhắc: còn 1 điểm, thắng game, và hoàn tác thao tác nào', async ({ page }) => {
  await start(page);
  await toScore(page);
  assert.ok(await page.isDisabled(act('undo')));
  await points(page, 10, 8);
  assert.match(await page.innerText('.half.a .say'), /Còn 1 điểm/);
  assert.strictEqual(await page.innerText('.half.b .say'), '');
  assert.match(await page.innerText(act('undo')), /Hoàn tác: \+1 An, Bình/);
  await points(page, 1, 0);
  assert.match(await page.innerText('.half.a .say'), /Thắng game/);
  assert.match(await page.innerText(act('game-done')), /Kết thúc game 11–8/);
  await page.click(act('undo'));
  assert.strictEqual(await page.locator(act('game-done')).count(), 0);
});
check('time-out: mỗi lần bấm đánh dấu một ô, đủ rồi bấm nữa thì về 0', async ({ page }) => {
  await start(page);
  await toScore(page);
  const used = () => page.locator('[data-focus="to_a"] .dot.on').count();
  for (const want of [1, 2, 3, 0]) { await page.click('[data-focus="to_a"]'); assert.strictEqual(await used(), want); }
  await page.click(act('undo'));
  assert.strictEqual(await used(), 3);
});
check('hoàn tác, bớt điểm, và không âm', async ({ page }) => {
  await start(page);
  await toScore(page);
  const minus = act('point', '[data-side="a"][data-by="-1"]');
  assert.ok(await page.isDisabled(minus));
  await points(page, 3, 0);
  await page.click(minus);
  assert.strictEqual(await page.locator('.points').first().innerText(), '2');
  await page.click(act('undo'));
  assert.strictEqual(await page.locator('.points').first().innerText(), '3');
});
check('đóng trang giữa trận rồi mở lại: còn nguyên điểm, kể cả mất mạng', async ({ page, server }) => {
  await start(page);
  await toScore(page);
  await points(page, 5, 2);
  server.online = false;
  await page.reload();
  await page.waitForSelector('.points');
  assert.deepStrictEqual(await page.locator('.points').allInnerTexts(), ['5', '2']);
});
check('mất mạng khi lưu: phiếu chờ, có mạng thì tự gửi một lần', async ({ page, server }) => {
  await start(page);
  await toScore(page);
  await points(page, 11, 0);
  server.online = false;
  await page.click(act('game-done'));
  await page.click(act('to-sign'));
  await page.click(act('submit'));
  await page.waitForFunction(() => /Chưa gửi/.test(document.body.innerText));
  await page.reload();
  await page.waitForFunction(() => /Chưa gửi/.test(document.body.innerText));
  server.online = true;
  server.loseReply = true;
  await page.evaluate(() => window.dispatchEvent(new window.Event('online')));
  await page.waitForTimeout(400);
  assert.match(await text(page), /Chưa gửi/, 'mất câu trả lời thì vẫn coi là chưa gửi');
  await page.evaluate(() => window.dispatchEvent(new window.Event('online')));
  await sent(page);
  assert.strictEqual(Object.keys(server.sheets).length, 1);
});
check('trạng thái phiếu đổi theo ban tổ chức', async ({ page, server }) => {
  await start(page);
  await toScore(page);
  await points(page, 11, 0);
  await page.click(act('game-done'));
  await page.click(act('to-sign'));
  await page.click(act('submit'));
  await sent(page);
  Object.values(server.sheets)[0].status = 'applied';
  await page.evaluate(() => window.dispatchEvent(new window.Event('online')));
  await page.waitForFunction(() => /Đã vào bảng đấu/.test(document.body.innerText));
});
check('đổi mã: báo rõ, phiếu đang chấm không mất', async ({ page, server }) => {
  await start(page);
  await toScore(page);
  await points(page, 11, 0);
  delete server.boards[CODE];
  await page.click(act('game-done'));
  await page.click(act('to-sign'));
  await page.click(act('submit'));
  await page.waitForFunction(() => /Không gửi được/.test(document.body.innerText));
  await page.click(act('reload'));
  await page.waitForFunction(() => /không còn dùng được/.test(document.body.innerText));
  assert.match(await text(page), /11–0/);
});
check('lọc sân và tìm không dấu', async ({ page }) => {
  await start(page);
  await page.click(act('court', '[data-court="4"]'));
  assert.strictEqual(await page.locator('.match').count(), 1);
  await page.click(act('court', '[data-court=""]'));
  await page.fill('#ref-search', 'cuong');
  assert.match(await page.innerText('.match'), /Cường - Đức/);
  assert.strictEqual(await page.locator('.match').count(), 1);
});
check('tên lạ không chạy thành mã', async ({ page, server }) => {
  server.boards[CODE] = JSON.parse(JSON.stringify(server.boards[CODE]));
  server.boards[CODE].matches.m1.names_a[0] = '<img src=x onerror="window.hacked=1">';
  await page.reload();
  await page.waitForSelector('#ref-name');
  await start(page);
  await toScore(page);
  assert.strictEqual(await page.evaluate(() => window.hacked), undefined);
  assert.strictEqual(await page.locator('main img').count(), 0);
});
[320, 375, 768, 1280].forEach((width) => check(`ở ${width}px: không tràn ngang, nút đủ 44px`, async ({ page }) => {
  await start(page);
  const fits = async (where) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), where + ' tràn ngang');
    assert.deepStrictEqual(await page.$$eval('button', (all) => all.filter((b) => b.offsetHeight < 44 || b.offsetWidth < 44).map((b) => b.innerText)), [], where);
  };
  await fits('chọn trận');
  await toScore(page);
  await points(page, 10, 10);
  await points(page, 3, 3);
  await fits('chấm điểm');
  assert.deepStrictEqual(await page.$$eval('.player', (all) => all.filter((p) => { const r = p.getBoundingClientRect(), t = p.closest('.tap').getBoundingClientRect(); return r.top < t.top || r.bottom > t.bottom || p.scrollWidth > p.clientWidth + 1; }).map((p) => p.innerText)), [], 'tên bị cắt');
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `ref-${width}.png`), fullPage: true });
}, width));

(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  const queue = tests.slice();
  await Promise.all([1, 2, 3, 4].map(async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      const env = await open(browser, t.width);
      try { await t.fn(env); assert.deepStrictEqual(env.errors, []); } catch (e) { failed++; console.log(`FAIL: ${t.name} — ${e.message.slice(0, 400)}`); }
      await env.context.close();
    }
  }));
  await browser.close();
  console.log(`${tests.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
