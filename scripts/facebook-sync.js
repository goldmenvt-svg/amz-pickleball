#!/usr/bin/env node
// Sync the latest posts of the AMZ Facebook Page into data/facebook-posts.json (+ images/fb/*.webp).
// New posts are read once by Claude Haiku to spot tournament announcements; those become
// "Gợi ý giải" in admin.html, which the owner reviews before anything is published.
//
// Env: FB_PAGE_ID, FB_PAGE_TOKEN (Page access token), ANTHROPIC_API_KEY (optional),
//      DRY_RUN=1 (print only), FB_FIXTURE=path/to/graph-response.json (offline run).
// Owner guide: docs/operations/facebook-sync.md

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA_FILE = path.join(ROOT, 'data', 'facebook-posts.json');
const IMG_DIR = path.join(ROOT, 'images', 'fb');
const IMG_URL_PREFIX = 'images/fb/';
const GRAPH = 'https://graph.facebook.com/v23.0';
const FETCH_LIMIT = 25;
const KEEP_POSTS = 30;
const MAX_IMAGES = 4;
const MAX_TEXT = 2000;
const AI_MODEL = 'claude-haiku-5-5';

class FacebookTokenError extends Error {}

// ---------- pure helpers (tested in scripts/facebook-sync.test.js) ----------

function safeId(id) {
  return String(id || '').replace(/[^0-9A-Za-z_]/g, '_');
}

function mediaSrc(att) {
  return att && att.media && att.media.image && att.media.image.src ? att.media.image.src : null;
}

function postType(raw) {
  const att = raw.attachments && raw.attachments.data && raw.attachments.data[0];
  const mt = String((att && (att.media_type || att.type)) || '').toLowerCase();
  if (mt.indexOf('video') >= 0) return 'video';
  if (mt.indexOf('album') >= 0 || mt.indexOf('photo') >= 0) return 'photo';
  if (raw.full_picture) return 'photo';
  return 'text';
}

function pickImageUrls(raw) {
  const urls = [];
  const att = raw.attachments && raw.attachments.data && raw.attachments.data[0];
  if (att) {
    const subs = att.subattachments && att.subattachments.data;
    if (subs && subs.length) subs.forEach(function(s) { const u = mediaSrc(s); if (u) urls.push(u); });
    else { const u = mediaSrc(att); if (u) urls.push(u); }
  }
  if (!urls.length && raw.full_picture) urls.push(raw.full_picture);
  return urls.filter(function(u, i) { return urls.indexOf(u) === i; }).slice(0, MAX_IMAGES);
}

function normalizePost(raw) {
  const text = String(raw.message || '').replace(/\r\n/g, '\n').trim();
  return {
    id: String(raw.id),
    date: raw.created_time ? new Date(raw.created_time).toISOString() : null,
    text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT).trimEnd() + '…' : text,
    permalink: raw.permalink_url || ('https://www.facebook.com/' + raw.id),
    type: postType(raw),
    imageUrls: pickImageUrls(raw),
  };
}

// Keep what earlier runs already worked out (local images, AI result) for posts we still know.
function mergePosts(existing, fresh, limit) {
  const byId = {};
  (existing || []).forEach(function(p) { byId[p.id] = p; });
  fresh.forEach(function(f) {
    const old = byId[f.id];
    byId[f.id] = Object.assign({}, old || { images: [], ai_checked: false, tournament: null }, {
      id: f.id, date: f.date, text: f.text, permalink: f.permalink, type: f.type, imageUrls: f.imageUrls,
      text_changed: !!old && old.text !== f.text,
    });
  });
  return Object.keys(byId).map(function(k) { return byId[k]; })
    .sort(function(a, b) { return String(b.date || '').localeCompare(String(a.date || '')); })
    .slice(0, limit || KEEP_POSTS);
}

function filesToPrune(posts, filesInDir) {
  const keep = {};
  posts.forEach(function(p) { (p.images || []).forEach(function(src) { keep[path.basename(src)] = true; }); });
  return filesInDir.filter(function(f) { return /\.webp$/.test(f) && !keep[f]; });
}

function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

function cleanStr(v, max) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200);
}

