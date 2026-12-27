#!/usr/bin/env node
// Offline tests for turning an organiser's player list (Excel/CSV rows) into the admin import CSV:
// Vietnamese header matching, gender/rating/phone normalisation, delimiter detection.
// Usage: node scripts/admin-import-file.test.js

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadAdminHelpers } = require('./helpers/load-admin-helpers');

let passCount = 0;
let failCount = 0;
function check(label, fn) {
  try { fn(); passCount++; console.log(`PASS: ${label}`); }
  catch (err) { failCount++; console.log(`FAIL: ${label} — ${err.message}`); }
}

const h = loadAdminHelpers();
const plain = (v) => JSON.parse(JSON.stringify(v));
const deq = (a, b, msg) => assert.deepStrictEqual(plain(a), plain(b), msg);
const csvRows = (csv) => csv.split('\n').map((l) => l.split(','));

check('Vietnamese headers with accents map to import fields', () => {
  deq(['Họ và tên', 'Giới tính', 'Trình độ', 'Số điện thoại', 'CLB', 'Ghi chú', 'STT'].map(h.matchPlayerColumn),
    ['full_name', 'gender', 'amz_rating', 'phone', 'club', 'note', null]);
  assert.strictEqual(h.matchPlayerColumn('  HỌ TÊN VĐV '), 'full_name');
  assert.strictEqual(h.matchPlayerColumn('Câu lạc bộ'), 'club');
});

check('gender Nam/Nữ and English values normalise; unknown values are kept for validation', () => {
  assert.strictEqual(h.normalizeImportGender('Nam'), 'male');
  assert.strictEqual(h.normalizeImportGender('NỮ'), 'female');
  assert.strictEqual(h.normalizeImportGender('female'), 'female');
  assert.strictEqual(h.normalizeImportGender('Khác'), 'khác');
});

check('rating accepts comma decimals and text around the number', () => {
  assert.strictEqual(h.normalizeImportRating('3,5'), '3.5');
  assert.strictEqual(h.normalizeImportRating(' 4.0+ '), '4');
  assert.strictEqual(h.normalizeImportRating('3.4999999999'), '3.5');
  assert.strictEqual(h.normalizeImportRating('chưa có'), 'chưa có');
});

check('phone numbers lose spaces and get the leading 0 Excel dropped', () => {
  assert.strictEqual(h.normalizeImportPhone('912345678'), '0912345678');
  assert.strictEqual(h.normalizeImportPhone('+84 912 345 678'), '0912345678');
  assert.strictEqual(h.normalizeImportPhone('0912.345.678'), '0912345678');
  assert.strictEqual(h.normalizeImportPhone(''), '');
});

