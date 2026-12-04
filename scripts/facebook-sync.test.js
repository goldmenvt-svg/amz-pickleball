#!/usr/bin/env node
// Offline tests for scripts/facebook-sync.js — no Facebook or Anthropic calls.
// Usage: node scripts/facebook-sync.test.js

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const fb = require('./facebook-sync.js');

let passCount = 0;
let failCount = 0;
function check(label, fn) {
  try { fn(); passCount++; console.log(`PASS: ${label}`); }
  catch (err) { failCount++; console.log(`FAIL: ${label} — ${err.message}`); }
}

const ALBUM = {
  id: '615_111', message: 'Ảnh giải giao lưu tháng 11\r\nCảm ơn các VĐV!', created_time: '2026-11-20T10:00:00+0000',
  permalink_url: 'https://www.facebook.com/615/posts/111', full_picture: 'https://cdn.example/full.jpg',
  attachments: { data: [{ media_type: 'album', subattachments: { data: [1, 2, 3, 4, 5, 6].map((n) => ({ media: { image: { src: 'https://cdn.example/a' + n + '.jpg' } } })) } }] },
};
const VIDEO = {
  id: '615_222', message: 'Clip chung kết đôi nam', created_time: '2026-11-25T12:00:00+0000',
  permalink_url: 'https://www.facebook.com/615/videos/222',
  attachments: { data: [{ media_type: 'video', media: { image: { src: 'https://cdn.example/thumb.jpg' } } }] },
};
const TEXT = { id: '615_333', message: 'Sân nghỉ ngày mai', created_time: '2026-11-26T01:00:00+0000' };

check('album post keeps max 4 images, normalises text and type', () => {
  const p = fb.normalizePost(ALBUM);
  assert.strictEqual(p.type, 'photo');
  assert.strictEqual(p.imageUrls.length, 4);
  assert.strictEqual(p.imageUrls[0], 'https://cdn.example/a1.jpg');
  assert.strictEqual(p.text, 'Ảnh giải giao lưu tháng 11\nCảm ơn các VĐV!');
  assert.strictEqual(p.date, '2026-11-20T10:00:00.000Z');
});

check('video post is typed video and keeps its thumbnail', () => {
  const p = fb.normalizePost(VIDEO);
  assert.strictEqual(p.type, 'video');
  assert.deepStrictEqual(p.imageUrls, ['https://cdn.example/thumb.jpg']);
});

check('text-only post gets a fallback permalink and no images', () => {
  const p = fb.normalizePost(TEXT);
  assert.strictEqual(p.type, 'text');
  assert.deepStrictEqual(p.imageUrls, []);
  assert.strictEqual(p.permalink, 'https://www.facebook.com/615_333');
});

check('very long text is cut with an ellipsis', () => {
  const p = fb.normalizePost({ id: 'x', message: 'a'.repeat(5000) });
  assert.ok(p.text.length <= 2001 && p.text.endsWith('…'));
});

check('merge keeps earlier AI result and images; newest first; limit applies', () => {
  const existing = [{ id: '615_111', text: 'Ảnh giải giao lưu tháng 11\nCảm ơn các VĐV!', date: '2026-11-20T10:00:00.000Z',
    images: ['images/fb/615_111-1.webp'], ai_checked: true, tournament: null }];
  const merged = fb.mergePosts(existing, [ALBUM, VIDEO, TEXT].map(fb.normalizePost), 2);
  assert.deepStrictEqual(merged.map((p) => p.id), ['615_333', '615_222']);
  const all = fb.mergePosts(existing, [ALBUM].map(fb.normalizePost), 30);
  assert.strictEqual(all[0].ai_checked, true);
  assert.strictEqual(all[0].text_changed, false);
  assert.deepStrictEqual(all[0].images, ['images/fb/615_111-1.webp']);
});

check('edited post text is flagged so the AI reads it again', () => {
  const existing = [{ id: '615_222', text: 'old', ai_checked: true, images: [] }];
  const merged = fb.mergePosts(existing, [fb.normalizePost(VIDEO)], 30);
  assert.strictEqual(merged[0].text_changed, true);
});

check('images of posts that fell off the list are pruned', () => {
  const posts = [{ images: ['images/fb/a-1.webp', 'images/fb/a-2.webp'] }, { images: [] }];
  assert.deepStrictEqual(fb.filesToPrune(posts, ['a-1.webp', 'a-2.webp', 'old-1.webp', '.gitkeep']), ['old-1.webp']);
});

check('AI result: valid tournament is cleaned and kept', () => {
  const t = fb.validateTournament({ is_tournament: true, name: '  Giải  AMZ Open 2027 ', start_date: '2027-01-10', end_date: '2027-01-11',
    registration_deadline: '2027-01-05', venue: 'Sân AMZ', prize_note: '10 triệu', fee_note: '300k/đôi', confidence: 'high' });
  assert.deepStrictEqual(t, { name: 'Giải AMZ Open 2027', start_date: '2027-01-10', end_date: '2027-01-11',
    registration_deadline: '2027-01-05', venue: 'Sân AMZ', prize_note: '10 triệu', fee_note: '300k/đôi', confidence: 'high' });
});

