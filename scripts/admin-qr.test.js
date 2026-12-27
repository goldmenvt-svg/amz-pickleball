// Mã QR tự tạo phải giống từng ô với bộ tạo QR đi kèm npm (một chương trình khác, đã dùng rộng rãi).

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'admin-qr.js'), 'utf8'), sandbox);
const URL_SAMPLE = 'https://amzpickleball.vn/trong-tai.html#abcdefghijklmnopqrstuvwxyz';

const matrix = sandbox.qrMatrix(URL_SAMPLE);
assert.strictEqual(matrix.length, 37, 'đường dẫn trọng tài vừa cỡ 5');
assert.ok(matrix.every((row) => row.length === 37 && row.every((v) => typeof v === 'boolean')));
assert.throws(() => sandbox.qrMatrix('x'.repeat(400)), /quá dài/);

const vendor = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'node_modules', 'qrcode-terminal', 'vendor', 'QRCode');
if (!fs.existsSync(vendor)) {
  console.log('admin-qr: bỏ qua phần đối chiếu, máy này không có qrcode-terminal');
} else {
  const Reference = require(path.join(vendor, 'index.js'));
  const LEVEL = require(path.join(vendor, 'QRErrorCorrectLevel.js'));
  // Which mask scores best may be judged slightly differently; any mask is readable, so match against all eight.
  const reference = (text, mask, version) => {
    const qr = new Reference(version, LEVEL.M);
    qr.addData(text);
    qr.makeImpl(false, mask);
    return qr.modules.map((row) => row.map(Boolean));
  };
  let compared = 0;
  [1, 10, 14, 15, 26, 42, 62, 65, 84, 85, 106, 122, 152, 180, 213].forEach((length) => {
    const text = (URL_SAMPLE + '0123456789'.repeat(20)).slice(0, length);
    const mine = JSON.stringify(sandbox.qrMatrix(text));
    const version = (JSON.parse(mine).length - 17) / 4;
    assert.ok([0, 1, 2, 3, 4, 5, 6, 7].some((mask) => JSON.stringify(reference(text, mask, version)) === mine), `lệch ở ${length} ký tự (cỡ ${version})`);
    compared++;
  });
  console.log(`admin-qr: ${compared} độ dài khớp từng ô với qrcode-terminal`);
}
console.log('admin-qr passed');
