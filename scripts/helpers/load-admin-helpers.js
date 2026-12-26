// Runs js/admin-draw-core.js and the pure helper block of admin.html in one vm context,
// in the same order the browser loads them.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

function loadAdminHelpers(extraGlobals) {
  const html = fs.readFileSync(path.join(ROOT, 'admin.html'), 'utf8');
  const phoneLine = html.match(/^var PHONE_RE = .*$/m);
  const start = html.indexOf('// === ADMIN PURE HELPERS START ===');
  const end = html.indexOf('// === ADMIN PURE HELPERS END ===');
  if (!phoneLine || start === -1 || end === -1 || end < start) throw new Error('helper block not found in admin.html');
  const sandbox = Object.assign({}, extraGlobals);
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'admin-draw-core.js'), 'utf8'), sandbox);
  vm.runInContext(phoneLine[0] + '\n' + html.slice(start, end), sandbox);
  return sandbox;
}

module.exports = { loadAdminHelpers };
