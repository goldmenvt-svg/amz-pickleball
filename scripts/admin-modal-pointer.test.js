#!/usr/bin/env node
// Offline regression tests for admin.html's modal-backdrop Pointer Events handling.
// Usage: node scripts/admin-modal-pointer.test.js

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passCount = 0;
let failCount = 0;

function check(label, fn) {
  try {
    fn();
    passCount++;
    console.log(`PASS: ${label}`);
  } catch (err) {
    failCount++;
    console.log(`FAIL: ${label} — ${err.message}`);
  }
}

function createOverlayHarness() {
  const listeners = new Map();
  const classes = new Set(['modal-overlay', 'open']);
  const overlay = {
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
      toggle: (name, force) => {
        const on = force === undefined ? !classes.has(name) : !!force;
        if (on) classes.add(name); else classes.delete(name);
        return on;
      },
    },
    addEventListener(type, listener) {
      const typeListeners = listeners.get(type) || [];
      typeListeners.push(listener);
      listeners.set(type, typeListeners);
    },
    emit(type, target, pointerId) {
      for (const listener of listeners.get(type) || []) {
        listener({ target, pointerId });
      }
    },
  };
  const content = { parentElement: overlay };
  const document = {
    getElementById: () => overlay,
    querySelectorAll(selector) {
      assert.strictEqual(selector, '.modal-overlay');
      return [overlay];
    },
  };

  const adminSrc = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
  const startMarker = '// Modal';
  const endMarker = "document.getElementById('searchPlayer')";
  const startIdx = adminSrc.indexOf(startMarker);
  const endIdx = adminSrc.indexOf(endMarker, startIdx);
  if (startIdx === -1 || endIdx === -1) {
    throw new Error('Could not locate modal Pointer Events block in admin.html');
  }

  const sandbox = { document };
  vm.createContext(sandbox);
  vm.runInContext(adminSrc.slice(startIdx, endIdx), sandbox);

  return { overlay, content };
}

function assertOpen(overlay) {
  assert.strictEqual(overlay.classList.contains('open'), true);
}

function assertClosed(overlay) {
  assert.strictEqual(overlay.classList.contains('open'), false);
}

check('press and release on the backdrop closes the modal', () => {
  const { overlay } = createOverlayHarness();
  overlay.emit('pointerdown', overlay, 1);
  overlay.emit('pointerup', overlay, 1);
  assertClosed(overlay);
});

check('starting in modal content and ending on the backdrop does not close', () => {
  const { overlay, content } = createOverlayHarness();
  overlay.emit('pointerdown', content, 2);
  overlay.emit('pointerup', overlay, 2);
  assertOpen(overlay);
});

check('starting on the backdrop and ending in modal content does not close', () => {
  const { overlay, content } = createOverlayHarness();
  overlay.emit('pointerdown', overlay, 3);
  overlay.emit('pointerup', content, 3);
  assertOpen(overlay);
});

check('pointercancel clears the pending backdrop press without closing', () => {
  const { overlay } = createOverlayHarness();
  overlay.emit('pointerdown', overlay, 4);
  overlay.emit('pointercancel', overlay, 4);
  overlay.emit('pointerup', overlay, 4);
  assertOpen(overlay);
});

console.log(`\n${passCount} passed, ${failCount} failed`);
if (failCount > 0) process.exitCode = 1;