// AI output -> tournament suggestion, or null when it is not a usable tournament announcement.
function validateTournament(ai) {
  if (!ai || ai.is_tournament !== true) return null;
  const name = cleanStr(ai.name, 120);
  if (!name) return null;
  const out = { name: name };
  ['start_date', 'end_date', 'registration_deadline'].forEach(function(k) {
    out[k] = isRealDate(ai[k]) ? ai[k] : '';
  });
  if (out.end_date && out.start_date && out.end_date < out.start_date) out.end_date = '';
  out.venue = cleanStr(ai.venue, 160);
  out.prize_note = cleanStr(ai.prize_note, 200);
  out.fee_note = cleanStr(ai.fee_note, 160);
  out.confidence = ['low', 'medium', 'high'].indexOf(ai.confidence) >= 0 ? ai.confidence : 'low';
  return out;
}

function publicPost(p) {
  return {
    id: p.id, date: p.date, text: p.text, permalink: p.permalink, type: p.type,
    images: p.images || [], ai_checked: !!p.ai_checked, tournament: p.tournament || null,
  };
}

// ---------- Claude Haiku: is this post a tournament announcement? ----------

const TOURNAMENT_SCHEMA = {
  type: 'object',
  properties: {
    is_tournament: { type: 'boolean' },
    name: { type: 'string' },
    start_date: { type: 'string' },
    end_date: { type: 'string' },
    registration_deadline: { type: 'string' },
    venue: { type: 'string' },
    prize_note: { type: 'string' },
    fee_note: { type: 'string' },
    confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
  },
  required: ['is_tournament', 'name', 'start_date', 'end_date', 'registration_deadline', 'venue', 'prize_note', 'fee_note', 'confidence'],
  additionalProperties: false,
};

const SYSTEM_PROMPT = [
  'You read Facebook posts from AMZ Pickleball, a pickleball club in Vũng Tàu, Vietnam. Posts are in Vietnamese.',
  'Decide whether the post announces or opens registration for a tournament or competitive social event (giải đấu, giải giao lưu, giải phong trào) that has not happened yet at the time of posting.',
  'Results, photo recaps, livestreams of a past event, court promotions, coaching and generic ads are NOT announcements: return is_tournament=false.',
  'Copy facts only when the post states them. Never guess. Use an empty string for anything not written in the post.',
  'Dates use YYYY-MM-DD. If the post gives a day and month without a year, use the year of the posting date, or the next year if that date would already be before the posting date.',
  'name: the tournament name as written (keep Vietnamese accents). venue: place as written. prize_note / fee_note: short notes of prize and entry fee as written.',
  'confidence: high when name and date are explicit, medium when one is missing, low otherwise.',
].join('\n');

async function extractTournament(client, post) {
  if (!post.text) return { is_tournament: false };
  const response = await client.messages.create({
    model: AI_MODEL,
    max_tokens: 2000,
    system: SYSTEM_PROMPT,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: TOURNAMENT_SCHEMA } },
    messages: [{
      role: 'user',
      content: 'Posting date: ' + String(post.date || '').slice(0, 10) + '\n\nPost:\n' + post.text,
    }],
  });
  if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') return null;
  const block = response.content.find(function(b) { return b.type === 'text'; });
  return block ? JSON.parse(block.text) : null;
}

// ---------- I/O ----------

async function fetchPagePosts(pageId, token) {
  if (process.env.FB_FIXTURE) {
    return JSON.parse(fs.readFileSync(process.env.FB_FIXTURE, 'utf8')).data || [];
  }
  const fields = 'id,message,created_time,permalink_url,full_picture,attachments{media_type,type,media,url,subattachments.limit(10){media,media_type}}';
  const url = GRAPH + '/' + encodeURIComponent(pageId) + '/posts?limit=' + FETCH_LIMIT +
    '&fields=' + encodeURIComponent(fields);
  const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
  const body = await res.json().catch(function() { return {}; });
  if (!res.ok) {
    const err = body.error || {};
    if (err.code === 190 || res.status === 401) {
      throw new FacebookTokenError('Mã Facebook (FB_PAGE_TOKEN) hết hạn hoặc sai — làm mới theo docs/operations/facebook-sync.md (' + (err.message || res.status) + ')');
    }
    throw new Error('Graph API lỗi ' + res.status + ': ' + (err.message || 'không rõ'));
  }
  return body.data || [];
}

