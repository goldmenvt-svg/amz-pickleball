#!/usr/bin/env node
// The admin draw script lives in the public js/ folder: check it stays behind the same
// password as admin.html, out of the service worker cache, and is the only copy.
// Usage: node scripts/admin-access.test.js

const assert = require('assert');
const fs = require('fs');
const path = require('path');

let passCount = 0;
let failCount = 0;
function check(label, fn) {
  try { fn(); passCount++; console.log(`PASS: ${label}`); }
  catch (err) { failCount++; console.log(`FAIL: ${label} — ${err.message.split('\n')[0]}`); }
}
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const adminScripts = fs.readdirSync(path.join(__dirname, '..', 'js')).filter((name) => name.startsWith('admin-'));
check('mọi tệp của admin nằm sau lớp mật khẩu như admin.html', () => {
  assert.strictEqual(adminScripts.length, 11);
  const matcher = /matcher:\s*\[([^\]]*)\]/.exec(read('middleware.js'))[1];
  for (const name of adminScripts) assert.ok(matcher.includes(`'/js/${name}'`), name);
});
check('service worker không lưu tệp của admin', () => {
  assert.ok(read('sw.js').includes("url.pathname.startsWith('/js/admin-')"));
});
check('admin.html nạp từng tệp bằng đường dẫn tuyệt đối và báo khi lỗi', () => {
  for (const name of adminScripts) assert.match(read('admin.html'), new RegExp(`<script src="/js/${name}" onerror="[^"]+"></script>`), name);
});
check('không còn bản sao hàm bốc thăm trong admin.html', () => {
  const html = read('admin.html');
  for (const name of ['hashSeed', 'planGroupDraw', 'planKnockout', 'buildRoundRobin', 'calcGroupStandings']) {
    assert.ok(!html.includes(`function ${name}(`), name);
  }
});

console.log(`\n${passCount} passed, ${failCount} failed`);
if (failCount > 0) process.exit(1);