check('AI result: not a tournament, missing name or null gives no suggestion', () => {
  assert.strictEqual(fb.validateTournament({ is_tournament: false, name: 'X' }), null);
  assert.strictEqual(fb.validateTournament({ is_tournament: true, name: '  ' }), null);
  assert.strictEqual(fb.validateTournament(null), null);
});

check('AI result: impossible or reversed dates and unknown confidence are dropped', () => {
  const t = fb.validateTournament({ is_tournament: true, name: 'Giải A', start_date: '2027-02-30', end_date: '2027-01-01',
    registration_deadline: '10/01/2027', venue: '', prize_note: '', fee_note: '', confidence: 'sure' });
  assert.strictEqual(t.start_date, '');
  assert.strictEqual(t.registration_deadline, '');
  assert.strictEqual(t.confidence, 'low');
  const r = fb.validateTournament({ is_tournament: true, name: 'B', start_date: '2027-01-10', end_date: '2027-01-09' });
  assert.strictEqual(r.end_date, '');
});

check('schema requires every field and allows no extras (structured outputs)', () => {
  assert.strictEqual(fb.TOURNAMENT_SCHEMA.additionalProperties, false);
  assert.deepStrictEqual(fb.TOURNAMENT_SCHEMA.required.slice().sort(), Object.keys(fb.TOURNAMENT_SCHEMA.properties).sort());
});

check('public output drops working fields (imageUrls, text_changed)', () => {
  const p = fb.publicPost(Object.assign(fb.normalizePost(VIDEO), { images: ['images/fb/x.webp'], text_changed: true }));
  assert.deepStrictEqual(Object.keys(p).sort(), ['ai_checked', 'date', 'id', 'images', 'permalink', 'text', 'tournament', 'type']);
});

function adminHelpers() {
  const vm = require('vm');
  const src = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
  const start = src.indexOf('// === ADMIN PURE HELPERS START ===');
  const end = src.indexOf('// === ADMIN PURE HELPERS END ===');
  const phoneLine = src.match(/^var PHONE_RE = .*$/m);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext((phoneLine ? phoneLine[0] : '') + '\n' + src.slice(start, end), ctx);
  return ctx;
}

check('admin: suggestions skip dismissed, past and already-created tournaments', () => {
  const a = adminHelpers();
  const posts = [
    { id: 'p1', date: '2026-12-01', tournament: { name: 'Giải AMZ Open Mùa Đông 2026', start_date: '2026-12-20' } },
    { id: 'p2', date: '2026-12-02', tournament: { name: 'Giải giao lưu Tết', start_date: '2027-01-25' } },
    { id: 'p3', date: '2026-12-03', tournament: { name: 'Giải cũ', start_date: '2026-11-01' } },
    { id: 'p4', date: '2026-12-04', tournament: { name: 'Giải chưa rõ ngày', start_date: '' } },
    { id: 'p5', date: '2026-12-05', tournament: null },
  ];
  const out = a.fbSuggestions(posts, [{ name: 'giai amz open mua dong 2026' }], { p2: '2026-12-04' }, '2026-12-04');
  assert.deepStrictEqual(Array.from(out, (p) => p.id), ['p4']);
});

check('admin: draft description lists only known facts plus the source link', () => {
  const a = adminHelpers();
  const d = a.fbSuggestionDescription({ prize_note: '10 triệu', fee_note: '', registration_deadline: '2027-01-05' }, 'https://www.facebook.com/x');
  assert.ok(d.includes('Giải thưởng: 10 triệu'));
  assert.ok(!d.includes('Lệ phí'));
  assert.ok(d.includes('Hạn đăng ký: 05/01/2027'));
  assert.ok(d.includes('Nguồn: https://www.facebook.com/x'));
});

function run(env) {
  const clean = Object.assign({}, process.env);
  ['FB_PAGE_ID', 'FB_PAGE_TOKEN', 'ANTHROPIC_API_KEY', 'FB_FIXTURE', 'DRY_RUN'].forEach((k) => delete clean[k]);
  return spawnSync(process.execPath, [path.join(__dirname, 'facebook-sync.js')], { env: Object.assign(clean, env), encoding: 'utf8' });
}

check('without a Facebook token the script explains and exits 0', () => {
  const r = run({});
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(/FB_PAGE_TOKEN/.test(r.stdout));
});

check('dry run with a fixture lists posts and writes nothing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fbsync-'));
  const fixture = path.join(dir, 'posts.json');
  fs.writeFileSync(fixture, JSON.stringify({ data: [ALBUM, VIDEO, TEXT] }));
  const dataFile = path.join(__dirname, '..', 'data', 'facebook-posts.json');
  const before = fs.existsSync(dataFile) ? fs.readFileSync(dataFile, 'utf8') : null;
  const r = run({ FB_FIXTURE: fixture, DRY_RUN: '1' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(/3 bài lấy về/.test(r.stdout), r.stdout);
  assert.ok(/\[video\] Clip chung kết/.test(r.stdout));
  assert.strictEqual(fs.existsSync(dataFile) ? fs.readFileSync(dataFile, 'utf8') : null, before);
  fs.rmSync(dir, { recursive: true, force: true });
});

console.log(`\n${passCount} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
