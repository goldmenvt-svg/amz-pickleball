#!/usr/bin/env node
// Offline tests for api/push-videos.js readCurrentFile() (no network).
// Usage: node scripts/push-videos.test.js

const assert = require('assert');
const { readCurrentFile } = require('../api/push-videos.js');

let passCount = 0;
let failCount = 0;

async function check(label, fn) {
  try {
    await fn();
    passCount++;
    console.log(`PASS: ${label}`);
  } catch (err) {
    failCount++;
    console.log(`FAIL: ${label} — ${err.message}`);
  }
}

function jsonRes(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) };
}
function textRes(status, text) {
  return { ok: status >= 200 && status < 300, status, json: async () => JSON.parse(text), text: async () => text };
}

const sample = { lastScan: '2026-12-03T01:57:55.210Z', videos: [{ id: 'a', status: 'pending' }] };

(async () => {
  await check('small file: decodes base64 content from the metadata response (one request)', async () => {
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push(opts.headers.Accept);
      return jsonRes(200, { sha: 'abc', encoding: 'base64', content: Buffer.from(JSON.stringify(sample)).toString('base64') });
    };
    const out = await readCurrentFile(fetchImpl, 'tok');
    assert.strictEqual(out.sha, 'abc');
    assert.deepStrictEqual(out.json, sample);
    assert.deepStrictEqual(calls, ['application/vnd.github.v3+json']);
  });

  await check('file > 1 MB: empty content / encoding "none" falls back to the raw media type', async () => {
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push(opts.headers.Accept);
      if (opts.headers.Accept === 'application/vnd.github.raw') return textRes(200, JSON.stringify(sample));
      return jsonRes(200, { sha: 'big', encoding: 'none', content: '' });
    };
    const out = await readCurrentFile(fetchImpl, 'tok');
    assert.strictEqual(out.sha, 'big');
    assert.strictEqual(out.json.lastScan, sample.lastScan);
    assert.deepStrictEqual(calls, ['application/vnd.github.v3+json', 'application/vnd.github.raw']);
  });

  await check('metadata error is reported', async () => {
    const fetchImpl = async () => jsonRes(404, { message: 'Not Found' });
    await assert.rejects(() => readCurrentFile(fetchImpl, 'tok'), /metadata read failed: 404/);
  });

  await check('raw fallback error is reported', async () => {
    const fetchImpl = async (url, opts) =>
      opts.headers.Accept === 'application/vnd.github.raw' ? textRes(502, '') : jsonRes(200, { sha: 'x', encoding: 'none', content: '' });
    await assert.rejects(() => readCurrentFile(fetchImpl, 'tok'), /raw read failed: 502/);
  });

  await check('missing sha is rejected', async () => {
    const fetchImpl = async () => jsonRes(200, { encoding: 'base64', content: '' });
    await assert.rejects(() => readCurrentFile(fetchImpl, 'tok'), /no sha/);
  });

  console.log(`\n${passCount} passed, ${failCount} failed`);
  if (failCount > 0) process.exit(1);
})();
