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

var MAX_GROUPS = 16;
function groupLabel(index) { return 'Bảng ' + String.fromCharCode(65 + index); }
function suggestGroupCount(n) {
  if (n <= 4) return 1;
  if (n <= 8) return 2;
  if (n <= 12) return 3;
  if (n <= 16) return 4;
  // Up to 40 teams, 8 groups of 4 or 5 give a full bracket of 16 with the top two.
  return Math.min(n <= 40 ? 8 : MAX_GROUPS, Math.ceil(n / 4));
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
// opts.slots (when given): the first round was chosen by hand, team ids in bracket order with null for a bye.
function planKnockout(opts) {
  if (opts && opts.slots) return knockoutPlan(opts.slots, opts.slots.filter(Boolean), opts.thirdPlace);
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
  return knockoutPlan(placeSeeds(seeds, sbg.length > 1).map(function(s) { return s && s.id; }), seeds.map(function(s) { return s.id; }), opts.thirdPlace);
}

function knockoutPlan(slots, qualifiers, thirdPlace) {
  return {
    ok: true, bracketSize: slots.length, qualifiers: qualifiers, byes: slots.length - qualifiers.length, slots: slots,
    matches: buildKnockoutMatches(slots, { thirdPlace: thirdPlace })
  };
}

// seeds: [{id, group, rank}] best first; group is null when it is not known yet.
function placeSeeds(seeds, avoidSameGroup) {
  var size = knockoutSize(seeds.length);
  var slots = standardBracketOrder(size).map(function(s) { return s <= seeds.length ? seeds[s - 1] : null; });
  if (!avoidSameGroup) return slots;
  // Avoid same-group pairs in the first round by swapping lower-ranked teams between pairs.
  for (var m = 0; m < size / 2; m++) {
    var x = slots[2 * m], y = slots[2 * m + 1];
    if (!x || !y || x.group === null || x.group !== y.group) continue;
    for (var m2 = 0; m2 < size / 2; m2++) {
      if (m2 === m) continue;
      var x2 = slots[2 * m2], y2 = slots[2 * m2 + 1];
      if (!x2 || !y2) continue;
      if (y2.group !== x.group && y.group !== x2.group) {
        slots[2 * m + 1] = y2; slots[2 * m2 + 1] = y; break;
      }
    }
  }
  separateGroups(slots);
  return slots;
}

// Keeps teams of one group apart as long as possible by trading places between teams of the same rank.
function separateGroups(slots) {
  // Cost of the team at `i`: a meeting costs four times more for every round it comes earlier.
  function cost(i) {
    return slots.reduce(function(sum, other, j) {
      if (j === i || !other || other.group === null || other.group !== slots[i].group) return sum;
      var block = 2;
      while (Math.floor(i / block) !== Math.floor(j / block)) block *= 2;
      return sum + Math.pow(slots.length / block, 2);
    }, 0);
  }
  function trade(i, j) { var kept = slots[i]; slots[i] = slots[j]; slots[j] = kept; }
  for (var better = true; better;) {
    better = false;
    for (var i = 0; i < slots.length; i++) {
      for (var j = i + 1; j < slots.length; j++) {
        if (!slots[i] || !slots[j] || slots[i].rank < 2 || slots[i].rank !== slots[j].rank) continue;
        var before = cost(i) + cost(j);
        trade(i, j);
        if (cost(i) + cost(j) < before) better = true;
        else trade(i, j);
      }
    }
  }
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
// The games of a match scored as games won (2-1); [] for a match of one game.
// Games left over from a corrected result no longer agree with the score and are ignored.
function matchGames(match) {
  var games = Array.isArray(match.games) ? match.games : [], wins = { a: 0, b: 0 };
  games.forEach(function(g) { wins[g.a > g.b ? 'a' : 'b']++; });
  return games.length > 1 && wins.a === match.score_a && wins.b === match.score_b ? games : [];
}

// Points of a match for the difference column.
function matchPoints(match) {
  return matchGames(match).reduce(function(sum, g) { return { a: sum.a + g.a, b: sum.b + g.b }; }, matchGames(match).length ? { a: 0, b: 0 } : { a: match.score_a || 0, b: match.score_b || 0 });
}

// `out`: {team id: reason} for teams that withdrew, retired or were forfeited. Rule 15.B.4.a: none of their results count
// for anybody, and they rank last.
function calcGroupStandings(regs, gMatches, out) {
  out = out || {};
  var map = {};
  (regs || []).forEach(function(r) { map[r.id] = { regId: r.id, wins: 0, losses: 0, ptsFor: 0, ptsAgainst: 0 }; });
  var done = (gMatches || []).filter(function(m) { return m.status === 'completed' && !out[m.team_a_id] && !out[m.team_b_id]; });
  done.forEach(function(m) {
    var points = matchPoints(m);
    if (map[m.team_a_id]) {
      map[m.team_a_id].ptsFor += points.a;
      map[m.team_a_id].ptsAgainst += points.b;
      if (m.winner_id === m.team_a_id) map[m.team_a_id].wins++; else map[m.team_a_id].losses++;
    }
    if (map[m.team_b_id]) {
      map[m.team_b_id].ptsFor += points.b;
      map[m.team_b_id].ptsAgainst += points.a;
      if (m.winner_id === m.team_b_id) map[m.team_b_id].wins++; else map[m.team_b_id].losses++;
    }
  });
  var rows = Object.keys(map).map(function(k) { return map[k]; });
  rows.forEach(function(r) { if (out[r.regId]) r.out = out[r.regId]; });
  var playing = rows.filter(function(r) { return !r.out; });
  return rankTied(playing, done, playing).concat(rows.filter(function(r) { return r.out; }));
}

// Wins and point difference of one team against the given opponents only.
function recordAgainst(id, opponents, done) {
  var total = { wins: 0, diff: 0 };
  done.forEach(function(m) {
    var side = m.team_a_id === id ? 'a' : m.team_b_id === id ? 'b' : '';
    if (!side || opponents.indexOf(side === 'a' ? m.team_b_id : m.team_a_id) < 0) return;
    var points = matchPoints(m);
    total.diff += side === 'a' ? points.a - points.b : points.b - points.a;
    if (m.winner_id === id) total.wins++;
  });
  return total;
}

// Matches won, then the tie-breakers of rule 15.B.4 in order. The first one that splits the tied teams ranks them; teams it
// leaves level start again among themselves.
function rankTied(tied, done, all) {
  if (tied.length < 2) return tied;
  var ids = tied.map(function(r) { return r.regId; });
  var above = all.map(function(r) { return r.wins; }).filter(function(w) { return w > tied[0].wins; });
  var next = all.filter(function(r) { return r.wins === Math.min.apply(null, above); }).map(function(r) { return r.regId; });
  var measures = [
    function(r) { return r.wins; },
    function(r) { return recordAgainst(r.regId, ids, done).wins; },
    function(r) { return r.ptsFor - r.ptsAgainst; },
    function(r) { return recordAgainst(r.regId, ids, done).diff; },
    function(r) { return recordAgainst(r.regId, next, done).diff; },
    function(r) { return r.ptsFor; }
  ];
  for (var i = 0; i < measures.length; i++) {
    var values = tied.map(measures[i]), levels = values.filter(function(v, k) { return values.indexOf(v) === k; }).sort(function(a, b) { return b - a; });
    if (levels.length > 1) return levels.reduce(function(list, v) { return list.concat(rankTied(tied.filter(function(r, k) { return values[k] === v; }), done, all)); }, []);
  }
  return tied.slice().sort(function(a, b) { return String(a.regId).localeCompare(String(b.regId)); });
}

// What has to happen when a team leaves: its open group matches are cancelled, or its next knockout opponent goes through.
function planWithdrawal(evMatches, teamId) {
  var mine = evMatches.filter(function(m) { return m.team_a_id === teamId || m.team_b_id === teamId; });
  var open = mine.filter(function(m) { return matchState(m) !== 'done'; }), played = mine.length - open.length;
  var kind = !mine.length ? 'none' : !evMatches.some(function(m) { return m.round_type !== 'group'; }) ? 'group' : null;
  if (!kind) {
    open = open.filter(function(m) { return m.round_type !== 'group'; }).slice(0, 1);
    kind = !open.length ? 'none' : matchState(open[0]) === 'ready' ? 'knockout' : 'waiting';
  }
  return { kind: kind, open: open, played: played };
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
    advancePerGroup: Number.isInteger(ev.advance_per_group) && ev.advance_per_group > 0 ? ev.advance_per_group : 2,
    knockoutSlots: Array.isArray(ev.knockout_slots) && ev.knockout_slots.length ? ev.knockout_slots.slice() : null,
    drawMethod: DRAW_METHODS.indexOf(ev.draw_method) >= 0 ? ev.draw_method : 'seeded'
  };
}

function advancingPerGroup(settings, groupCount) {
  if (settings.format === 'round_robin') return 0;
  return groupCount === 1 ? 4 : settings.advancePerGroup;
}

// Ranks of one group that go through directly; "Hạng 3 cao nhất" is only known once every group is finished.
function advancingRanks(settings, groupIndex, groupCount) {
  var ranks = [];
  if (settings.format !== 'round_robin' && settings.knockoutSlots) {
    settings.knockoutSlots.map(parseKnockoutSource).forEach(function(s) { if (s && s.group === groupIndex) ranks.push(s.rank); });
    return ranks.sort(function(a, b) { return a - b; });
  }
  for (var r = 1; r <= advancingPerGroup(settings, groupCount); r++) ranks.push(r);
  return ranks;
}

function groupSizes(teamCount, groupCount) {
  var sizes = [];
  for (var g = 0; g < groupCount; g++) sizes.push(Math.floor(teamCount / groupCount) + (g < teamCount % groupCount ? 1 : 0));
  return sizes;
}

function groupSizesText(teamCount, groupCount) {
  var big = teamCount % groupCount, small = Math.floor(teamCount / groupCount);
  return big ? big + ' bảng ' + (small + 1) + ' đội, ' + (groupCount - big) + ' bảng ' + small + ' đội' : 'mỗi bảng ' + small + ' đội';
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
    if (opts.knockoutSlots) qualifiers = opts.knockoutSlots.filter(Boolean).length;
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

// ---- The organiser's own group list ----
// Reads a table of cells (Excel, CSV or pasted text) written like the club's posters:
//   "BẢNG A - Sân 3", then "A1 An - Bình"; or one column per group; or the columns Bảng, Sân, VĐV 1, VĐV 2.
// Returns {groups: [{letter, court, teams: [{code, names}]}], problems, notes, ignored}.
function parseGroupList(table, doubles) {
  var byLetter = {}, coded = [], loose = [], ignored = [], problems = [], notes = [];
  var pending = [], columns = {}, current = null, courtColumn = -1, open = null;
  function group(letter) { return byLetter[letter] = byLetter[letter] || { letter: letter, court: null, teams: [] }; }
  function add(text, code, letter) {
    var raw = text.replace(/^[\s.:)|–—-]+|[\s|]+$/g, '').replace(/^\d+[.)]\s*/, '');
    if (!raw) return;
    var target = code || pending.shift() || null;
    var place = target ? target.charAt(0) : letter;
    if (!place) { ignored.push(raw); return; }
    var entry = { code: target, letter: place, text: raw };
    (target ? coded : loose).push(entry);
    open = /[-–—/&+]$/.test(raw) ? entry : null;
  }
  // "A1 An - Bình B1 Em - Giang" holds two teams; a code without a name waits for the next name.
  function readCodes(text, letter) {
    var parts = text.split(/(?:^|[\s|,;(])([A-P])\s?(\d{1,2})(?=$|[\s.:)|–—-])/);
    if (parts[0].trim()) {
      if (open) { open.text += ' ' + parts[0].trim(); open = null; }
      else add(parts[0], null, letter);
    }
    for (var i = 1; i < parts.length; i += 3) {
      var code = parts[i] + Number(parts[i + 1]);
      if (parts[i + 2].trim()) add(parts[i + 2], code); else pending.push(code);
    }
  }
  // Group headings are found without accents, then cut out of the text.
  function takeHeadings(text) {
    var folded = foldVietnamese(text), found = [], rest = '', from = 0, match;
    if (folded.length !== text.length) return { found: found, rest: text };
    var heading = /(^|[^a-z])bang\s*([a-p])(?![a-z0-9])(?:[^0-9a-z]*san\s*(?:so\s*)?(\d{1,2}))?/g;
    while ((match = heading.exec(folded))) {
      found.push({ letter: match[2].toUpperCase(), court: match[3] ? Number(match[3]) : null });
      rest += text.slice(from, match.index + match[1].length) + ' ';
      from = match.index + match[0].length;
    }
    return { found: found, rest: rest + text.slice(from) };
  }

  (table || []).forEach(function(cells) {
    var row = cells.map(function(c) { return String(c == null ? '' : c).normalize('NFC').replace(/\s+/g, ' ').trim(); });
    var filled = row.filter(Boolean);
    if (!filled.length) return;
    var headCourt = row.findIndex(function(c) { return foldVietnamese(c) === 'san'; });
    if (headCourt >= 0) { courtColumn = headCourt; return; }
    var headings = row.map(takeHeadings);
    var found = headings.reduce(function(all, x) { return all.concat(x.found); }, []);
    found.forEach(function(x) { var g = group(x.letter); if (x.court) g.court = x.court; });
    if (found.length) {
      open = null;
      columns = {};
      current = found.length === 1 ? found[0].letter : null;
      if (found.length > 1) headings.forEach(function(x, c) { if (x.found.length === 1) columns[c] = x.found[0].letter; });
    }
    var rowLetter = null, half = null;
    headings.forEach(function(x, c) {
      var text = x.rest.trim();
      if (!text || (x.found.length && !/[a-zà-ỹđ0-9]/i.test(text))) return;
      if (filled.length > 1 && !rowLetter && /^[A-P]$/i.test(text)) { rowLetter = text.toUpperCase(); group(rowLetter); return; }
      var court = /^(?:s[âa]n\s*)?(\d{1,2})$/i.exec(text);
      if (court) {
        var owner = rowLetter || current;
        if (owner && (c === courtColumn || /^s/i.test(text))) group(owner).court = Number(court[1]);
        return;
      }
      var column = Object.keys(columns).map(Number).filter(function(k) { return k <= c; }).pop();
      var letter = rowLetter || (column === undefined ? current : columns[column]);
      // Two cells with one name each make a team.
      if (doubles && filled.length > 1 && (letter || pending.length) && !open && !splitPairName(text) && !/[-–—/&+]$/.test(text) && !/(?:^|\s)[A-P]\s?\d{1,2}(?:$|[\s.:)])/.test(text)) {
        if (half) { add(half + ' - ' + text, null, letter); half = null; } else half = text;
        return;
      }
      readCodes(text, letter);
    });
    if (half) add(half, null, rowLetter || current);
  });

  // With codes in the list, a line without one is a title or a slogan.
  if (coded.length) { ignored = ignored.concat(loose.map(function(e) { return e.text; })); loose = []; }
  coded.concat(loose).forEach(function(e) {
    var names = doubles ? splitPairName(e.text) : [e.text];
    if (!e.code && (!names || /[!?]/.test(e.text))) { ignored.push(e.text); return; }
    var g = group(e.letter);
    var code = e.code || e.letter + (g.teams.length + 1);
    if (!names) problems.push(code + ': "' + e.text + '" chưa đủ hai tên.');
    g.teams.push({ code: code, names: names || [e.text] });
  });
  pending.forEach(function(code) { problems.push(code + ' chưa có tên.'); });

  var groups = Object.keys(byLetter).sort().map(function(k) { return byLetter[k]; });
  if (!coded.length && !loose.length) return { groups: [], problems: ['Không tìm thấy bảng nào. Mỗi bảng cần một dòng "Bảng A", bên dưới là tên các đội.'], notes: [], ignored: ignored };
  var codeOf = {}, courts = {};
  groups.forEach(function(g, i) {
    var letter = String.fromCharCode(65 + i);
    if (g.letter !== letter && !byLetter[letter]) problems.push('Thiếu bảng ' + letter + '.');
    g.teams.sort(function(a, b) { return a.code.slice(1) - b.code.slice(1); });
    var numbers = g.teams.map(function(t) { return Number(t.code.slice(1)); });
    for (var n = 1; n <= Math.max.apply(null, [0].concat(numbers)); n++) {
      var times = numbers.filter(function(x) { return x === n; }).length;
      if (!times && pending.indexOf(g.letter + n) < 0) problems.push('Thiếu ' + g.letter + n + '.');
      if (times > 1) problems.push(g.letter + n + ' xuất hiện ' + times + ' lần.');
    }
    if (g.teams.length < 2) problems.push('Bảng ' + g.letter + ' cần ít nhất 2 đội.');
    g.teams.forEach(function(t) {
      var key = teamNamesKey(t.names, true);
      if (codeOf[key]) problems.push(codeOf[key] + ' và ' + t.code + ' là cùng một đội.');
      codeOf[key] = t.code;
    });
    if (g.court) (courts[g.court] = courts[g.court] || []).push(g.letter);
  });
  Object.keys(courts).forEach(function(court) {
    if (courts[court].length > 1) notes.push('Bảng ' + courts[court].join(' và ') + ' cùng ở sân ' + court + '.');
  });
  var total = groups.reduce(function(sum, g) { return sum + g.teams.length * (g.teams.length - 1) / 2; }, 0);
  if (total > MAX_DRAW_MATCHES) problems.push('Quá nhiều trận (' + total + '). Hãy chia nhiều bảng hơn.');
  return { groups: groups, problems: problems, notes: notes, ignored: ignored };
}