async function fetchBytes(url) {
  if (!/^https?:\/\//.test(url)) return fs.readFileSync(path.resolve(ROOT, url));
  const res = await fetch(url);
  if (!res.ok) throw new Error('tải ảnh lỗi ' + res.status);
  return Buffer.from(await res.arrayBuffer());
}

async function saveImages(post, sharp) {
  const saved = [];
  for (let i = 0; i < post.imageUrls.length; i++) {
    const file = safeId(post.id) + '-' + (i + 1) + '.webp';
    const dest = path.join(IMG_DIR, file);
    if (!fs.existsSync(dest)) {
      try {
        const buf = await fetchBytes(post.imageUrls[i]);
        await sharp(buf).rotate().resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 78 }).toFile(dest);
      } catch (e) {
        console.warn('  ! bỏ qua ảnh ' + file + ': ' + e.message);
        continue;
      }
    }
    saved.push(IMG_URL_PREFIX + file);
  }
  return saved;
}

function readExisting() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')).posts || []; } catch (e) { return []; }
}

async function main() {
  const pageId = process.env.FB_PAGE_ID;
  const token = process.env.FB_PAGE_TOKEN;
  const dryRun = process.env.DRY_RUN === '1';
  if (!process.env.FB_FIXTURE && (!pageId || !token)) {
    console.log('Chưa cấu hình FB_PAGE_ID / FB_PAGE_TOKEN — bỏ qua đồng bộ Facebook. Xem docs/operations/facebook-sync.md');
    return;
  }

  const raw = await fetchPagePosts(pageId, token);
  const fresh = raw.map(normalizePost).filter(function(p) { return p.text || p.imageUrls.length; });
  const posts = mergePosts(readExisting(), fresh, KEEP_POSTS);
  console.log('Facebook: ' + raw.length + ' bài lấy về, giữ ' + posts.length + ' bài.');
  if (dryRun) {
    posts.forEach(function(p) { console.log('- ' + (p.date || '').slice(0, 10) + ' [' + p.type + '] ' + p.text.slice(0, 70).replace(/\n/g, ' ')); });
    return;
  }

  const sharp = require('sharp');
  fs.mkdirSync(IMG_DIR, { recursive: true });
  for (const p of posts) {
    if (!p.images || p.images.length < p.imageUrls.length) p.images = await saveImages(p, sharp);
  }

  let client = null;
  if (process.env.ANTHROPIC_API_KEY) {
    const Anthropic = require('@anthropic-ai/sdk');
    client = new (Anthropic.default || Anthropic)();
  } else {
    console.log('Chưa có ANTHROPIC_API_KEY — bỏ qua phần đọc thông tin giải.');
  }
  if (client) {
    const Anthropic = require('@anthropic-ai/sdk');
    for (const p of posts) {
      if (p.ai_checked && !p.text_changed) continue;
      try {
        p.tournament = validateTournament(await extractTournament(client, p));
        p.ai_checked = true;
        if (p.tournament) console.log('  ★ Gợi ý giải: ' + p.tournament.name + ' (' + (p.tournament.start_date || 'chưa rõ ngày') + ')');
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError) { console.warn('ANTHROPIC_API_KEY sai hoặc đã bị thu hồi — bỏ qua phần AI.'); break; }
        if (e instanceof Anthropic.RateLimitError) { console.warn('AI đang bị giới hạn tốc độ — lần chạy sau sẽ thử tiếp.'); break; }
        console.warn('  ! AI lỗi ở bài ' + p.id + ': ' + e.message);
      }
    }
  }

  const prune = filesToPrune(posts, fs.readdirSync(IMG_DIR));
  prune.forEach(function(f) { fs.unlinkSync(path.join(IMG_DIR, f)); });
  const publicPosts = posts.map(publicPost);
  if (JSON.stringify(publicPosts) === JSON.stringify(readExisting())) {
    console.log('Không có bài mới — giữ nguyên dữ liệu.');
    return;
  }
  fs.writeFileSync(DATA_FILE, JSON.stringify({
    lastUpdated: new Date().toISOString(),
    source: 'https://www.facebook.com/profile.php?id=' + (pageId || ''),
    posts: publicPosts,
  }, null, 2) + '\n');
  console.log('Đã ghi ' + posts.length + ' bài, xoá ' + prune.length + ' ảnh cũ.');
}

module.exports = {
  normalizePost, pickImageUrls, postType, mergePosts, filesToPrune, validateTournament,
  isRealDate, publicPost, safeId, TOURNAMENT_SCHEMA, FacebookTokenError,
};

if (require.main === module) {
  main().catch(function(e) {
    console.error(e instanceof FacebookTokenError ? e.message : ('Đồng bộ Facebook lỗi: ' + e.message));
    process.exit(1);
  });
}
