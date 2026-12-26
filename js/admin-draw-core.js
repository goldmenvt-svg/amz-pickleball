// Tournament formats, draws, brackets and standings for the admin panel.
// Pure functions only: no DOM, no Firestore. Loaded by admin.html as a classic script, so every
// function here is a global there; scripts/helpers/load-admin-helpers.js loads it for the tests.

// ---- Tournament draw helpers (seeded, reproducible) ----
// A draw code (seed) makes every random step reproducible: same inputs + same code => same result.
function hashSeed(str) {
  var h = 2166136261 >>> 0;
  var s = String(str == null ? '' : str);
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
function mulberry32(a) {
  a = a >>> 0;
  return function() {
    a = (a + 0x6D2B79F5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function seededShuffle(arr, rng) {
  var a = (arr || []).slice();
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(rng() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
function newDrawSeed() {
  var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  var out = '';
  for (var k = 0; k < bytes.length; k++) out += alphabet[bytes[k] % alphabet.length];
  return out.slice(0, 4) + '-' + out.slice(4);
}

var MAX_GROUPS = 8;
function groupLabel(index) { return 'Bảng ' + String.fromCharCode(65 + index); }
function suggestGroupCount(n) {
  if (n <= 4) return 1;
  if (n <= 8) return 2;
  if (n <= 12) return 3;
  if (n <= 16) return 4;
  return Math.min(MAX_GROUPS, Math.ceil(n / 4));
}
function validateGroupCount(n, gc) {
  if (!(gc >= 1) || Math.floor(gc) !== gc) return { ok: false, reason: 'Số bảng không hợp lệ.' };
  if (gc > MAX_GROUPS) return { ok: false, reason: 'Tối đa ' + MAX_GROUPS + ' bảng.' };
  if (n < 2) return { ok: false, reason: 'Cần ít nhất 2 đội.' };
  if (Math.floor(n / gc) < 2) return { ok: false, reason: 'Mỗi bảng cần ít nhất 2 đội (' + n + ' đội không đủ cho ' + gc + ' bảng).' };
  return { ok: true, reason: 'ok' };
}
function normalizeClub(c) { return String(c == null ? '' : c).trim().toLowerCase(); }

function normalizeSeed(value) {
  var n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

function sortById(teams) {
  return teams.slice().sort(function(a, b) { return String(a.id).localeCompare(String(b.id)); });
}

function orderTeamsForDraw(teams) {
  return teams.slice().sort(function(a, b) {
    var sa = normalizeSeed(a.seed) || Infinity, sb = normalizeSeed(b.seed) || Infinity;
    if (sa !== sb) return sa < sb ? -1 : 1;
    var d = (Number(b.elo) || 0) - (Number(a.elo) || 0);
    return d !== 0 ? d : String(a.id).localeCompare(String(b.id));
  });
}

function findDuplicateSeeds(teams) {
  var seeds = teams.map(function(t) { return normalizeSeed(t.seed); }).filter(Boolean);
  return seeds.filter(function(s, i) { return seeds.indexOf(s) === i && seeds.lastIndexOf(s) !== i; })
    .sort(function(a, b) { return a - b; });
}

// teams: [{id, elo, clubs:[string], seed}]. Teams are ordered by orderTeamsForDraw (or shuffled when
// method is 'random', which ignores seeds and has no pots) and split into pots of `groupCount`;
// pot 1 goes A, B, C… in order, later pots are drawn with the seed and placed to avoid two
// teams of the same club in one group when avoidSameClub is on (best of several seeded tries).
function planGroupDraw(opts) {
  var teams = (opts && opts.teams) || [];
  var gc = opts.groupCount;
  var check = validateGroupCount(teams.length, gc);
  if (!check.ok) return { ok: false, reason: check.reason };
  var random = opts.method === 'random';
  var duplicates = random ? [] : findDuplicateSeeds(teams);
  if (duplicates.length) return { ok: false, reason: 'Trùng số hạt giống: ' + duplicates.join(', ') + '. Hãy sửa trong tab Đội rồi bốc lại.' };
  var rng = mulberry32(hashSeed(opts.seed));
  var avoid = !!opts.avoidSameClub;
  var sorted = random ? seededShuffle(sortById(teams), rng) : orderTeamsForDraw(teams);
  var groups = [];
  for (var g = 0; g < gc; g++) groups.push({ name: groupLabel(g), order: g + 1, teamIds: [], pots: [], clubs: {} });
  var clubsOf = {};
  teams.forEach(function(t) {
    clubsOf[t.id] = teamClubKeys(t);
  });
  function clashes(group, teamId) {
    return clubsOf[teamId].filter(function(c) { return group.clubs[c]; });
  }
  function place(group, teamId, pot) {
    group.teamIds.push(teamId);
    group.pots.push(pot);
    clubsOf[teamId].forEach(function(c) { group.clubs[c] = (group.clubs[c] || 0) + 1; });
  }
  for (var p = 0; p * gc < sorted.length; p++) {
    var pot = sorted.slice(p * gc, (p + 1) * gc).map(function(t) { return t.id; });
    if (p === 0) { pot.forEach(function(id, i) { place(groups[i], id, 1); }); continue; }
    var best = null;
    var tries = avoid ? 40 : 1;
    for (var attempt = 0; attempt < tries; attempt++) {
      var drawn = seededShuffle(pot, rng);
      var order = seededShuffle(groups.map(function(_, i) { return i; }), rng);
      var used = {}, assign = [], conflicts = 0;
      drawn.forEach(function(id) {
        var pick = -1;
        for (var k = 0; k < order.length; k++) {
          var gi = order[k];
          if (used[gi]) continue;
          if (!avoid || clashes(groups[gi], id).length === 0) { pick = gi; break; }
        }
        if (pick === -1) {
          for (var k2 = 0; k2 < order.length; k2++) { if (!used[order[k2]]) { pick = order[k2]; break; } }
          if (clashes(groups[pick], id).length) conflicts++;
        }
        used[pick] = true;
        assign.push([pick, id]);
      });
      if (!best || conflicts < best.conflicts) best = { conflicts: conflicts, assign: assign };
      if (conflicts === 0) break;
    }
    best.assign.forEach(function(pair) { place(groups[pair[0]], pair[1], p + 1); });
  }
  var clubConflicts = [];
  groups.forEach(function(gr) {
    Object.keys(gr.clubs).forEach(function(c) {
      if (gr.clubs[c] > 1) clubConflicts.push({ group: gr.name, club: c, count: gr.clubs[c] });
    });
  });
  return {
    ok: true,
    seed: String(opts.seed),
    groupCount: gc,
    groups: groups.map(function(gr) { return { name: gr.name, order: gr.order, teamIds: gr.teamIds, pots: random ? [] : gr.pots }; }),
    clubConflicts: clubConflicts
  };
}

// Round-robin (circle method). Returns [{round, match_number, a, b}] with byes removed.
function buildRoundRobin(teamIds) {
  var ids = (teamIds || []).slice();
  if (ids.length < 2) return [];
  if (ids.length % 2 === 1) ids.push(null);
  var n = ids.length, out = [], num = 0;
  var arr = ids.slice();
  for (var r = 0; r < n - 1; r++) {
    for (var i = 0; i < n / 2; i++) {
      var a = arr[i], b = arr[n - 1 - i];
      if (a !== null && b !== null) out.push({ round: r + 1, match_number: ++num, a: a, b: b });
    }
    arr = [arr[0]].concat([arr[n - 1]], arr.slice(1, n - 1));
  }
  return out;
}

function knockoutRoundType(teamsInRound) {
  if (teamsInRound <= 2) return 'final';
  if (teamsInRound === 4) return 'semifinal';
  if (teamsInRound === 8) return 'quarterfinal';
  return 'round_of_' + teamsInRound;
}
function standardBracketOrder(size) {
  var pos = [1, 2];
  while (pos.length < size) {
    var len = pos.length * 2, next = [];
    pos.forEach(function(s) { next.push(s, len + 1 - s); });
    pos = next;
  }
  return pos;
}

// slots: [teamId | null] in bracket order; null is a bye. Losers of the two semifinals go to the
// third-place match when thirdPlace is on and both semifinals are really played.
function buildKnockoutMatches(slots, opts) {
  var matches = [];
  var size = slots.length;
  var rounds = Math.round(Math.log(size) / Math.log(2));
  var carry = slots.map(function(s) { return s ? { team: s } : null; });
  for (var ri = 0; ri < rounds; ri++) {
    var teamsInRound = size / Math.pow(2, ri);
    var nextCarry = [];
    for (var k = 0; k < teamsInRound / 2; k++) {
      var A = carry[2 * k], B = carry[2 * k + 1];
      var key = 'r' + (ri + 1) + 'm' + (k + 1);
      var nextKey = ri + 1 < rounds ? 'r' + (ri + 2) + 'm' + (Math.floor(k / 2) + 1) : null;
      var nextSlot = k % 2 === 0 ? 'a' : 'b';
      if (ri === 0 && (!A || !B)) {
        nextCarry.push(A || B); // bye: the present team advances without a match
        continue;
      }
      matches.push({
        key: key,
        round_type: knockoutRoundType(teamsInRound),
        round_index: ri + 1,
        bracket_pos: k + 1,
        team_a_id: A && A.team ? A.team : null,
        team_b_id: B && B.team ? B.team : null,
        next_key: nextKey,
        next_slot: nextKey ? nextSlot : null
      });
      nextCarry.push({ team: null, match: key });
    }
    carry = nextCarry;
  }
  var semifinals = matches.filter(function(m) { return m.round_type === 'semifinal'; });
  if (opts && opts.thirdPlace && semifinals.length === 2) {
    semifinals.forEach(function(m) { m.loser_next_key = 'third'; m.loser_next_slot = m.bracket_pos === 1 ? 'a' : 'b'; });
    matches.push({
      key: 'third', round_type: 'third_place', round_index: rounds, bracket_pos: 2,
      team_a_id: null, team_b_id: null, next_key: null, next_slot: null
    });
  }
  return matches;
}

// standingsByGroup: [[regId rank1, rank2, …] per group in group order].
// 1 group: top 4 (or fewer) qualify. Several groups: top `advancePerGroup` (default 2) each.
// Bracket size is the next power of two; missing seats are byes for the top seeds (the seed goes
// straight into its next-round slot, no match is created). First-round same-group pairings are
// swapped away. Every match carries next_key/next_slot so the winner can be advanced.
function planKnockout(opts) {
  var sbg = (opts && opts.standingsByGroup) || [];
  var per = opts.advancePerGroup || 2;
  var seeds = [];
  if (sbg.length === 1) {
    sbg[0].slice(0, 4).forEach(function(id, r) { seeds.push({ id: id, group: 0, rank: r + 1 }); });
  } else {
    for (var r = 0; r < per; r++) {
      sbg.forEach(function(list, g) { if (list[r]) seeds.push({ id: list[r], group: g, rank: r + 1 }); });
    }
  }
  if (seeds.length < 2) return { ok: false, reason: 'Cần ít nhất 2 đội đi tiếp để tạo vòng loại trực tiếp.' };
  var size = knockoutSize(seeds.length);
  var order = standardBracketOrder(size);
  var slots = order.map(function(s) { return s <= seeds.length ? seeds[s - 1] : null; });
  // Avoid same-group pairs in the first round by swapping lower-ranked teams between pairs.
  for (var m = 0; m < size / 2; m++) {
    var x = slots[2 * m], y = slots[2 * m + 1];
    if (!x || !y || x.group !== y.group || sbg.length === 1) continue;
    for (var m2 = 0; m2 < size / 2; m2++) {
      if (m2 === m) continue;
      var x2 = slots[2 * m2], y2 = slots[2 * m2 + 1];
      if (!x2 || !y2) continue;
      if (y2.group !== x.group && y.group !== x2.group) {
        slots[2 * m + 1] = y2; slots[2 * m2 + 1] = y; break;
      }
    }
  }
  var matches = buildKnockoutMatches(slots.map(function(s) { return s && s.id; }), { thirdPlace: opts.thirdPlace });
  var byes = size - seeds.length;
  return { ok: true, bracketSize: size, qualifiers: seeds.map(function(s) { return s.id; }), byes: byes, matches: matches };
}

// Which slot of which next match the winner of `match` goes into (null when there is none).
function getKnockoutAdvancement(match, winnerId) {
  if (!match || !match.next_match_id || !winnerId) return null;
  return { nextMatchId: match.next_match_id, field: match.next_slot === 'b' ? 'team_b_id' : 'team_a_id', value: winnerId };
}

// Same as getKnockoutAdvancement, for the losing team of a semifinal.
function getLoserAdvancement(match, winnerId) {
  if (!match || !match.loser_next_match_id || !winnerId) return null;
  if (winnerId !== match.team_a_id && winnerId !== match.team_b_id) return null;
  var loserId = winnerId === match.team_a_id ? match.team_b_id : match.team_a_id;
  return { nextMatchId: match.loser_next_match_id, field: match.loser_next_slot === 'b' ? 'team_b_id' : 'team_a_id', value: loserId };
}

// Group standings: wins, then head-to-head (two-way tie), point difference, points scored, id.
function calcGroupStandings(regs, gMatches) {
  var map = {};
  (regs || []).forEach(function(r) { map[r.id] = { regId: r.id, wins: 0, losses: 0, ptsFor: 0, ptsAgainst: 0 }; });
  var done = (gMatches || []).filter(function(m) { return m.status === 'completed'; });
  done.forEach(function(m) {
    if (map[m.team_a_id]) {
      map[m.team_a_id].ptsFor += m.score_a || 0;
      map[m.team_a_id].ptsAgainst += m.score_b || 0;
      if (m.winner_id === m.team_a_id) map[m.team_a_id].wins++; else map[m.team_a_id].losses++;
    }
    if (map[m.team_b_id]) {
      map[m.team_b_id].ptsFor += m.score_b || 0;
      map[m.team_b_id].ptsAgainst += m.score_a || 0;
      if (m.winner_id === m.team_b_id) map[m.team_b_id].wins++; else map[m.team_b_id].losses++;
    }
  });
  var rows = Object.keys(map).map(function(k) { return map[k]; });
  var tiedCount = {};
  rows.forEach(function(r) { tiedCount[r.wins] = (tiedCount[r.wins] || 0) + 1; });
  function headToHead(a, b) {
    var m = done.filter(function(x) {
      return (x.team_a_id === a.regId && x.team_b_id === b.regId) || (x.team_a_id === b.regId && x.team_b_id === a.regId);
    })[0];
    if (!m) return 0;
    return m.winner_id === a.regId ? -1 : m.winner_id === b.regId ? 1 : 0;
  }
  return rows.sort(function(a, b) {
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (tiedCount[a.wins] === 2) { var h = headToHead(a, b); if (h !== 0) return h; }
    var d = (b.ptsFor - b.ptsAgainst) - (a.ptsFor - a.ptsAgainst);
    if (d !== 0) return d;
    if (b.ptsFor !== a.ptsFor) return b.ptsFor - a.ptsFor;
    return String(a.regId).localeCompare(String(b.regId));
  });
}

// ---- Formats ----
var DRAW_FORMATS = ['round_robin', 'groups_knockout', 'knockout'];
var DRAW_METHODS = ['seeded', 'random', 'manual'];
var MAX_ROUND_ROBIN_TEAMS = 12;
var MAX_KNOCKOUT_TEAMS = 64;
// Everything is saved in one Firestore write of at most 500 documents, groups and event included.
var MAX_DRAW_MATCHES = 480;

// Events created before formats existed have none of these fields: they keep the old behaviour.
function getEventSettings(ev) {
  ev = ev || {};
  return {
    format: DRAW_FORMATS.indexOf(ev.format) >= 0 ? ev.format : 'groups_knockout',
    thirdPlace: ev.third_place === true,
    advancePerGroup: ev.advance_per_group === 1 ? 1 : 2,
    drawMethod: DRAW_METHODS.indexOf(ev.draw_method) >= 0 ? ev.draw_method : 'seeded'
  };
}

function advancingPerGroup(settings, groupCount) {
  if (settings.format === 'round_robin') return 0;
  return groupCount === 1 ? 4 : settings.advancePerGroup;
}

function groupSizes(teamCount, groupCount) {
  var sizes = [];
  for (var g = 0; g < groupCount; g++) sizes.push(Math.floor(teamCount / groupCount) + (g < teamCount % groupCount ? 1 : 0));
  return sizes;
}

function countDrawMatches(opts) {
  var qualifiers = opts.teamCount, group = 0;
  if (opts.format !== 'knockout') {
    var groupCount = opts.format === 'round_robin' ? 1 : opts.groupCount;
    var advance = advancingPerGroup(opts, groupCount);
    qualifiers = 0;
    groupSizes(opts.teamCount, groupCount).forEach(function(size) {
      group += size * (size - 1) / 2;
      qualifiers += Math.min(size, advance);
    });
  }
  var knockout = qualifiers < 2 ? 0 : qualifiers - 1 + (opts.thirdPlace && qualifiers >= 4 ? 1 : 0);
  return { group: group, knockout: knockout, total: group + knockout };
}

function validateDraw(opts) {
  var n = opts.teamCount;
  if (opts.format === 'round_robin') {
    if (n < 2 || n > MAX_ROUND_ROBIN_TEAMS) return { ok: false, reason: 'Vòng tròn cần từ 2 đến ' + MAX_ROUND_ROBIN_TEAMS + ' đội (đang có ' + n + ').' };
  } else if (opts.format === 'knockout') {
    if (n < 2 || n > MAX_KNOCKOUT_TEAMS) return { ok: false, reason: 'Loại trực tiếp cần từ 2 đến ' + MAX_KNOCKOUT_TEAMS + ' đội (đang có ' + n + ').' };
  } else {
    if (n < 4) return { ok: false, reason: 'Chia bảng + loại trực tiếp cần ít nhất 4 đội (đang có ' + n + ').' };
    var check = validateGroupCount(n, opts.groupCount);
    if (!check.ok) return check;
  }
  var total = countDrawMatches(opts).total;
  if (total > MAX_DRAW_MATCHES) return { ok: false, reason: 'Quá nhiều trận (' + total + '). Hãy tăng số bảng.' };
  return { ok: true, reason: 'ok' };
}

// ---- Draw drafts ----
// A draft is what the organiser sees before confirming; nothing in it is saved yet.
//   {format, method, seed, adjusted, groups: [{name, order, teamIds, pots}] | null, slots: [id | null] | null, byes: [slot index]}
// Knockout slots are in bracket order: slots 2k and 2k+1 meet in the first round. A bye slot stays null.
function planDraw(opts) {
  var teams = opts.teams || [];
  var groupCount = opts.format === 'round_robin' ? 1 : opts.groupCount;
  var check = validateDraw({ format: opts.format, teamCount: teams.length, groupCount: groupCount, advancePerGroup: opts.advancePerGroup });
  if (!check.ok) return { ok: false, reason: check.reason };
  var manual = opts.method === 'manual';
  var draft = { format: opts.format, method: opts.method, seed: manual ? null : String(opts.seed), adjusted: false, groups: null, slots: null, byes: [] };
  if (opts.format === 'knockout') {
    var knockout = planKnockoutSlots(opts);
    if (!knockout.ok) return knockout;
    draft.slots = knockout.slots;
    draft.byes = knockout.byes;
    return { ok: true, draft: draft };
  }
  if (manual) {
    draft.groups = groupSizes(teams.length, groupCount).map(function(size, g) {
      return { name: groupLabel(g), order: g + 1, teamIds: emptySlots(size), pots: [] };
    });
    return { ok: true, draft: draft };
  }
  var plan = planGroupDraw({ teams: teams, groupCount: groupCount, seed: opts.seed, avoidSameClub: opts.avoidSameClub, method: opts.method });
  if (!plan.ok) return plan;
  draft.groups = plan.groups;
  return { ok: true, draft: draft };
}

function emptySlots(count) {
  var out = [];
  for (var i = 0; i < count; i++) out.push(null);
  return out;
}

function knockoutSize(teamCount) {
  var size = 2;
  while (size < teamCount) size *= 2;
  return size;
}

function teamClubKeys(team) {
  return (team.clubs || []).map(normalizeClub).filter(function(c, i, all) { return c && all.indexOf(c) === i; });
}

// Ranks are placed with standardBracketOrder, so ranks 1 and 2 can only meet in the final and the top
// ranks get the byes. Teams with a seed number never move. The others are shuffled only inside a block
// of ranks of the same tier (3-4, 5-8, 9-16…) that all have, or all lack, a bye; for a random draw
// every team is one block. avoidSameClub keeps the try with the fewest first-round club clashes.
function planKnockoutSlots(opts) {
  var teams = opts.teams;
  var random = opts.method === 'random';
  var size = knockoutSize(teams.length);
  var order = standardBracketOrder(size);
  var byes = [];
  order.forEach(function(rank, slot) { if (rank > teams.length) byes.push(slot); });
  if (opts.method === 'manual') return { ok: true, slots: emptySlots(size), byes: byes };
  var duplicates = random ? [] : findDuplicateSeeds(teams);
  if (duplicates.length) return { ok: false, reason: 'Trùng số hạt giống: ' + duplicates.join(', ') + '. Hãy sửa trong tab Đội rồi bốc lại.' };

  var ranked = random ? sortById(teams) : orderTeamsForDraw(teams);
  var blocks = {};
  ranked.forEach(function(team, i) {
    if (!random && normalizeSeed(team.seed)) return;
    var block = random ? 'all' : knockoutTier(i + 1) + (i < byes.length ? 'bye' : '');
    (blocks[block] = blocks[block] || []).push(i);
  });
  var movable = Object.keys(blocks).map(function(k) { return blocks[k]; });

  var opponent = {};
  for (var s = 0; s < size; s += 2) {
    opponent[order[s] - 1] = order[s + 1] - 1;
    opponent[order[s + 1] - 1] = order[s] - 1;
  }
  var clubs = {};
  teams.forEach(function(t) { clubs[t.id] = teamClubKeys(t); });
  function clash(list, i) {
    var a = list[i], b = list[opponent[i]];
    return a && b && clubs[a.id].some(function(c) { return clubs[b.id].indexOf(c) >= 0; }) ? 1 : 0;
  }
  function countClashes(list) {
    var twice = 0;
    list.forEach(function(_, i) { twice += clash(list, i); });
    return twice / 2;
  }
  function swap(list, i, j) { var t = list[i]; list[i] = list[j]; list[j] = t; }
  function reduceClashes(list) {
    var improved = true;
    while (improved) {
      improved = false;
      movable.forEach(function(block) {
        for (var x = 0; x < block.length; x++) {
          for (var y = x + 1; y < block.length; y++) {
            var i = block[x], j = block[y];
            if (opponent[i] === j) continue;
            var before = clash(list, i) + clash(list, j);
            if (!before) continue;
            swap(list, i, j);
            if (clash(list, i) + clash(list, j) < before) improved = true;
            else swap(list, i, j);
          }
        }
      });
    }
  }

  var rng = mulberry32(hashSeed(opts.seed));
  var best = null, bestClashes = Infinity;
  for (var attempt = 0; attempt < (opts.avoidSameClub ? 40 : 1) && bestClashes > 0; attempt++) {
    var list = ranked.slice();
    movable.forEach(function(block) {
      var drawn = seededShuffle(block, rng);
      block.forEach(function(position, k) { list[position] = ranked[drawn[k]]; });
    });
    if (opts.avoidSameClub) reduceClashes(list);
    var clashes = countClashes(list);
    if (clashes < bestClashes) { best = list; bestClashes = clashes; }
  }
  return { ok: true, slots: order.map(function(rank) { return best[rank - 1] ? best[rank - 1].id : null; }), byes: byes };
}

function knockoutTier(rank) {
  var tier = 1;
  while (tier < rank) tier *= 2;
  return tier;
}

// [{where, club, teamIds}]: teams of one club in the same group, or meeting in the first knockout round.
function listClubConflicts(draft, teams) {
  var byId = {};
  teams.forEach(function(t) { byId[t.id] = t; });
  function sharedClubs(teamIds) {
    var seen = {}, keys = [];
    teamIds.forEach(function(id) {
      if (!byId[id]) return;
      teamClubKeys(byId[id]).forEach(function(key) {
        if (!seen[key]) {
          var name = byId[id].clubs.filter(function(c) { return normalizeClub(c) === key; })[0];
          seen[key] = { club: String(name).trim(), teamIds: [] };
          keys.push(key);
        }
        seen[key].teamIds.push(id);
      });
    });
    return keys.map(function(k) { return seen[k]; }).filter(function(c) { return c.teamIds.length > 1; });
  }
  var out = [];
  if (draft.groups) {
    draft.groups.forEach(function(g) {
      sharedClubs(g.teamIds).forEach(function(c) { out.push({ where: g.name, club: c.club, teamIds: c.teamIds }); });
    });
    return out;
  }
  for (var i = 0; i < draft.slots.length; i += 2) {
    var shared = sharedClubs([draft.slots[i], draft.slots[i + 1]])[0];
    if (shared) out.push({ where: 'Vòng đầu', club: shared.club, teamIds: shared.teamIds });
  }
  return out;
}

// Positions in a draft: {group: index in draft.groups, or null for a knockout slot, index}.
function draftList(draft, pos) { return pos.group === null ? draft.slots : draft.groups[pos.group].teamIds; }
function isByeSlot(draft, pos) { return pos.group === null && draft.byes.indexOf(pos.index) >= 0; }
function copyDraft(draft) {
  return Object.assign({}, draft, {
    groups: draft.groups && draft.groups.map(function(g) { return Object.assign({}, g, { teamIds: g.teamIds.slice(), pots: g.pots.slice() }); }),
    slots: draft.slots && draft.slots.slice(),
    byes: draft.byes.slice()
  });
}

function swapDrawTeams(draft, posA, posB) {
  if (isByeSlot(draft, posA) || isByeSlot(draft, posB)) return draft;
  if (posA.group === posB.group && posA.index === posB.index) return draft;
  var next = copyDraft(draft);
  function exchange(listA, listB) {
    var t = listA[posA.index]; listA[posA.index] = listB[posB.index]; listB[posB.index] = t;
  }
  exchange(draftList(next, posA), draftList(next, posB));
  if (next.groups && next.groups[posA.group].pots.length) exchange(next.groups[posA.group].pots, next.groups[posB.group].pots);
  next.adjusted = draft.method !== 'manual';
  return next;
}

function findDrawTeam(draft, teamId) {
  if (draft.slots) {
    var slot = draft.slots.indexOf(teamId);
    return slot < 0 ? null : { group: null, index: slot };
  }
  for (var g = 0; g < draft.groups.length; g++) {
    var i = draft.groups[g].teamIds.indexOf(teamId);
    if (i >= 0) return { group: g, index: i };
  }
  return null;
}

// A team that already has a place trades places; a new team takes the slot and its occupant becomes unplaced.
function placeDrawTeam(draft, teamId, pos) {
  if (isByeSlot(draft, pos)) return draft;
  var current = findDrawTeam(draft, teamId);
  if (current) return swapDrawTeams(draft, current, pos);
  var next = copyDraft(draft);
  draftList(next, pos)[pos.index] = teamId;
  next.adjusted = draft.method !== 'manual';
  return next;
}

function checkDraft(draft, teams) {
  var placed = draft.slots
    ? draft.slots.filter(function(_, i) { return draft.byes.indexOf(i) < 0; })
    : draft.groups.reduce(function(all, g) { return all.concat(g.teamIds); }, []);
  var ids = teams.map(function(t) { return t.id; });
  var missing = ids.filter(function(id) { return placed.indexOf(id) < 0; });
  var filled = placed.filter(Boolean);
  var valid = filled.every(function(id, i) { return ids.indexOf(id) >= 0 && filled.indexOf(id) === i; });
  if (!valid) return { ok: false, reason: 'Danh sách đội đã đổi. Hãy bốc lại.', missing: missing };
  if (missing.length) return { ok: false, reason: 'Còn ' + missing.length + ' đội chưa xếp.', missing: missing };
  if (filled.length !== placed.length) return { ok: false, reason: 'Còn ô trống. Hãy bốc lại.', missing: [] };
  return { ok: true, reason: 'ok', missing: [] };
}

// ---- Documents to save ----
// newId(collection) returns a fresh document id.
function buildKnockoutSave(plannedMatches, opts) {
  var ids = {};
  plannedMatches.forEach(function(pm) { ids[pm.key] = opts.newId('matches'); });
  var finalKey = plannedMatches.filter(function(pm) { return pm.round_type === 'final'; })[0].key;
  return {
    matches: plannedMatches.map(function(pm) {
      var data = {
        event_id: opts.eventId, group_id: null, round_type: pm.round_type, round_index: pm.round_index, bracket_pos: pm.bracket_pos,
        team_a_id: pm.team_a_id, team_b_id: pm.team_b_id,
        next_match_id: pm.next_key ? ids[pm.next_key] : null, next_slot: pm.next_slot || null,
        court_number: null, scheduled_time: null, score_a: null, score_b: null, winner_id: null,
        status: 'scheduled', bracket_revision: opts.revision
      };
      if (pm.loser_next_key) {
        data.loser_next_match_id = ids[pm.loser_next_key];
        data.loser_next_slot = pm.loser_next_slot;
      }
      return { id: ids[pm.key], data: data };
    }),
    eventUpdate: {
      knockout_generated: true,
      knockout_match_ids: plannedMatches.map(function(pm) { return ids[pm.key]; }),
      final_match_id: ids[finalKey]
    }
  };
}

function buildDrawSave(draft, opts) {
  var eventUpdate = {
    draw_seed: draft.seed, draw_group_count: draft.groups ? draft.groups.length : null, draw_algo_version: 2,
    draw_method: draft.method, draw_adjusted: draft.adjusted,
    bracket_revision: opts.revision, knockout_generated: false, knockout_match_ids: [], final_match_id: null
  };
  if (draft.format === 'groups_knockout' && opts.advancePerGroup) eventUpdate.advance_per_group = opts.advancePerGroup;
  if (draft.slots) {
    var knockout = buildKnockoutSave(buildKnockoutMatches(draft.slots, { thirdPlace: opts.thirdPlace }), opts);
    return { groups: [], matches: knockout.matches, eventUpdate: Object.assign(eventUpdate, knockout.eventUpdate) };
  }
  var groups = [], matches = [];
  draft.groups.forEach(function(g) {
    var groupId = opts.newId('groups');
    groups.push({
      id: groupId,
      data: { event_id: opts.eventId, name: g.name, group_order: g.order, team_ids: g.teamIds.slice(), seed_pot: g.pots.slice(), bracket_revision: opts.revision }
    });
    buildRoundRobin(g.teamIds).forEach(function(rr) {
      matches.push({
        id: opts.newId('matches'),
        data: {
          event_id: opts.eventId, group_id: groupId, round_type: 'group', round: rr.round, match_number: rr.match_number,
          team_a_id: rr.a, team_b_id: rr.b, court_number: null, scheduled_time: null,
          score_a: null, score_b: null, winner_id: null, status: 'scheduled', bracket_revision: opts.revision
        }
      });
    });
  });
  return { groups: groups, matches: matches, eventUpdate: eventUpdate };
}

function formatSummary(settings, teamCount, groupCount) {
  var text = teamCount + ' đội · ';
  if (settings.format === 'round_robin') return text + 'Vòng tròn';
  if (settings.format === 'knockout') {
    text += 'Loại trực tiếp';
  } else {
    text += 'Vòng bảng' + (groupCount > 0 ? ' (' + groupCount + ' bảng)' : '') + ' → Loại trực tiếp';
  }
  return text + (settings.thirdPlace ? ' · Có tranh hạng 3' : '');
}

var MATCH_STATE_LABELS = {
  waiting: 'Chờ đội',
  ready: 'Sẵn sàng',
  done: 'Đã xong'
};

function matchState(match) {
  if (match.status === 'completed') return 'done';
  return match.team_a_id && match.team_b_id ? 'ready' : 'waiting';
}

function matchProgress(matches) {
  var list = matches || [];
  return {
    done: list.filter(function(match) {
      return matchState(match) === 'done';
    }).length,
    total: list.length
  };
}

var KNOCKOUT_ROUND_ORDER = [64, 32, 16, 8, 4, 2].map(knockoutRoundType);
// Older tournaments have no round_index or bracket_pos: the round name then gives the order.
function knockoutColumns(matches) {
  var byType = {};
  var thirdPlace = null;
  (matches || []).forEach(function(m) {
    if (m.round_type === 'third_place') thirdPlace = m;
    else if (KNOCKOUT_ROUND_ORDER.indexOf(m.round_type) >= 0) (byType[m.round_type] = byType[m.round_type] || []).push(m);
  });
  var columns = KNOCKOUT_ROUND_ORDER.filter(function(type) { return byType[type]; }).map(function(type, i) {
    return { roundIndex: i, roundType: type, matches: byType[type].sort(function(a, b) { return (a.bracket_pos || 0) - (b.bracket_pos || 0); }) };
  });
  return { columns: columns, thirdPlace: thirdPlace };
}

function previewGroupKnockout(groupCount, settings) {
  var per = advancingPerGroup(settings, groupCount);

  var standings = [];
  var labels = {};
  for (var g = 0; g < groupCount; g++) {
    var group = [];
    for (var rank = 1; rank <= per; rank++) {
      var id = 'preview_' + g + '_' + rank;
      var prefix = rank === 1 ? 'Nhất' : rank === 2 ? 'Nhì' : 'Hạng ' + rank;
      labels[id] = prefix + ' ' + groupLabel(g).replace('Bảng', 'bảng');
      group.push(id);
    }
    standings.push(group);
  }

  var plan = planKnockout({
    standingsByGroup: standings,
    advancePerGroup: per,
    thirdPlace: settings.thirdPlace
  });

  if (!plan.ok) return [];

  return plan.matches.map(function(match) {
    return {
      round_type: match.round_type,
      a: labels[match.team_a_id] || null,
      b: labels[match.team_b_id] || null
    };
  });
}

function foldVietnamese(text) {
  var value = String(text == null ? '' : text).toLowerCase();
  var accents = [
    /[àáạảãâầấậẩẫăằắặẳẵ]/g,
    /[èéẹẻẽêềếệểễ]/g,
    /[ìíịỉĩ]/g,
    /[òóọỏõôồốộổỗơờớợởỡ]/g,
    /[ùúụủũưừứựửữ]/g,
    /[ỳýỵỷỹ]/g,
    /đ/g
  ];
  var replacements = ['a', 'e', 'i', 'o', 'u', 'y', 'd'];
  for (var i = 0; i < accents.length; i++) {
    value = value.replace(accents[i], replacements[i]);
  }
  return value.replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
}

function validateTournamentForm(form) {
  form = form || {};

  function fail(step, field, reason) {
    return { ok: false, step: step, field: field, reason: reason };
  }

  function present(value) {
    return value !== null && value !== undefined &&
      String(value).trim() !== '';
  }

  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var date = new Date(value + 'T00:00:00Z');
    return isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  if (!present(form.name)) {
    return fail(1, 'name', 'Vui lòng nhập tên giải.');
  }
  if (!validDate(String(form.start_date || ''))) {
    return fail(1, 'start_date', 'Vui lòng chọn ngày bắt đầu hợp lệ.');
  }
  if (present(form.end_date) &&
      (!validDate(String(form.end_date)) || form.end_date < form.start_date)) {
    return fail(1, 'end_date', 'Ngày kết thúc phải từ ngày bắt đầu trở đi.');
  }

  var courts = Number(form.court_count);
  if (!isFinite(courts) || courts < 1 || Math.floor(courts) !== courts) {
    return fail(1, 'court_count', 'Số sân phải là số nguyên từ 1 trở lên.');
  }
  if (!Array.isArray(form.events) || !form.events.length) {
    return fail(2, 'events', 'Vui lòng thêm ít nhất một nội dung thi đấu.');
  }

  var names = [];
  var eventTypes = [
    'mens_doubles', 'womens_doubles', 'mixed',
    'mens_singles', 'womens_singles'
  ];

  for (var i = 0; i < form.events.length; i++) {
    var event = form.events[i] || {};
    var path = 'events.' + i + '.';
    var name = foldVietnamese(event.name);

    if (!name) {
      return fail(2, path + 'name', 'Vui lòng nhập tên nội dung thi đấu.');
    }
    if (names.indexOf(name) >= 0) {
      return fail(2, path + 'name', 'Tên nội dung này đã có. Vui lòng đặt tên khác.');
    }
    names.push(name);

    if (eventTypes.indexOf(event.event_type) < 0) {
      return fail(2, path + 'event_type', 'Vui lòng chọn loại nội dung thi đấu.');
    }
    if (present(event.format) && DRAW_FORMATS.indexOf(event.format) < 0) {
      return fail(2, path + 'format', 'Vui lòng chọn thể thức thi đấu hợp lệ.');
    }

    var fields = ['rating_min', 'rating_max', 'max_players', 'entry_fee'];
    for (var j = 0; j < fields.length; j++) {
      var field = fields[j];
      if (!present(event[field])) continue;
      var number = Number(event[field]);

      if (!isFinite(number) || number < 0) {
        return fail(2, path + field, 'Vui lòng nhập số hợp lệ từ 0 trở lên.');
      }
      if (field === 'max_players' &&
          (number < 2 || Math.floor(number) !== number)) {
        return fail(2, path + field, 'Số đội tối đa phải là số nguyên từ 2 trở lên.');
      }
    }

    if (present(event.rating_min) && present(event.rating_max) &&
        Number(event.rating_min) > Number(event.rating_max)) {
      return fail(2, path + 'rating_min', 'Trình độ thấp nhất phải nhỏ hơn hoặc bằng trình độ cao nhất.');
    }
  }

  return { ok: true, step: null, field: null, reason: null };
}

function buildTournamentSave(form, ids, nowIso) {
  function text(value) {
    return String(value == null ? '' : value).trim();
  }

  function optionalNumber(value) {
    return value === null || value === undefined || text(value) === ''
      ? null : Number(value);
  }

  var startDate = text(form.start_date);

  return {
    tournament: {
      id: ids.tournament,
      data: {
        name: text(form.name),
        start_date: startDate,
        end_date: text(form.end_date) || startDate,
        venue: text(form.venue) || 'Sân AMZ Pickleball',
        court_count: Number(form.court_count),
        status: text(form.status) || 'open',
        description: text(form.description),
        created_at: nowIso
      }
    },
    events: (form.events || []).map(function(event, index) {
      var settings = getEventSettings(event);
      return {
        id: ids.events[index],
        data: {
          tournament_id: ids.tournament,
          name: text(event.name),
          event_type: event.event_type,
          status: 'open',
          rating_min: optionalNumber(event.rating_min),
          rating_max: optionalNumber(event.rating_max),
          max_players: optionalNumber(event.max_players),
          entry_fee: optionalNumber(event.entry_fee) || 0,
          format: settings.format,
          third_place: settings.format !== 'round_robin' && settings.thirdPlace,
          advance_per_group: settings.advancePerGroup
        }
      };
    })
  };
}

function matchSections(matches, groups) {
  var remaining = (matches || []).slice();
  var sections = [];
  var orderedGroups = (groups || []).slice().sort(function(a, b) {
    return (Number(a.group_order) || 0) - (Number(b.group_order) || 0) ||
      String(a.id).localeCompare(String(b.id));
  });
  var rounds = KNOCKOUT_ROUND_ORDER.slice();
  rounds.splice(rounds.indexOf(knockoutRoundType(2)), 0, 'third_place');

  function addSection(key, name, roundType, accepts) {
    var selected = [];
    var rest = [];
    remaining.forEach(function(match) {
      if (accepts(match)) selected.push(match);
      else rest.push(match);
    });
    remaining = rest;
    if (!selected.length) return;

    selected.sort(function(a, b) {
      return (Number(a.match_number) || 0) - (Number(b.match_number) || 0) ||
        (Number(a.bracket_pos) || 0) - (Number(b.bracket_pos) || 0) ||
        String(a.id).localeCompare(String(b.id));
    });
    sections.push({
      key: key,
      name: name,
      roundType: roundType,
      matches: selected
    });
  }

  orderedGroups.forEach(function(group) {
    addSection(group.id, group.name, 'group', function(match) {
      return match.round_type === 'group' && match.group_id === group.id;
    });
  });
  rounds.forEach(function(roundType) {
    addSection(roundType, '', roundType, function(match) {
      return match.round_type === roundType;
    });
  });
  addSection('other', 'Trận khác', 'group', function() {
    return true;
  });
  return sections;
}

function filterMatches(matches, mode) {
  return (matches || []).filter(function(match) {
    if (mode === 'done') return matchState(match) === 'done';
    if (mode === 'pending') return matchState(match) !== 'done';
    return true;
  });
}

function sortByTime(matches) {
  return (matches || []).slice().sort(function(a, b) {
    var timeA = a.scheduled_time || '';
    var timeB = b.scheduled_time || '';
    var noCourtA = a.court_number == null || a.court_number === '';
    var noCourtB = b.court_number == null || b.court_number === '';

    if (!timeA && timeB) return 1;
    if (timeA && !timeB) return -1;
    if (timeA !== timeB) return timeA < timeB ? -1 : 1;
    if (noCourtA !== noCourtB) return noCourtA ? 1 : -1;
    if (!noCourtA && Number(a.court_number) !== Number(b.court_number)) {
      return Number(a.court_number) - Number(b.court_number);
    }
    return String(a.id).localeCompare(String(b.id));
  });
}

function timeInputMode(match, tournament) {
  var time = (match && match.scheduled_time) || '';
  var start = (tournament && tournament.start_date) || '';
  var end = (tournament && tournament.end_date) || '';

  if (/^\d{4}-\d{2}-\d{2}$/.test(start) &&
      (!end || end === start) &&
      (!time || time.slice(0, 11) === start + 'T')) {
    return {
      type: 'time',
      date: start,
      value: time ? time.slice(11, 16) : ''
    };
  }
  return {
    type: 'datetime-local',
    date: '',
    value: time.slice(0, 16)
  };
}

function scheduledTime(mode, value) {
  if (value == null || value === '') return null;
  return mode.type === 'time' ? mode.date + 'T' + value : value;
}

function eventPodium(settings, matches, groups) {
  var list = matches || [];
  var teamIds = [];
  var finalMatch;
  var thirdPlace;
  var podium;

  if (settings && settings.format === 'round_robin') {
    if (!list.length || list.some(function(match) {
      return matchState(match) !== 'done';
    })) return [];

    list.forEach(function(match) {
      [match.team_a_id, match.team_b_id].forEach(function(id) {
        if (id != null && id !== '' && teamIds.indexOf(id) < 0) {
          teamIds.push(id);
        }
      });
    });
    return calcGroupStandings(teamIds.map(function(id) {
      return { id: id };
    }), list).slice(0, 3).map(function(row, index) {
      return { rank: index + 1, teamId: row.regId };
    });
  }

  finalMatch = list.filter(function(match) {
    return match.round_type === 'final';
  })[0];
  if (!finalMatch || matchState(finalMatch) !== 'done') return [];

  podium = [
    { rank: 1, teamId: finalMatch.winner_id },
    {
      rank: 2,
      teamId: finalMatch.winner_id === finalMatch.team_a_id
        ? finalMatch.team_b_id : finalMatch.team_a_id
    }
  ];
  thirdPlace = list.filter(function(match) {
    return match.round_type === 'third_place' && matchState(match) === 'done';
  })[0];
  if (thirdPlace) {
    podium.push({ rank: 3, teamId: thirdPlace.winner_id });
  }
  return podium;
}

// ---- Pairs written in one name: "An - Bình" ----
// Returns the two names, or null when the text is one person's name.
function splitPairName(text) {
  var parts = String(text == null ? '' : text).split(/[-–—/&+]/).map(function(part) { return part.trim().replace(/\s+/g, ' '); });
  return parts.length === 2 && parts.every(function(part) { return /^[a-zà-ỹđ]/i.test(part); }) ? parts : null;
}

// Finds or names the players of teams in one event. A name already playing in another team is a different
// person, so it gets a number: "Lê Trang (2)". `id` is null when the player has to be created.
function pairMemberResolver(players, registrations, eventId) {
  var busy = {}, created = {};
  function key(name) { return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
  registrations.forEach(function(r) {
    if (r.event_id === eventId && r.status !== 'rejected' && r.status !== 'merged') { busy[r.player_1_id] = true; busy[r.player_2_id] = true; }
  });
  return function(name) {
    for (var n = 1; ; n++) {
      var label = n === 1 ? name : name + ' (' + n + ')';
      if (created[key(label)]) continue;
      var player = players.find(function(p) { return key(p.full_name || p.name) === key(label); });
      if (player && busy[player.id]) continue;
      if (player) busy[player.id] = true; else created[key(label)] = true;
      return { id: player ? player.id : null, name: player ? player.full_name || player.name : label, renamed: n > 1 };
    }
  };
}
