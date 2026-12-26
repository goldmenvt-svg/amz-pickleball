#!/usr/bin/env node
// Offline tests for the tournament draw helpers in admin.html's pure helper block:
// seeded RNG, group draw, round-robin, knockout planning, standings and pairing.
// Usage: node scripts/admin-draw.test.js

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passCount = 0;
let failCount = 0;
function check(label, fn) {
  try { fn(); passCount++; console.log(`PASS: ${label}`); }
  catch (err) { failCount++; console.log(`FAIL: ${label} — ${err.message}`); }
}

function loadHelpers() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
  const phoneLine = src.match(/^var PHONE_RE = .*$/m);
  const start = src.indexOf('// === ADMIN PURE HELPERS START ===');
  const end = src.indexOf('// === ADMIN PURE HELPERS END ===');
  if (!phoneLine || start === -1 || end === -1 || end < start) throw new Error('helper block not found');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(phoneLine[0] + '\n' + src.slice(start, end), sandbox);
  return sandbox;
}
const h = loadHelpers();
const plain = (v) => JSON.parse(JSON.stringify(v));
// Values created inside the vm context have a different Array prototype: compare by value.
const deq = (a, b, msg) => assert.deepStrictEqual(plain(a), plain(b), msg);

function makeTeams(n, clubFn) {
  return Array.from({ length: n }, (_, i) => ({ id: 't' + String(i + 1).padStart(2, '0'), elo: 1500 - i * 10, clubs: clubFn ? clubFn(i) : [] }));
}

// ---- RNG ----
check('seeded shuffle is reproducible for the same code and differs for another', () => {
  const arr = Array.from({ length: 20 }, (_, i) => i);
  const a = h.seededShuffle(arr, h.mulberry32(h.hashSeed('ABCD-1234')));
  const b = h.seededShuffle(arr, h.mulberry32(h.hashSeed('ABCD-1234')));
  const c = h.seededShuffle(arr, h.mulberry32(h.hashSeed('ZZZZ-9999')));
  deq(plain(a), plain(b));
  assert.notDeepStrictEqual(plain(a), plain(c));
  deq(plain(a).sort((x, y) => x - y), arr);
});