check('delimiter detection: comma, semicolon (VN Excel) and tab', () => {
  deq(h.parseDelimitedText('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
  deq(h.parseDelimitedText('﻿Họ tên;Giới tính\r\nAn;Nam\r\n'), [['Họ tên', 'Giới tính'], ['An', 'Nam']]);
  deq(h.parseDelimitedText('a\tb\n"x, y"\t2'), [['a', 'b'], ['x, y', '2']]);
  deq(h.parseDelimitedText('a,b\n"line1\nline2",2'), [['a', 'b'], ['line1\nline2', '2']]);
});

check('trạng thái và thanh toán: hiểu cách ghi tiếng Việt', () => {
  const pay = (v) => h.normalizeImportPayment(v);
  ['Đã thanh toán', 'đã đóng tiền', 'Đã CK', 'paid', 'x', '✓', 'Rồi', 'TRUE', 'Đã nộp đủ'].forEach((v) => assert.strictEqual(pay(v), 'paid', v));
  ['Chưa thanh toán', 'chưa', 'Chưa đóng', 'pending', 'unpaid', 'Không', 'Mới cọc', 'Đã đóng một nửa', 'Chờ thanh toán', 'FALSE'].forEach((v) => assert.strictEqual(pay(v), 'pending', v));
  ['200.000 đồng', 'hỏi lại'].forEach((v) => assert.strictEqual(pay(v), v));
  assert.strictEqual(pay(''), '');
  const reg = (v) => h.normalizeImportRegStatus(v);
  ['Đã xác nhận', 'xác nhận', 'Đã duyệt', 'confirmed', 'x'].forEach((v) => assert.strictEqual(reg(v), 'confirmed', v));
  ['Chưa xác nhận', 'Chờ duyệt', 'pending', 'Dự bị'].forEach((v) => assert.strictEqual(reg(v), 'pending', v));
  ['Đã hủy', 'Từ chối', 'rút', 'rejected'].forEach((v) => assert.strictEqual(reg(v), 'rejected', v));
});

check('tệp có cột trạng thái, thanh toán: đọc vào, ô trống là chưa', () => {
  const read = (rows) => { const res = h.playerTableToImportCSV(rows); return [res.ignored, csvRows(res.csv).slice(1).map((r) => r.slice(-2))]; };
  deq(read([['Họ tên', 'Trình', 'Trạng thái', 'Thanh toán'], ['An - Bi', '3', 'Đã xác nhận', 'Đã thanh toán'], ['Ca - Du', '3', 'Đã xác nhận', 'Chưa'], ['En - Ga', '3', '', '']]),
    [[], [['confirmed', 'paid'], ['confirmed', 'pending'], ['pending', 'pending']]]);
  deq(read([['Họ tên', 'Trình', 'Thanh toán'], ['An - Bi', '3', ''], ['Ca - Du', '3', '']]), [[], [['', ''], ['', '']]]);
  deq(read([['Họ tên', 'Trình', 'Trạng thái'], ['An - Bi', '3', 'Đã thanh toán'], ['Ca - Du', '3', 'Chưa thanh toán']]),
    [[], [['confirmed', 'paid'], ['pending', 'pending']]]);
});

check('table with title rows above the header converts to import CSV', () => {
  const res = h.playerTableToImportCSV([
    ['DANH SÁCH VĐV GIẢI GIAO LƯU'],
    [''],
    ['STT', 'Họ và tên', 'Giới tính', 'Trình', 'SĐT', 'CLB', 'Size áo'],
    ['1', 'Nguyễn Văn A', 'Nam', '3,5', '912345678', 'AMZ', 'L'],
    ['2', 'Trần Thị B', 'Nữ', '3.0', '', 'Sen Quê', 'M'],
    ['', '', '', '', '', '', ''],
  ]);
  assert.ok(!res.error, res.error);
  assert.strictEqual(res.count, 2);
  const rows = csvRows(res.csv);
  deq(rows[0], ['full_name', 'gender', 'amz_rating', 'phone', 'email', 'note', 'club', 'registration_status', 'payment_status']);
  deq(rows[1], ['Nguyễn Văn A', 'male', '3.5', '0912345678', '', '', 'AMZ', '', '']);
  deq(rows[2], ['Trần Thị B', 'female', '3', '', '', '', 'Sen Quê', '', '']);
  deq(res.ignored, ['STT', 'Size áo']);
});

check('separate Họ and Tên columns are joined; default rating fills blanks only', () => {
  const res = h.playerTableToImportCSV([
    ['Họ', 'Tên', 'Phái', 'Điểm trình'],
    ['Lê Văn', 'Cường', 'nam', ''],
    ['Phạm Thị', 'Dung', 'nữ', '4'],
  ], { defaultRating: '3,0' });
  const rows = csvRows(res.csv);
  deq(rows[1].slice(0, 3), ['Lê Văn Cường', 'male', '3']);
  deq(rows[2].slice(0, 3), ['Phạm Thị Dung', 'female', '4']);
  assert.strictEqual(res.ratingFilled, 1);
});

check('a lone "Tên" column is treated as the full name; names with commas are quoted', () => {
  const res = h.playerTableToImportCSV([['Tên', 'Giới tính'], ['Nguyễn, Văn A', 'Nam']]);
  assert.ok(res.csv.split('\n')[1].startsWith('"Nguyễn, Văn A",male,'));
});

check('clear errors when there is no name column or no player rows', () => {
  assert.ok(/Họ tên/.test(h.playerTableToImportCSV([['STT', 'Size'], ['1', 'L']]).error));
  assert.ok(/không có dòng/.test(h.playerTableToImportCSV([['Họ tên', 'Giới tính']]).error));
});

check('output is accepted by the existing import CSV parser', () => {
  const res = h.playerTableToImportCSV([['Họ tên', 'Giới tính', 'Trình'], ['An', 'Nam', '3.5']]);
  const src = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
  const a = src.indexOf('function parseImportCSVLine(line) {');
  const b = src.indexOf('function isValidImportGender(g)');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(src.slice(a, b), ctx);
  const parsed = ctx.parseImportCSV(res.csv);
  assert.ok(!parsed.error, parsed.error);
  deq({ n: parsed.rows[0].full_name, g: parsed.rows[0].gender, r: parsed.rows[0].amz_rating }, { n: 'An', g: 'male', r: '3.5' });
});

check('tên dạng "A - B" là một cặp; tên một người thì không', () => {
  deq(h.splitPairName('Thương PVD - Ly PVD'), ['Thương PVD', 'Ly PVD']);
  deq(h.splitPairName('Ny Cùi bắp- Phương Cuì Miaa'), ['Ny Cùi bắp', 'Phương Cuì Miaa']);
  deq(h.splitPairName('Ục Oanh-Mi Nhỏ'), ['Ục Oanh', 'Mi Nhỏ']);
  deq(h.splitPairName('An / Bình'), ['An', 'Bình']);
  deq(h.splitPairName('An – Bình'), ['An', 'Bình']);
  ['Nguyễn Văn A', 'An -', '- An', 'An - Bình - Chi', 'An (3/5)', '', null].forEach((n) => assert.strictEqual(h.splitPairName(n), null, String(n)));
});

check('trình của một cặp: giữ cả hai số khi ghi riêng', () => {
  const res = h.playerTableToImportCSV([['Họ tên', 'Trình'], ['An - Bình', '3,5 / 3.0'], ['Chi - Dung', '4']]);
  deq(csvRows(res.csv).slice(1).map((r) => r[2]), ['3.5 / 3', '4']);
});

check('người trùng tên ở hai cặp được đánh số để phân biệt', () => {
  const resolve = h.pairMemberResolver([{ id: 'p1', full_name: 'Lê  Trang' }], [], 'e1');
  deq([resolve('Lê Trang'), resolve('lê trang'), resolve('Lê Trang'), resolve('Mới')], [
    { id: 'p1', name: 'Lê  Trang', renamed: false }, { id: null, name: 'lê trang (2)', renamed: true },
    { id: null, name: 'Lê Trang (3)', renamed: true }, { id: null, name: 'Mới', renamed: false },
  ]);
});

console.log(`\n${passCount} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