// Two names in any order; the "(2)" given to namesakes does not count.
function teamNamesKey(names, exact) {
  return names.map(function(name) {
    var clean = String(name || '').normalize('NFC').trim().replace(/\s+/g, ' ').replace(/ \(\d+\)$/, '').toLowerCase();
    return exact ? clean : foldVietnamese(clean);
  }).sort().join('|');
}

// Finds the registered team of every listed team: same names first, then the same names without accents.
// regs: [{id, names}]. Returns {teamIds: [[id | null]] in the order of the list, leftover: [id]}.
function matchGroupList(listGroups, regs) {
  var left = regs.slice(), teamIds = listGroups.map(function(g) { return g.teams.map(function() { return null; }); });
  [true, false].forEach(function(exact) {
    listGroups.forEach(function(g, gi) {
      g.teams.forEach(function(t, ti) {
        if (teamIds[gi][ti]) return;
        var same = left.filter(function(r) { return teamNamesKey(r.names, exact) === teamNamesKey(t.names, exact); });
        if (!same.length || (!exact && same.length > 1)) return;
        teamIds[gi][ti] = same[0].id;
        left.splice(left.indexOf(same[0]), 1);
      });
    });
  });
  return { teamIds: teamIds, leftover: left.map(function(r) { return r.id; }) };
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
  if (draft.format === 'groups_knockout') eventUpdate.knockout_slots = opts.knockoutSlots || null;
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
          team_a_id: rr.a, team_b_id: rr.b, court_number: g.court || null, scheduled_time: null,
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

var ROUND_CODES = { quarterfinal: 'TK', semifinal: 'BK' };
// The bracket ready to draw: one cell per place of a full tree (null where nobody plays), each match with a
// short code and, for every slot, which match its team comes from.
function knockoutTree(matches) {
  var base = knockoutColumns(matches), early = 0;
  var tree = { columns: [], thirdPlace: null };
  function codeOf(cell) { return cell ? cell.code.replace('Trận', 'trận') : ''; }
  function from(word, cell) { return cell ? word + ' ' + codeOf(cell) : null; }
  base.columns.forEach(function(col, c) {
    var cells = [], previous = c > 0 ? tree.columns[c - 1].cells : [];
    for (var i = 0; i < Math.pow(2, base.columns.length - 1 - c); i++) cells.push(null);
    col.matches.forEach(function(m, i) {
      var pos = (m.bracket_pos || i + 1) - 1;
      cells[pos] = {
        match: m,
        code: col.roundType === 'final' ? 'CK' : ROUND_CODES[col.roundType] ? ROUND_CODES[col.roundType] + (i + 1) : 'Trận ' + (++early),
        fromA: from('Thắng', previous[2 * pos]),
        fromB: from('Thắng', previous[2 * pos + 1])
      };
    });
    tree.columns.push({ roundType: col.roundType, cells: cells });
  });
  if (base.thirdPlace) {
    var semifinals = (tree.columns.filter(function(col) { return col.roundType === 'semifinal'; })[0] || { cells: [] }).cells;
    tree.thirdPlace = { match: base.thirdPlace, code: 'Hạng 3', fromA: from('Thua', semifinals[0]), fromB: from('Thua', semifinals[1]) };
  }
  return tree;
}

// The team that skips the first round at cell `index`: it already sits in the next round.
function byeTeamId(tree, index) {
  var next = tree.columns[1] && tree.columns[1].cells[Math.floor(index / 2)];
  return next ? next.match[index % 2 ? 'team_b_id' : 'team_a_id'] || null : null;
}

// ---- First round chosen by hand ----
// Saved on the event as knockout_slots: one source per place, in bracket order (places 2k and 2k+1 meet).
//   'r1g0' = first of group A, 'r3b2' = second best third among the groups whose third has no place of its own, '' = nobody.
function parseKnockoutSource(source) {
  var m = /^r([1-9]\d?)([gb])(\d{1,2})$/.exec(source || '');
  return m ? { rank: Number(m[1]), group: m[2] === 'g' ? Number(m[3]) : null, best: m[2] === 'b' ? Number(m[3]) : null } : null;
}

function knockoutSourceLabel(source) {
  var s = parseKnockoutSource(source);
  if (!s) return '';
  if (s.best) return (s.rank === 1 ? 'Nhất bảng' : s.rank === 2 ? 'Nhì bảng' : 'Hạng ' + s.rank) + (s.best === 1 ? ' cao nhất' : ' cao thứ ' + s.best);
  return (s.rank === 1 ? 'Nhất' : s.rank === 2 ? 'Nhì' : 'Hạng ' + s.rank) + ' ' + groupLabel(s.group).replace('Bảng', 'bảng');
}

// Groups that still compete for a "best of this rank" place.
function openGroupsOfRank(slots, sizes, rank) {
  return sizes.map(function(_, g) { return g; }).filter(function(g) { return sizes[g] >= rank && slots.indexOf('r' + rank + 'g' + g) < 0; });
}
function countBest(slots, rank) {
  return slots.map(parseKnockoutSource).filter(function(s) { return s && s.best && s.rank === rank; }).length;
}

// sizes: number of teams in each group.
function checkKnockoutSlots(slots, sizes) {
  function no(reason) { return { ok: false, reason: reason }; }
  if (!Array.isArray(slots) || slots.length < 2 || slots.length > MAX_KNOCKOUT_TEAMS || slots.length & (slots.length - 1)) return no('Khung vòng loại phải có 2, 4, 8, 16, 32 hoặc 64 ô.');
  for (var i = 0; i < slots.length; i++) {
    var s = parseKnockoutSource(slots[i]);
    if (!slots[i]) {
      if (!slots[i % 2 ? i - 1 : i + 1]) return no('Mỗi trận cần ít nhất một đội.');
      continue;
    }
    if (!s || (s.group !== null && !(sizes[s.group] >= s.rank))) return no('Có ô chọn hạng hoặc bảng không có trong giải.');
    if (slots.indexOf(slots[i]) !== i) return no(knockoutSourceLabel(slots[i]) + ' đang nằm ở hai ô.');
    if (s.best !== null && (s.best < 1 || s.best > countBest(slots, s.rank) || countBest(slots, s.rank) > openGroupsOfRank(slots, sizes, s.rank).length)) {
      return no('Không đủ bảng để lấy ' + knockoutSourceLabel(slots[i]) + '.');
    }
  }
  return { ok: true, reason: 'ok' };
}

// Puts `source` at `index`; a source that already has a place trades places, so nobody appears twice.
function changeKnockoutSlot(slots, index, source) {
  var next = slots.slice(), from = source ? next.indexOf(source) : -1;
  if (from >= 0) next[from] = next[index];
  next[index] = source;
  var ranks = {};
  next.forEach(function(value, i) {
    var s = parseKnockoutSource(value);
    if (s && s.best) (ranks[s.rank] = ranks[s.rank] || []).push({ index: i, best: s.best });
  });
  Object.keys(ranks).forEach(function(rank) {
    ranks[rank].sort(function(a, b) { return a.best - b.best; }).forEach(function(x, i) { next[x.index] = 'r' + rank + 'b' + (i + 1); });
  });
  return next;
}

// What a place can hold, by rank: [{rank, sources}].
function knockoutSourceOptions(slots, sizes) {
  var out = [];
  for (var rank = 1; rank <= Math.max.apply(null, sizes); rank++) {
    var sources = [], best = countBest(slots, rank);
    sizes.forEach(function(size, g) { if (size >= rank) sources.push('r' + rank + 'g' + g); });
    if (best < openGroupsOfRank(slots, sizes, rank).length) best++;
    for (var k = 1; k <= best; k++) sources.push('r' + rank + 'b' + k);
    out.push({ rank: rank, sources: sources });
  }
  return out;
}

// A full bracket of `size` teams: whole ranks first, then the best teams of the next rank.
function suggestKnockoutSlots(sizes, size) {
  var seeds = [];
  for (var rank = 1; seeds.length < size && rank <= Math.max.apply(null, sizes); rank++) {
    var open = openGroupsOfRank([], sizes, rank), left = size - seeds.length;
    if (open.length <= left) open.forEach(function(g) { seeds.push({ id: 'r' + rank + 'g' + g, group: g, rank: rank }); });
    else for (var k = 1; k <= left; k++) seeds.push({ id: 'r' + rank + 'b' + k, group: null, rank: rank });
  }
  return placeSeeds(seeds, sizes.length > 1).map(function(s) { return s ? s.id : ''; });
}

// standings: the rows of calcGroupStandings for each group. Teams of one rank are compared by share of
// matches won, then average point difference, then average points, because groups can differ in size.
function resolveKnockoutSlots(slots, standings) {
  var sizes = standings.map(function(rows) { return rows.length; });
  function rate(row, value) { return value / Math.max(1, row.wins + row.losses); }
  function bestOfRank(rank) {
    return openGroupsOfRank(slots, sizes, rank).map(function(g) { return standings[g][rank - 1]; }).sort(function(a, b) {
      return rate(b, b.wins) - rate(a, a.wins) || rate(b, b.ptsFor - b.ptsAgainst) - rate(a, a.ptsFor - a.ptsAgainst) || rate(b, b.ptsFor) - rate(a, a.ptsFor);
    });
  }
  return slots.map(function(source) {
    var s = parseKnockoutSource(source);
    var row = s && (s.best ? bestOfRank(s.rank)[s.best - 1] : (standings[s.group] || [])[s.rank - 1]);
    return row ? row.regId : null;
  });
}

function defaultKnockoutSlots(groupCount, settings) {
  return advanceSlots(groupCount, advancingPerGroup(settings, groupCount));
}

// The bracket when the first `per` teams of every group go through.
function advanceSlots(groupCount, per) {
  var seeds = [];
  for (var rank = 1; rank <= per; rank++) {
    for (var g = 0; g < groupCount; g++) seeds.push({ id: 'r' + rank + 'g' + g, group: g, rank: rank });
  }
  return seeds.length < 2 ? [] : placeSeeds(seeds, groupCount > 1).map(function(s) { return s ? s.id : ''; });
}

// The opposite: how many teams of every group go through, or null when groups differ or places were picked by hand.
function advanceCount(slots, groupCount) {
  var used = slots.filter(Boolean), per = used.length / groupCount;
  if (!Number.isInteger(per)) return null;
  return used.every(function(source) {
    var s = parseKnockoutSource(source);
    return s && !s.best && s.rank <= per;
  }) ? per : null;
}

// Every group sends the same number of teams, so the smallest group sets the limit.
function maxAdvance(sizes) {
  return Math.min(Math.min.apply(null, sizes), Math.floor(MAX_KNOCKOUT_TEAMS / sizes.length));
}

// Same matches as the real knockout, with "Nhất bảng A" in place of team ids.
function previewGroupKnockout(groupCount, settings) {
  var slots = settings.knockoutSlots || defaultKnockoutSlots(groupCount, settings);
  return buildKnockoutMatches(slots.map(knockoutSourceLabel), { thirdPlace: settings.thirdPlace });
}

// ---- Courts on the day ----
// Who is on each court now, who is waiting, and which waiting match fits each free court.
// Nobody is offered two courts at once; a match already planned for a court is offered there first.
function planCourts(list, courtCount, playersOf) {
  function people(m) { return (playersOf[m.team_a_id] || []).concat(playersOf[m.team_b_id] || []); }
  var open = (list || []).filter(function(m) { return matchState(m) === 'ready'; });
  var on = {}, playing = {}, count = courtCount;
  open.forEach(function(m) {
    var c = Number(m.court_number);
    if (!m.on_court_at || !c || on[c]) return;
    on[c] = m;
    count = Math.max(count, c);
    people(m).forEach(function(p) { playing[p] = c; });
  });
  var queue = open.filter(function(m) { return on[Number(m.court_number)] !== m; }).sort(function(a, b) {
    return String(a.scheduled_time || '9').localeCompare(String(b.scheduled_time || '9')) || (a.match_number || 0) - (b.match_number || 0) || String(a.id).localeCompare(String(b.id));
  }).map(function(m) {
    return { match: m, busy: people(m).filter(function(p) { return playing[p]; }).map(function(p) { return { player: p, court: playing[p] }; }) };
  });
  var courts = [], used = {}, taken = {};
  for (var n = 1; n <= count; n++) courts.push({ number: n, match: on[n] || null, next: null });
  [true, false].forEach(function(planned) {
    courts.forEach(function(court) {
      if (court.match || court.next) return;
      var fit = queue.find(function(q) {
        return !q.busy.length && !taken[q.match.id] && (!planned || Number(q.match.court_number) === court.number) && !people(q.match).some(function(p) { return used[p]; });
      });
      if (!fit) return;
      court.next = fit.match;
      taken[fit.match.id] = true;
      people(fit.match).forEach(function(p) { used[p] = true; });
    });
  });
  return { courts: courts, queue: queue };
}

// ---- Who referees what ----
// A duty is one group, or the whole knockout of an event. Its key survives drawing the groups again.
function refereeDuties(evs, allGroups, allMatches) {
  var duties = [];
  (evs || []).forEach(function(ev) {
    var list = allMatches.filter(function(m) { return m.event_id === ev.id; });
    var evGroups = allGroups.filter(function(g) { return g.event_id === ev.id; }).sort(function(a, b) { return a.group_order - b.group_order; });
    evGroups.forEach(function(g) {
      duties.push({ key: ev.id + ':' + g.group_order, event: ev.name, name: g.name, optional: false, matches: list.filter(function(m) { return m.group_id === g.id; }) });
    });
    var knockout = list.filter(function(m) { return m.round_type !== 'group'; });
    if (knockout.length || (evGroups.length && getEventSettings(ev).format !== 'round_robin')) {
      duties.push({ key: ev.id + ':ko', event: ev.name, name: 'Vòng loại trực tiếp', optional: evGroups.length > 0, matches: knockout });
    }
  });
  return duties;
}

function uncoveredDuties(duties, given) {
  return duties.filter(function(d) { return !d.optional && !(given[d.key] || []).length; });
}

// match id -> referee. Referees who share a duty take turns in playing order, so matches played side by side go to different people.
function assignMatches(duties, given) {
  var by = {};
  duties.forEach(function(d) {
    var names = given[d.key] || [];
    if (!names.length) return;
    d.matches.slice().sort(function(a, b) {
      return String(a.scheduled_time || '9').localeCompare(String(b.scheduled_time || '9')) || (a.match_number || 0) - (b.match_number || 0) || String(a.id).localeCompare(String(b.id));
    }).forEach(function(m, i) { by[m.id] = names[i % names.length]; });
  });
  return by;
}

function refereeClashes(duties, by) {
  var seen = {};
  duties.forEach(function(d) {
    d.matches.forEach(function(m) {
      if (!by[m.id] || !m.scheduled_time || m.status === 'completed') return;
      var key = m.scheduled_time + ' ' + by[m.id];
      (seen[key] = seen[key] || { name: by[m.id], time: m.scheduled_time, count: 0 }).count++;
    });
  });
  return Object.keys(seen).sort().map(function(k) { return seen[k]; }).filter(function(c) { return c.count > 1; });
}

// Biggest duties first, each to the person with the least to do; people left over join the duty with most matches per head.
function shareDuties(duties, names) {
  var given = {}, load = names.map(function() { return 0; });
  if (!names.length) return given;
  var open = duties.filter(function(d) { return !d.optional || d.matches.length; }).sort(function(a, b) { return b.matches.length - a.matches.length; });
  var used = {};
  open.forEach(function(d) {
    var next = load.indexOf(Math.min.apply(null, load));
    given[d.key] = [names[next]];
    used[next] = true;
    load[next] += d.matches.length || 1;
  });
  if (!open.length) return given;
  names.forEach(function(name, i) {
    if (used[i]) return;
    var busiest = open.slice().sort(function(a, b) { return b.matches.length / given[b.key].length - a.matches.length / given[a.key].length; })[0];
    given[busiest.key].push(name);
  });
  return given;
}

function parseRefereeNames(text) {
  var seen = {};
  return String(text || '').split('\n').map(function(line) {
    return line.replace(/^\s*(\d+\s*[.)]|[-•*])\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  }).filter(function(name) {
    var key = name.toLowerCase();
    if (!name || seen[key]) return false;
    return (seen[key] = true);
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

// ---- Automatic schedule ----
function minutesOf(time) {
  var p = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(time || '');
  return p ? Date.UTC(+p[1], p[2] - 1, +p[3], +p[4], +p[5]) / 60000 : null;
}
function timeOfMinutes(minutes) { return new Date(minutes * 60000).toISOString().substring(0, 16); }

// Gives every match of the list a time and a court.
// opts: start 'YYYY-MM-DDTHH:MM', minutes per match, courts [number], keepCourts (use the court already set),
//   oneCourt (a group never leaves its court), playersOf {teamId: [playerId]},
//   fixed: matches of the same event that keep their time, busy: [{time, court, players}] of other events.
// Knockout matches wait for the whole group stage and for the matches that feed them.
// Returns {ok, times: {matchId: {time, court}}, end, backToBack} or {ok: false, reason}.
function planSchedule(list, opts) {
  var start = minutesOf(opts.start), length = Number(opts.minutes);
  if (!list.length) return { ok: false, reason: 'Không có trận nào cần xếp.' };
  if (start === null) return { ok: false, reason: 'Hãy nhập giờ bắt đầu.' };
  if (!Number.isInteger(length) || length < 5 || length > 180) return { ok: false, reason: 'Số phút mỗi trận phải từ 5 đến 180.' };
  if (!opts.courts.length) return { ok: false, reason: 'Hãy chọn ít nhất 1 sân.' };
  var fixed = opts.fixed || [];
  function playersOf(m) { return (opts.playersOf[m.team_a_id] || []).concat(opts.playersOf[m.team_b_id] || []); }
  var busy = (opts.busy || []).concat(fixed.map(function(m) { return { time: m.scheduled_time, court: Number(m.court_number) || null, players: playersOf(m) }; }))
    .map(function(b) { return { at: minutesOf(b.time), court: b.court, players: b.players }; }).filter(function(b) { return b.at !== null; });
  var courtsOf = scheduleCourts(list, opts);
  var items = list.map(function(m, i) {
    var group = m.round_type === 'group';
    return {
      id: m.id, group: group, order: i, players: playersOf(m), courts: courtsOf[group ? m.group_id : m.id] || opts.courts,
      rank: group ? Object.keys(courtsOf).indexOf(m.group_id) : m.round_index || 0,
      feeders: list.concat(fixed).filter(function(f) { return f.next_match_id === m.id || f.loser_next_match_id === m.id; }).map(function(f) { return f.id; })
    };
  });
  var ends = {}, groupEnd = start;
  fixed.forEach(function(m) {
    var at = minutesOf(m.scheduled_time);
    if (at === null) return;
    ends[m.id] = at + length;
    if (m.round_type === 'group') groupEnd = Math.max(groupEnd, at + length);
  });

  // Same rule, different first match each time: keep the shortest day, then the fewest teams playing twice in a row.
  var best = null;
  for (var turn = 0; turn < 24; turn++) {
    var result = fillSchedule(items, { start: start, length: length, courts: opts.courts, busy: busy, ends: ends, groupEnd: groupEnd, turn: turn });
    if (!best || result.end < best.end || (result.end === best.end && result.backToBack < best.backToBack)) best = result;
  }
  return { ok: true, times: best.times, end: timeOfMinutes(best.end), backToBack: best.backToBack };
}

// {groupId: [court]} in group order, and {matchId: [court]} for knockout matches that already have one.
function scheduleCourts(list, opts) {
  var out = {}, load = {}, sizes = {};
  function set(m) { return opts.keepCourts && opts.courts.indexOf(Number(m.court_number)) >= 0 ? Number(m.court_number) : null; }
  opts.courts.forEach(function(c) { load[c] = 0; });
  list.forEach(function(m) {
    var court = set(m);
    if (m.round_type !== 'group') { if (court) out[m.id] = [court]; return; }
    out[m.group_id] = out[m.group_id] || [];
    sizes[m.group_id] = (sizes[m.group_id] || 0) + 1;
    if (court && out[m.group_id].indexOf(court) < 0) out[m.group_id].push(court);
  });
  Object.keys(sizes).forEach(function(g) { out[g].forEach(function(c) { load[c] += sizes[g] / out[g].length; }); });
  var open = Object.keys(sizes).filter(function(g) { return !out[g].length; });
  open.forEach(function(g) {
    var court = opts.courts.slice().sort(function(a, b) { return load[a] - load[b] || opts.courts.indexOf(a) - opts.courts.indexOf(b); })[0];
    out[g].push(court);
    load[court] += sizes[g];
  });
  // Courts nobody uses help the groups in turn.
  if (!opts.oneCourt && open.length) {
    opts.courts.filter(function(c) { return !load[c]; }).forEach(function(c, i) { out[open[i % open.length]].push(c); });
  }
  return out;
}

function fillSchedule(items, o) {
  var left = items.slice(), times = {}, ends = Object.assign({}, o.ends), groupEnd = o.groupEnd, last = {}, end = o.start, backToBack = 0;
  for (var at = o.start; left.length; at += o.length) {
    var playing = [], blocked = [];
    o.busy.forEach(function(b) {
      if (b.at >= at + o.length || b.at + o.length <= at) return;
      if (b.court) blocked.push(b.court);
      playing = playing.concat(b.players);
    });
    o.courts.forEach(function(court) {
      if (blocked.indexOf(court) >= 0) return;
      var pick = null, pickScore = null;
      left.forEach(function(m) {
        if (m.courts.indexOf(court) < 0 || m.players.some(function(p) { return playing.indexOf(p) >= 0; })) return;
        if (!m.group && (at < groupEnd || left.some(function(x) { return x.group; }))) return;
        if (m.feeders.some(function(f) { return ends[f] > at || left.some(function(x) { return x.id === f; }); })) return;
        // The group whose turn it is, then the players who rested longest.
        var rest = m.players.reduce(function(min, p) { return Math.min(min, last[p] === undefined ? Infinity : at - last[p]); }, Infinity);
        var score = [m.rank, rest <= 0 ? 1 : 0, -Math.min(rest, 9999), (m.order + o.turn * 7) % (o.turn ? items.length : Infinity)];
        for (var i = 0; pickScore && i < 4 && score[i] === pickScore[i]; i++);
        if (!pickScore || score[i] < pickScore[i]) { pick = m; pickScore = score; }
      });
      if (!pick) return;
      left.splice(left.indexOf(pick), 1);
      times[pick.id] = { time: timeOfMinutes(at), court: court };
      if (pickScore[1]) backToBack++;
      ends[pick.id] = end = at + o.length;
      if (pick.group) groupEnd = Math.max(groupEnd, end);
      playing = playing.concat(pick.players);
      pick.players.forEach(function(p) { last[p] = end; });
    });
  }
  return { times: times, end: end, backToBack: backToBack };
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

function eventPodium(settings, matches, groups, out) {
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
    }), list, out).filter(function(row) { return !row.out; }).slice(0, 3).map(function(row, index) {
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
  } else if (!list.some(function(match) { return match.round_type === 'third_place'; })) {
    list.forEach(function(match) {
      if (match.round_type !== 'semifinal' || matchState(match) !== 'done' || !match.winner_id) return;
      var loser = match.winner_id === match.team_a_id ? match.team_b_id : match.team_a_id;
      if (loser) podium.push({ rank: 3, teamId: loser });
    });
  }
  return podium;
}

// Who goes on the winners' poster and one true line about each team, or null while the event is still running.
function eventHonors(settings, matches, groups, out) {
  var podium = eventPodium(settings, matches, groups, out);
  if (!podium.length) return null;
  function won(round) {
    var m = matches.filter(function(x) { return x.round_type === round; })[0];
    if (!m || m.incident || m.score_a == null || m.score_b == null || m.score_a === m.score_b) return '';
    return ' ' + Math.max(m.score_a, m.score_b) + '–' + Math.min(m.score_a, m.score_b);
  }
  function fact(place) {
    var played = matches.filter(function(m) { return m.winner_id && matchState(m) === 'done' && (m.team_a_id === place.teamId || m.team_b_id === place.teamId); });
    var wins = played.filter(function(m) { return m.winner_id === place.teamId; }).length, n = played.length;
    var record = n < 2 || !wins ? '' : wins === n ? 'toàn thắng ' + n + ' trận' : 'thắng ' + wins + ' trên ' + n + ' trận';
    if (settings.format === 'round_robin') return record ? record.charAt(0).toUpperCase() + record.slice(1) : 'Lên bục sau ' + n + ' trận';
    var third = matches.some(function(m) { return m.round_type === 'third_place'; }), score = won(place.rank === 1 ? 'final' : 'third_place');
    var lead = place.rank === 1 ? (score ? 'Thắng chung kết' + score : 'Vô địch') : place.rank === 2 ? 'Vào chung kết' : third ? 'Thắng trận tranh hạng ba' + score : 'Vào bán kết';
    return lead + (record ? ', ' + record : '');
  }
  return {
    joint: podium.filter(function(p) { return p.rank === 3; }).length > 1,
    teams: podium.map(function(p) { return { rank: p.rank, teamId: p.teamId, fact: fact(p) }; })
  };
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