check('newDrawSeed returns a readable XXXX-XXXX code', () => {
  assert.match(h.newDrawSeed(), /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
});

// ---- Group count ----
check('suggestGroupCount and validateGroupCount', () => {
  assert.strictEqual(h.suggestGroupCount(4), 1);
  assert.strictEqual(h.suggestGroupCount(8), 2);
  assert.strictEqual(h.suggestGroupCount(12), 3);
  assert.strictEqual(h.suggestGroupCount(16), 4);
  assert.strictEqual(h.suggestGroupCount(24), 6);
  assert.strictEqual(h.suggestGroupCount(64), 8);
  assert.strictEqual(h.validateGroupCount(8, 2).ok, true);
  assert.strictEqual(h.validateGroupCount(5, 3).ok, false);
  assert.strictEqual(h.validateGroupCount(40, 9).ok, false);
  assert.strictEqual(h.validateGroupCount(1, 1).ok, false);
});

// ---- Group draw ----
check('planGroupDraw: every team placed once, top seeds spread A..D, balanced sizes', () => {
  const teams = makeTeams(14);
  const r = h.planGroupDraw({ teams, groupCount: 4, seed: 'S1', avoidSameClub: false });
  assert.strictEqual(r.ok, true);
  const all = r.groups.flatMap((g) => plain(g.teamIds));
  assert.strictEqual(all.length, 14);
  assert.strictEqual(new Set(all).size, 14);
  deq(r.groups.map((g) => g.teamIds[0]), ['t01', 't02', 't03', 't04']);
  const sizes = r.groups.map((g) => g.teamIds.length).sort();
  deq(plain(sizes), [3, 3, 4, 4]);
});

check('planGroupDraw is reproducible from the draw code', () => {
  const teams = makeTeams(16);
  const a = h.planGroupDraw({ teams, groupCount: 4, seed: 'SAME', avoidSameClub: false });
  const b = h.planGroupDraw({ teams, groupCount: 4, seed: 'SAME', avoidSameClub: false });
  deq(plain(a.groups), plain(b.groups));
});

check('planGroupDraw keeps same-club teams apart when possible', () => {
  // 16 teams, 4 clubs of 4 teams each (one per pot) => a clash-free draw exists.
  const teams = makeTeams(16, (i) => ['CLB ' + (i % 4)]);
  for (const seed of ['a', 'b', 'c', 'd', 'e']) {
    const r = h.planGroupDraw({ teams, groupCount: 4, seed, avoidSameClub: true });
    assert.strictEqual(r.clubConflicts.length, 0, 'seed ' + seed + ' ' + JSON.stringify(r.clubConflicts));
  }
});

check('planGroupDraw reports unavoidable club clashes instead of failing', () => {
  const teams = makeTeams(6, () => ['Cùng CLB']);
  const r = h.planGroupDraw({ teams, groupCount: 2, seed: 'x', avoidSameClub: true });
  assert.strictEqual(r.ok, true);
  assert.ok(r.clubConflicts.length >= 1);
});

check('hạt giống đứng đầu bảng dù Elo thấp', () => {
  const teams = makeTeams(8); teams[7].seed = 1; teams[5].seed = 2;
  const r = h.planGroupDraw({ teams, groupCount: 2, seed: 'S1', avoidSameClub: false });
  deq(r.groups.map((g) => g.teamIds[0]), ['t08', 't06']);
});

check('hạt giống 0, rỗng, chữ coi như không có', () => {
  const teams = makeTeams(4); teams[1].seed = 0; teams[2].seed = ''; teams[3].seed = 'x';
  deq(h.orderTeamsForDraw(teams).map((t) => t.id), ['t01', 't02', 't03', 't04']);
  deq(h.findDuplicateSeeds(teams), []);
});

check('trùng hạt giống thì không bốc thăm', () => {
  const teams = makeTeams(8); teams[0].seed = 1; teams[3].seed = 1;
  const r = h.planGroupDraw({ teams, groupCount: 2, seed: 'S1', avoidSameClub: false });
  assert.strictEqual(r.ok, false);
  assert.match(r.reason, /Trùng số hạt giống: 1/);
});

check('planGroupDraw rejects an invalid group count', () => {
  assert.strictEqual(h.planGroupDraw({ teams: makeTeams(5), groupCount: 3, seed: 'x' }).ok, false);
});

// ---- Round robin ----
check('buildRoundRobin covers every pair exactly once (even and odd)', () => {
  for (const n of [2, 3, 4, 5, 6]) {
    const ids = Array.from({ length: n }, (_, i) => 'x' + i);
    const ms = h.buildRoundRobin(ids);
    assert.strictEqual(ms.length, (n * (n - 1)) / 2, 'n=' + n);
    const keys = new Set(ms.map((m) => [m.a, m.b].sort().join('|')));
    assert.strictEqual(keys.size, ms.length);
    ms.forEach((m) => assert.ok(m.a && m.b && m.a !== m.b));
    deq(ms.map((m) => m.match_number), ms.map((_, i) => i + 1));
  }
});

// ---- Knockout ----
function ko(groupsCount, perGroup) {
  const sbg = Array.from({ length: groupsCount }, (_, g) =>
    Array.from({ length: perGroup }, (_, r) => String.fromCharCode(65 + g) + (r + 1)));
  return h.planKnockout({ standingsByGroup: sbg, advancePerGroup: 2 });
}
function finalOf(plan) { return plan.matches.filter((m) => m.round_type === 'final'); }

check('knockout, 1 group of 4: two semifinals with real teams and a final', () => {
  const p = ko(1, 4);
  assert.strictEqual(p.ok, true);
  const semis = p.matches.filter((m) => m.round_type === 'semifinal');
  assert.strictEqual(semis.length, 2);
  semis.forEach((m) => assert.ok(m.team_a_id && m.team_b_id));
  deq(semis.map((m) => [m.team_a_id, m.team_b_id].sort().join('-')).sort(), ['A1-A4', 'A2-A3']);
  assert.strictEqual(finalOf(p).length, 1);
  semis.forEach((m) => assert.strictEqual(m.next_key, finalOf(p)[0].key));
  deq(semis.map((m) => m.next_slot).sort(), ['a', 'b']);
});

check('knockout, 1 group of 3: top seed gets a bye straight into the final', () => {
  const p = ko(1, 3);
  assert.strictEqual(p.byes, 1);
  const fin = finalOf(p)[0];
  assert.strictEqual(fin.team_a_id, 'A1');
  assert.strictEqual(fin.team_b_id, null);
  const semi = p.matches.filter((m) => m.round_type === 'semifinal');
  assert.strictEqual(semi.length, 1);
  assert.strictEqual(semi[0].next_slot, 'b');
});

check('knockout, 2 groups: A1-B2 and B1-A2 semifinals', () => {
  const p = ko(2, 4);
  const semis = p.matches.filter((m) => m.round_type === 'semifinal').map((m) => [m.team_a_id, m.team_b_id].sort().join('-')).sort();
  deq(semis, ['A1-B2', 'A2-B1']);
});

check('knockout, 3 groups: all 6 qualifiers used, byes for top seeds, no same-group first round', () => {
  const p = ko(3, 4);
  assert.strictEqual(p.qualifiers.length, 6);
  assert.strictEqual(p.bracketSize, 8);
  assert.strictEqual(p.byes, 2);
  const first = p.matches.filter((m) => m.round_index === 1);
  const inFirst = first.flatMap((m) => [m.team_a_id, m.team_b_id]);
  const inLater = p.matches.filter((m) => m.round_index > 1).flatMap((m) => [m.team_a_id, m.team_b_id]).filter(Boolean);
  deq([...inFirst, ...inLater].sort(), ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
  first.forEach((m) => assert.notStrictEqual(m.team_a_id[0], m.team_b_id[0], 'same group in round 1'));
  assert.strictEqual(finalOf(p).length, 1);
});

check('knockout, 4 groups: quarterfinals, semifinals and a final, nobody dropped', () => {
  const p = ko(4, 4);
  const qf = p.matches.filter((m) => m.round_type === 'quarterfinal');
  assert.strictEqual(qf.length, 4);
  assert.strictEqual(p.matches.filter((m) => m.round_type === 'semifinal').length, 2);
  assert.strictEqual(finalOf(p).length, 1);
  const teams = qf.flatMap((m) => [m.team_a_id, m.team_b_id]).sort();
  deq(teams, ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2']);
  qf.forEach((m) => assert.notStrictEqual(m.team_a_id[0], m.team_b_id[0]));
});

check('knockout, 8 groups: 16-team bracket with 15 matches', () => {
  const p = ko(8, 3);
  assert.strictEqual(p.bracketSize, 16);
  assert.strictEqual(p.matches.length, 15);
  const keys = new Set(p.matches.map((m) => m.key));
  p.matches.forEach((m) => { if (m.next_key) assert.ok(keys.has(m.next_key)); });
});

check('knockout needs at least two qualifiers', () => {
  assert.strictEqual(h.planKnockout({ standingsByGroup: [['A1']] }).ok, false);
});

check('getKnockoutAdvancement maps winner to the next slot', () => {
  deq(plain(h.getKnockoutAdvancement({ next_match_id: 'f', next_slot: 'b' }, 'w')), { nextMatchId: 'f', field: 'team_b_id', value: 'w' });
  assert.strictEqual(h.getKnockoutAdvancement({ next_match_id: 'f', next_slot: 'a' }, 'w').field, 'team_a_id');
  assert.strictEqual(h.getKnockoutAdvancement({}, 'w'), null);
  assert.strictEqual(h.getKnockoutAdvancement({ next_match_id: 'f' }, null), null);
});

// ---- Standings ----
function done(a, b, sa, sb) { return { team_a_id: a, team_b_id: b, score_a: sa, score_b: sb, winner_id: sa > sb ? a : b, status: 'completed' }; }
check('standings: head-to-head breaks a two-way tie before point difference', () => {
  const regs = [{ id: 'A' }, { id: 'B' }, { id: 'C' }];
  // A and B both 1 win; B beat A narrowly, A has the bigger point difference.
  const ms = [done('A', 'B', 9, 11), done('A', 'C', 11, 0), done('B', 'C', 5, 11)];
  const order = h.calcGroupStandings(regs, ms).map((r) => r.regId);
  // all three have 1 win (three-way tie) -> point difference: A +9, C -5, B -4
  deq(order, ['A', 'B', 'C']);
  const ms2 = [done('A', 'B', 9, 11), done('A', 'C', 11, 0), done('C', 'B', 1, 11)];
  // A 1 win, B 2 wins, C 0 -> B first
  deq(h.calcGroupStandings(regs, ms2).map((r) => r.regId), ['B', 'A', 'C']);
  const regs4 = [{ id: 'A' }, { id: 'B' }, { id: 'C' }];
  const ms3 = [done('A', 'C', 11, 0), done('B', 'A', 11, 10), done('C', 'B', 11, 9)];
  // all 1 win -> three-way, by diff: A +10, B -1, C -9
  deq(h.calcGroupStandings(regs4, ms3).map((r) => r.regId), ['A', 'B', 'C']);
});

check('standings: exact two-way tie uses head-to-head', () => {
  const regs = [{ id: 'A' }, { id: 'B' }, { id: 'C' }, { id: 'D' }];
  const ms = [done('A', 'C', 11, 0), done('B', 'D', 11, 9), done('B', 'A', 11, 10), done('A', 'D', 11, 0), done('C', 'B', 11, 10), done('C', 'D', 2, 11)];
  // wins: A 2, B 2, C 1, D 1 -> A vs B: B won -> B before A despite A's better diff
  const order = h.calcGroupStandings(regs, ms).map((r) => r.regId);
  deq(order.slice(0, 2), ['B', 'A']);
});

// ---- Pairing ----
function players(spec) {
  return spec.map(([id, gender, rating]) => ({
    registration: { id: 'r' + id }, player: { id, gender, amz_rating: rating, full_name: id },
    player_id: id, gender, amz_rating: rating,
  }));
}
check('planPairs: odd count leaves exactly one player unpaired, nobody twice', () => {
  const list = players([['a', 'male', 3], ['b', 'male', 3.5], ['c', 'female', 3], ['d', 'male', 4], ['e', 'female', 2.5]]);
  const r = h.planPairs(list, { mode: 'random', seed: 'p1' });
  assert.strictEqual(r.pairs.length, 2);
  assert.strictEqual(r.unpaired.length, 1);
  const ids = r.pairs.flatMap((p) => [p.playerA.id, p.playerB.id]).concat(r.unpaired.map((u) => u.player_id));
  assert.strictEqual(new Set(ids).size, 5);
});

check('planPairs: same seed, same pairs', () => {
  const list = players(Array.from({ length: 10 }, (_, i) => ['p' + i, i % 2 ? 'male' : 'female', 2 + i / 4]));
  const a = h.planPairs(list, { mode: 'random', seed: 'same' }).pairs.map((p) => p.playerA.id + p.playerB.id);
  const b = h.planPairs(list, { mode: 'random', seed: 'same' }).pairs.map((p) => p.playerA.id + p.playerB.id);
  deq(plain(a), plain(b));
});

check('planPairs balanced: strongest with weakest', () => {
  const list = players([['a', 'male', 5], ['b', 'male', 4], ['c', 'male', 3], ['d', 'male', 2]]);
  const r = h.planPairs(list, { mode: 'balanced', seed: 'x' });
  const sums = r.pairs.map((p) => p.official_rating_snapshot_1 + p.official_rating_snapshot_2);
  deq(sums, [7, 7]);
});

check('planPairs mixed: always one man and one woman, extras unpaired', () => {
  const list = players([['m1', 'male', 4], ['m2', 'male', 3], ['m3', 'male', 2], ['f1', 'female', 4], ['f2', 'female', 3]]);
  for (const mode of ['random', 'balanced']) {
    const r = h.planPairs(list, { mode, seed: 'mix', eventType: 'mixed' });
    assert.strictEqual(r.pairs.length, 2, mode);
    r.pairs.forEach((p) => assert.notStrictEqual(p.playerA.gender, p.playerB.gender, mode));
    assert.strictEqual(r.unpaired.length, 1, mode);
    assert.strictEqual(r.unpaired[0].gender, 'male', mode);
  }
});

check('calculatePairAdjustedScore keeps ADR-0007 gender adjustment', () => {
  const s = h.calculatePairAdjustedScore({ id: 'a', gender: 'male', amz_rating: 3.1 }, { id: 'b', gender: 'male', amz_rating: 3.2 });
  assert.strictEqual(s.pair_base_score, 6.3);
  assert.strictEqual(s.gender_adjustment, 0.3);
  assert.strictEqual(s.pair_adjusted_score, 6.6);
  assert.strictEqual(h.calculatePairAdjustedScore({ id: 'a', gender: 'female', amz_rating: 3 }, { id: 'b', gender: 'female', amz_rating: 3 }).pair_adjusted_score, 5.7);
});

console.log(`\n${passCount} passed, ${failCount} failed`);
if (failCount > 0) process.exit(1);
