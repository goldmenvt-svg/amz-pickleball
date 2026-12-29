#!/usr/bin/env node
// Offline tests for the tournament draw helpers in js/admin-draw-core.js (and pairing in admin.html):
// seeded RNG, group draw, round-robin, knockout planning, standings and pairing.
// Usage: node scripts/admin-draw.test.js

const assert = require('assert');
const { loadAdminHelpers } = require('./helpers/load-admin-helpers');

let passCount = 0;
let failCount = 0;
function check(label, fn) {
  try { fn(); passCount++; console.log(`PASS: ${label}`); }
  catch (err) { failCount++; console.log(`FAIL: ${label} — ${err.message}`); }
}

const h = loadAdminHelpers();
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
  assert.strictEqual(h.suggestGroupCount(64), 16);
  assert.strictEqual(h.suggestGroupCount(37), 8);
  assert.strictEqual(h.suggestGroupCount(48), 12);
  assert.strictEqual(h.validateGroupCount(8, 2).ok, true);
  assert.strictEqual(h.validateGroupCount(5, 3).ok, false);
  assert.strictEqual(h.validateGroupCount(40, 9).ok, true);
  assert.strictEqual(h.validateGroupCount(40, 17).ok, false);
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

check('xếp hạng theo luật 2026: đối đầu giữa các đội bằng nhau trước hiệu số', () => {
  const regs = ['A', 'B', 'C', 'D', 'E'].map((id) => ({ id }));
  const order = (ms, out) => h.calcGroupStandings(regs, ms, out).map((r) => r.regId).join('');
  // E 3 thắng; A, B, C cùng 2 thắng, đối đầu A 2, B 1, C 0, còn hiệu số thì C cao nhất; D 1 thắng.
  const ms = [done('A', 'B', 11, 9), done('A', 'C', 11, 9), done('B', 'C', 11, 9), done('D', 'A', 11, 0), done('E', 'A', 11, 0), done('B', 'D', 11, 9), done('E', 'B', 11, 9),
    done('C', 'D', 11, 0), done('C', 'E', 11, 0), done('E', 'D', 11, 9)];
  assert.strictEqual(order(ms), 'EABCD');
  // vòng tròn A>B>C>A: đối đầu không tách được, dùng hiệu số; hai đội còn bằng nhau thì quay lại đối đầu.
  const cyc = [done('A', 'B', 11, 9), done('B', 'C', 11, 9), done('C', 'A', 11, 9), done('A', 'D', 11, 5), done('B', 'D', 11, 5), done('C', 'D', 11, 0), done('A', 'E', 11, 5), done('B', 'E', 11, 5), done('C', 'E', 11, 5), done('D', 'E', 11, 1)];
  assert.strictEqual(order(cyc), 'CABDE');
});

check('đội rút lui: không tính vào xếp hạng của đội nào, đứng cuối và có nhãn', () => {
  const regs = ['A', 'B', 'C'].map((id) => ({ id }));
  const ms = [done('A', 'B', 11, 9), done('C', 'A', 11, 0), done('B', 'C', 11, 0)];
  const rows = h.calcGroupStandings(regs, ms, { C: 'retired' });
  deq(rows.map((r) => [r.regId, r.wins, r.losses, r.ptsFor - r.ptsAgainst, r.out || null]), [['A', 1, 0, 2, null], ['B', 0, 1, -2, null], ['C', 0, 0, 0, 'retired']]);
  deq(h.eventPodium({ format: 'round_robin' }, ms, [], { C: 'retired' }).map((p) => p.teamId), ['A', 'B']);
});

check('rút lui: việc phải làm tùy đang ở vòng nào', () => {
  const m = (id, a, b, round, status) => ({ id, team_a_id: a, team_b_id: b, round_type: round, status: status || 'scheduled' });
  const group = [m('1', 'A', 'B', 'group', 'completed'), m('2', 'A', 'C', 'group'), m('3', 'B', 'C', 'group')];
  const plan = (ms, id) => { const p = plain(h.planWithdrawal(ms, id)); return [p.kind, p.open.map((x) => x.id).join(), p.played]; };
  deq(plan(group, 'A'), ['group', '2', 1]);
  deq(plan(group, 'Z'), ['none', '', 0]);
  const ko = group.map((x) => ({ ...x, status: 'completed' })).concat(m('4', 'A', 'B', 'final'));
  deq(plan(ko, 'A'), ['knockout', '4', 2]);
  deq(plan(ko, 'C'), ['none', '', 2]);
  deq(plan(group.concat(m('5', 'B', null, 'final')), 'B')[0], 'waiting');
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

// ---- Formats, limits and match counts ----
check('nội dung cũ không ghi thể thức dùng mặc định', () => {
  const legacy = { format: 'groups_knockout', thirdPlace: false, advancePerGroup: 2, drawMethod: 'seeded', knockoutSlots: null };
  deq(h.getEventSettings({}), legacy);
  deq(h.getEventSettings(undefined), legacy);
  deq(h.getEventSettings({ format: 'lạ', advance_per_group: 'x', draw_method: 'x', third_place: 'có' }), legacy);
  deq(h.getEventSettings({ format: 'knockout', advance_per_group: 1, draw_method: 'random', third_place: true }),
    { format: 'knockout', thirdPlace: true, advancePerGroup: 1, drawMethod: 'random', knockoutSlots: null });
});
check('giới hạn số đội từng thể thức', () => {
  const ok = (format, teamCount, groupCount = 1) => h.validateDraw({ format, teamCount, groupCount, advancePerGroup: 2 }).ok;
  deq([1, 2, 12, 13].map((n) => ok('round_robin', n)), [false, true, true, false]);
  deq([3, 4].map((n) => ok('groups_knockout', n)), [false, true]);
  deq([1, 2, 64, 65].map((n) => ok('knockout', n)), [false, true, true, false]);
  assert.strictEqual(ok('groups_knockout', 40, 17), false);
  assert.strictEqual(ok('groups_knockout', 7, 4), false);
  assert.strictEqual(ok('groups_knockout', 40, 1), false, '780 trận không lưu được một lần');
});
check('đếm trận', () => {
  const c = (o) => h.countDrawMatches(Object.assign({ advancePerGroup: 2, thirdPlace: false, groupCount: 1 }, o));
  deq(c({ format: 'round_robin', teamCount: 12, thirdPlace: true }), { group: 66, knockout: 0, total: 66 });
  deq(c({ format: 'groups_knockout', teamCount: 14, groupCount: 4, thirdPlace: true }), { group: 18, knockout: 8, total: 26 });
  deq(c({ format: 'groups_knockout', teamCount: 5 }), { group: 10, knockout: 3, total: 13 });
  deq(c({ format: 'knockout', teamCount: 3, thirdPlace: true }), { group: 0, knockout: 2, total: 2 });
  deq(c({ format: 'knockout', teamCount: 5, thirdPlace: true }), { group: 0, knockout: 5, total: 5 });
});
check('số đội đi tiếp mỗi bảng', () => {
  const n = (ev, groupCount) => h.advancingPerGroup(h.getEventSettings(ev), groupCount);
  deq([n({}, 1), n({}, 3), n({ advance_per_group: 1 }, 3), n({ format: 'round_robin' }, 1)], [4, 2, 1, 0]);
});

// ---- Draw drafts ----
const KO = 'knockout';
const draftOf = (o) => {
  const r = h.planDraw(Object.assign({ method: 'seeded', seed: 'ABCD-EFGH', groupCount: 1, advancePerGroup: 2, avoidSameClub: false }, o));
  assert.ok(r.ok, r.reason);
  return r.draft;
};
const ids = (teams) => teams.map((t) => t.id).sort();
const firstRoundClashes = (slots, teams) => {
  const clubs = Object.fromEntries(teams.map((t) => [t.id, t.clubs]));
  let count = 0;
  for (let i = 0; i < slots.length; i += 2) {
    if (slots[i] && slots[i + 1] && clubs[slots[i]].some((c) => clubs[slots[i + 1]].includes(c))) count++;
  }
  return count;
};

check('loại trực tiếp: 2–64 đội, mỗi đội đúng một lần, không cặp nào trống cả hai', () => {
  for (const method of ['seeded', 'random']) {
    for (let n = 2; n <= 64; n++) {
      const teams = makeTeams(n);
      const draft = draftOf({ format: KO, method, teams });
      deq(plain(draft.slots).filter(Boolean).sort(), ids(teams), `${method} ${n}`);
      deq(plain(draft.byes), plain(draft.slots).map((s, i) => (s ? -1 : i)).filter((i) => i >= 0));
      for (let i = 0; i < draft.slots.length; i += 2) assert.ok(draft.slots[i] || draft.slots[i + 1], `${method} ${n}`);
    }
  }
});
check('hạt giống 1 và 2 ở hai nửa sơ đồ; hạt giống cao được miễn vòng đầu', () => {
  for (const code of ['A', 'B', 'C', 'D']) {
    const teams = makeTeams(6); teams[5].seed = 1; teams[4].seed = 2;
    const { slots } = draftOf({ format: KO, teams, seed: code });
    const at = (t) => slots.indexOf(t.id);
    assert.notStrictEqual(at(teams[5]) < 4, at(teams[4]) < 4);
    for (const t of [teams[5], teams[4]]) assert.strictEqual(slots[at(t) ^ 1], null);
  }
});
check('không nhập hạt giống: phong độ cao nhất vẫn được miễn vòng đầu', () => {
  for (const code of ['A', 'B', 'C', 'D', 'E', 'F']) {
    const { slots } = draftOf({ format: KO, teams: makeTeams(13), seed: code });
    for (const id of ['t01', 't02', 't03']) assert.strictEqual(slots[slots.indexOf(id) ^ 1], null, `${code} ${id}`);
  }
});
check('tránh cùng CLB không đổi ô của đội có số hạt giống', () => {
  const teams = makeTeams(8, (i) => [i % 2 ? 'X' : 'Y']);
  [1, 2, 3, 4].forEach((s, i) => { teams[i].seed = s; });
  for (const code of ['A', 'B', 'C']) {
    const on = draftOf({ format: KO, teams, seed: code, avoidSameClub: true }).slots;
    const off = draftOf({ format: KO, teams, seed: code }).slots;
    for (const t of teams.slice(0, 4)) assert.strictEqual(on.indexOf(t.id), off.indexOf(t.id));
  }
});
check('tránh cùng CLB đạt mức ít trùng nhất có thể (so với vét cạn, 8 đội)', () => {
  const permute = (a) => (a.length < 2 ? [a] : a.flatMap((x, i) => permute([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));
  const lower = permute([4, 5, 6, 7]);
  const mids = [[2, 3], [3, 2]];
  const order = plain(h.standardBracketOrder(8));
  for (let k = 0; k < 50; k++) {
    const rng = h.mulberry32(k + 1);
    const teams = makeTeams(8, () => ['C' + Math.floor(rng() * 3)]);
    let best = Infinity;
    for (const m of mids) for (const l of lower) {
      const ranked = [0, 1, ...m, ...l].map((i) => teams[i].id);
      best = Math.min(best, firstRoundClashes(order.map((r) => ranked[r - 1]), teams));
    }
    assert.strictEqual(firstRoundClashes(draftOf({ format: KO, teams, seed: 'S' + k, avoidSameClub: true }).slots, teams), best, 'bộ ' + k);
  }
});
check('tất cả cùng một CLB vẫn bốc được và liệt kê đủ cặp', () => {
  const teams = makeTeams(8, () => ['AMZ', 'CLB hai']);
  const draft = draftOf({ format: KO, teams, avoidSameClub: true });
  const conflicts = plain(h.listClubConflicts(draft, teams));
  assert.strictEqual(conflicts.length, 4);
  assert.strictEqual(conflicts[0].where, 'Vòng đầu');
  assert.strictEqual(conflicts[0].teamIds.length, 2);
  const grouped = draftOf({ format: 'groups_knockout', teams, groupCount: 2 });
  deq(plain(h.listClubConflicts(grouped, teams)).map((c) => [c.where, c.club, c.teamIds.length]),
    [['Bảng A', 'AMZ', 4], ['Bảng A', 'CLB hai', 4], ['Bảng B', 'AMZ', 4], ['Bảng B', 'CLB hai', 4]]);
});
check('cùng mã ra cùng kết quả, thứ tự danh sách đầu vào không ảnh hưởng', () => {
  for (const format of ['round_robin', 'groups_knockout', KO]) {
    for (const method of ['seeded', 'random']) {
      const teams = makeTeams(12, (i) => ['C' + (i % 5)]);
      const o = { format, method, groupCount: format === 'groups_knockout' ? 3 : 1, avoidSameClub: true };
      deq(draftOf({ ...o, teams }), draftOf({ ...o, teams: teams.slice().reverse() }), `${format} ${method}`);
      if (method === 'random') assert.notDeepStrictEqual(plain(draftOf({ ...o, teams })), { ...plain(draftOf({ ...o, teams, seed: 'KHAC' })), seed: 'ABCD-EFGH' });
    }
  }
});
check('trùng hạt giống: chặn khi theo hạt giống, bỏ qua khi ngẫu nhiên', () => {
  const teams = makeTeams(8); teams[0].seed = 1; teams[3].seed = 1;
  for (const format of [KO, 'groups_knockout']) {
    const o = { format, teams, groupCount: 2, advancePerGroup: 2, seed: 'X' };
    const seeded = h.planDraw({ ...o, method: 'seeded' });
    assert.strictEqual(seeded.ok, false);
    assert.match(seeded.reason, /Trùng số hạt giống: 1/);
    assert.strictEqual(h.planDraw({ ...o, method: 'random' }).ok, true);
  }
});
check('ngẫu nhiên: đội mạnh nhất không cố định ở bảng A', () => {
  const first = new Set();
  for (let k = 0; k < 20; k++) {
    const d = draftOf({ format: 'groups_knockout', method: 'random', teams: makeTeams(8), groupCount: 2, seed: 'S' + k });
    first.add(plain(d.groups)[0].teamIds.includes('t01'));
    deq(d.groups[0].pots, []);
  }
  assert.strictEqual(first.size, 2);
});
check('tự xếp: ô trống đủ cho mọi đội, không có mã', () => {
  const g = draftOf({ format: 'groups_knockout', method: 'manual', teams: makeTeams(14), groupCount: 4 });
  deq(plain(g.groups).map((x) => [x.name, x.teamIds.length]), [['Bảng A', 4], ['Bảng B', 4], ['Bảng C', 3], ['Bảng D', 3]]);
  assert.ok(plain(g.groups).every((x) => x.teamIds.every((id) => id === null)));
  assert.strictEqual(g.seed, null);
  const k = draftOf({ format: KO, method: 'manual', teams: makeTeams(5) });
  assert.strictEqual(k.slots.length, 8);
  assert.strictEqual(k.byes.length, 3);
  assert.strictEqual(new Set(plain(k.byes).map((i) => i >> 1)).size, 3);
});
check('planDraw từ chối số đội ngoài giới hạn', () => {
  assert.strictEqual(h.planDraw({ format: 'round_robin', method: 'seeded', teams: makeTeams(13), seed: 'X' }).ok, false);
});

// ---- Editing a draft ----
const at = (group, index) => ({ group, index });
check('đổi chỗ hai đội khác bảng: nhóm hạt giống đi theo đội, bản gốc không đổi', () => {
  const d = draftOf({ format: 'groups_knockout', teams: makeTeams(8), groupCount: 2 });
  const before = plain(d);
  const s = plain(h.swapDrawTeams(d, at(0, 0), at(1, 3)));
  deq(d, before);
  assert.strictEqual(s.groups[0].teamIds[0], before.groups[1].teamIds[3]);
  assert.strictEqual(s.groups[0].pots[0], before.groups[1].pots[3]);
  assert.strictEqual(s.groups[1].teamIds[3], before.groups[0].teamIds[0]);
  assert.strictEqual(s.groups[1].pots[3], 1);
  assert.strictEqual(before.adjusted, false);
  assert.strictEqual(s.adjusted, true);
  assert.strictEqual(h.swapDrawTeams(h.swapDrawTeams(d, at(0, 0), at(1, 3)), at(0, 0), at(1, 3)).adjusted, true);
  deq(h.swapDrawTeams(d, at(0, 1), at(0, 1)), before);
});
check('đổi chỗ trong loại trực tiếp; ô miễn vòng đầu không đổi được', () => {
  const d = draftOf({ format: KO, teams: makeTeams(5) });
  const before = plain(d);
  const filled = before.slots.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);
  const s = plain(h.swapDrawTeams(d, at(null, filled[0]), at(null, filled[1])));
  assert.strictEqual(s.slots[filled[0]], before.slots[filled[1]]);
  assert.strictEqual(s.adjusted, true);
  deq(h.swapDrawTeams(d, at(null, filled[0]), at(null, before.byes[0])), before);
});
check('xếp tay: đặt, dời, thay đội rồi kiểm tra đủ', () => {
  const teams = makeTeams(4);
  let d = draftOf({ format: KO, method: 'manual', teams });
  d = h.placeDrawTeam(d, 't01', at(null, 0));
  d = h.placeDrawTeam(d, 't02', at(null, 1));
  d = h.placeDrawTeam(d, 't01', at(null, 1));
  deq(d.slots, ['t02', 't01', null, null]);
  d = h.placeDrawTeam(d, 't03', at(null, 0));
  deq(d.slots, ['t03', 't01', null, null]);
  d = h.placeDrawTeam(d, 't04', at(null, 2));
  deq(h.checkDraft(d, teams), { ok: false, reason: 'Còn 1 đội chưa xếp.', missing: ['t02'] });
  d = h.placeDrawTeam(d, 't02', at(null, 3));
  deq(h.checkDraft(d, teams), { ok: true, reason: 'ok', missing: [] });
  assert.strictEqual(d.adjusted, false);
});
check('xếp tay: không đặt được đội vào ô miễn vòng đầu', () => {
  const d = draftOf({ format: KO, method: 'manual', teams: makeTeams(5) });
  deq(h.placeDrawTeam(d, 't01', at(null, d.byes[0])), d);
});
check('đội đã bỏ xác nhận còn trong bản nháp thì không chốt được', () => {
  const teams = makeTeams(8);
  const d = draftOf({ format: 'groups_knockout', teams, groupCount: 2 });
  assert.strictEqual(h.checkDraft(d, teams).ok, true);
  assert.strictEqual(h.checkDraft(d, teams.slice(1)).ok, false);
  deq(h.checkDraft(d, teams.concat({ id: 'moi' })).missing, ['moi']);
});

check('hai VĐV cùng CLB trong một đội không bị đếm thành hai đội trùng CLB', () => {
  const teams = makeTeams(4, (i) => ['CLB ' + i, 'clb ' + i]);
  deq(h.planGroupDraw({ teams, groupCount: 2, seed: 'X', avoidSameClub: true }).clubConflicts, []);
});

// ---- Third place and the documents to save ----
const slotsFor = (n) => draftOf({ format: KO, teams: makeTeams(n) }).slots;
const counter = () => { let i = 0; return (col) => col + '-' + i++; };
const saveOf = (draft, thirdPlace = false) => plain(h.buildDrawSave(draft, { eventId: 'e1', revision: 3, thirdPlace, newId: counter() }));

check('tranh hạng 3 chỉ có khi đủ hai trận bán kết', () => {
  const third = (n) => h.buildKnockoutMatches(slotsFor(n), { thirdPlace: true }).filter((m) => m.round_type === 'third_place').length;
  deq([2, 3, 4, 5, 8, 16].map(third), [0, 0, 1, 1, 1, 1]);
  assert.strictEqual(h.buildKnockoutMatches(slotsFor(8), {}).length, 7);
});
check('đội thua hai trận bán kết vào hai ô khác nhau của trận tranh hạng 3', () => {
  const all = plain(h.buildKnockoutMatches(slotsFor(8), { thirdPlace: true }));
  deq(all.filter((m) => m.round_type === 'semifinal').map((m) => [m.loser_next_key, m.loser_next_slot]), [['third', 'a'], ['third', 'b']]);
  const third = all.find((m) => m.key === 'third');
  const final = all.find((m) => m.round_type === 'final');
  deq([third.round_index, third.bracket_pos, third.next_key, third.team_a_id], [final.round_index, 2, null, null]);
});
check('planKnockout nhận tranh hạng 3 và 1 đội mỗi bảng', () => {
  const standings = [['a1', 'a2'], ['b1', 'b2'], ['c1', 'c2'], ['d1', 'd2']];
  const one = h.planKnockout({ standingsByGroup: standings, advancePerGroup: 1, thirdPlace: true });
  deq(plain(one.matches).map((m) => m.round_type), ['semifinal', 'semifinal', 'final', 'third_place']);
  deq(one.qualifiers, ['a1', 'b1', 'c1', 'd1']);
});
check('getLoserAdvancement trả đội thua', () => {
  const m = { team_a_id: 'x', team_b_id: 'y', loser_next_match_id: 'm9', loser_next_slot: 'b' };
  deq(h.getLoserAdvancement(m, 'x'), { nextMatchId: 'm9', field: 'team_b_id', value: 'y' });
  deq(h.getLoserAdvancement({ ...m, loser_next_slot: 'a' }, 'y'), { nextMatchId: 'm9', field: 'team_a_id', value: 'x' });
  assert.strictEqual(h.getLoserAdvancement({ team_a_id: 'x', team_b_id: 'y' }, 'x'), null);
  assert.strictEqual(h.getLoserAdvancement(m, 'z'), null);
});
check('mọi liên kết trỏ tới trận có thật, không ô nào nhận hai đội', () => {
  for (const thirdPlace of [false, true]) {
    for (let n = 2; n <= 64; n++) {
      const { matches, eventUpdate } = saveOf(draftOf({ format: KO, teams: makeTeams(n) }), thirdPlace);
      const byId = new Map(matches.map((m) => [m.id, m.data]));
      const filled = [];
      for (const { id, data } of matches) {
        if (data.team_a_id) filled.push(id + 'a');
        if (data.team_b_id) filled.push(id + 'b');
        for (const p of ['', 'loser_']) {
          if (!data[p + 'next_match_id']) continue;
          assert.ok(byId.has(data[p + 'next_match_id']));
          filled.push(data[p + 'next_match_id'] + data[p + 'next_slot']);
        }
      }
      assert.strictEqual(new Set(filled).size, filled.length, `${n}`);
      assert.strictEqual(filled.length, matches.length * 2, `${n}`);
      assert.strictEqual(byId.get(eventUpdate.final_match_id).round_type, 'final');
      deq(eventUpdate.knockout_match_ids, matches.map((m) => m.id));
    }
  }
});
check('số trận trong bản lưu khớp countDrawMatches', () => {
  const cases = [['round_robin', 7, 1], ['groups_knockout', 14, 4], [KO, 2, 1], [KO, 3, 1], [KO, 11, 1]];
  for (const [format, n, groupCount] of cases) {
    const save = saveOf(draftOf({ format, teams: makeTeams(n), groupCount }), true);
    const count = h.countDrawMatches({ format, teamCount: n, groupCount, advancePerGroup: 2, thirdPlace: true });
    assert.strictEqual(save.matches.length, format === KO ? count.knockout : count.group, format + n);
  }
});
check('chia bảng theo hạt giống ghi đủ các trường như trước', () => {
  const save = saveOf(draftOf({ format: 'groups_knockout', teams: makeTeams(8), groupCount: 2 }));
  deq(save.groups.map((g) => g.id), ['groups-0', 'groups-7']);
  deq(Object.keys(save.groups[0].data).sort(), ['bracket_revision', 'event_id', 'group_order', 'name', 'seed_pot', 'team_ids']);
  deq(save.groups[0].data.seed_pot, [1, 2, 3, 4]);
  deq(Object.keys(save.matches[0].data).sort(), ['bracket_revision', 'court_number', 'event_id', 'group_id', 'match_number', 'round', 'round_type',
    'scheduled_time', 'score_a', 'score_b', 'status', 'team_a_id', 'team_b_id', 'winner_id']);
  assert.strictEqual(save.matches[0].data.group_id, 'groups-0');
  deq(save.eventUpdate, {
    draw_seed: 'ABCD-EFGH', draw_group_count: 2, draw_algo_version: 2, draw_method: 'seeded', draw_adjusted: false,
    bracket_revision: 3, knockout_generated: false, knockout_match_ids: [], final_match_id: null, knockout_slots: null,
  });
});
check('loại trực tiếp: không tạo bảng, ghi luôn vòng loại', () => {
  const save = saveOf(draftOf({ format: KO, teams: makeTeams(4) }));
  deq(save.groups, []);
  assert.strictEqual(save.eventUpdate.knockout_generated, true);
  assert.strictEqual(save.eventUpdate.draw_group_count, null);
  assert.ok(save.matches.every((m) => !('loser_next_match_id' in m.data)));
  deq(Object.keys(save.matches[0].data).sort(), ['bracket_pos', 'bracket_revision', 'court_number', 'event_id', 'group_id', 'next_match_id', 'next_slot',
    'round_index', 'round_type', 'scheduled_time', 'score_a', 'score_b', 'status', 'team_a_id', 'team_b_id', 'winner_id']);
});

// ---- Trang giải ----
check('dòng tóm tắt theo thể thức', () => {
  const s = (ev, n, g) => h.formatSummary(h.getEventSettings(ev), n, g);
  assert.strictEqual(s({}, 12, 3), '12 đội · Vòng bảng (3 bảng) → Loại trực tiếp');
  assert.strictEqual(s({}, 12, 0), '12 đội · Vòng bảng → Loại trực tiếp');
  assert.strictEqual(s({ format: 'round_robin', third_place: true }, 6, 1), '6 đội · Vòng tròn');
  assert.strictEqual(s({ format: KO, third_place: true }, 16, 0), '16 đội · Loại trực tiếp · Có tranh hạng 3');
});
check('trạng thái trận và tiến độ', () => {
  const list = [
    { status: 'scheduled', team_a_id: 'a', team_b_id: null },
    { status: 'scheduled', team_a_id: 'a', team_b_id: 'b' },
    { status: 'completed', team_a_id: 'a', team_b_id: 'b' },
  ];
  deq(list.map((m) => h.matchState(m)), ['waiting', 'ready', 'done']);
  deq(h.MATCH_STATE_LABELS, { waiting: 'Chờ đội', ready: 'Sẵn sàng', done: 'Đã xong' });
  deq(h.matchProgress(list), { done: 1, total: 3 });
  deq(h.matchProgress([]), { done: 0, total: 0 });
});
check('cột sơ đồ: thứ tự vòng, vị trí trong vòng, hạng 3 đứng riêng', () => {
  const saved = saveOf(draftOf({ format: KO, teams: makeTeams(8) }), true).matches.map((m) => ({ id: m.id, ...m.data }));
  const r = plain(h.knockoutColumns(saved.slice().reverse()));
  deq(r.columns.map((c) => [c.roundType, c.matches.length]), [['quarterfinal', 4], ['semifinal', 2], ['final', 1]]);
  const pos = r.columns[0].matches.map((m) => m.bracket_pos);
  deq(pos, pos.slice().sort((a, b) => a - b));
  assert.strictEqual(r.thirdPlace.round_type, 'third_place');
});
check('cột sơ đồ của giải cũ thiếu round_index vẫn đúng thứ tự', () => {
  const old = [{ id: 'g', round_type: 'group' }, { id: 'f', round_type: 'final' }, { id: 's1', round_type: 'semifinal' }, { id: 's2', round_type: 'semifinal' }];
  const r = plain(h.knockoutColumns(old));
  deq(r.columns.map((c) => c.matches.map((m) => m.id)), [['s1', 's2'], ['f']]);
  assert.strictEqual(r.thirdPlace, null);
});
const previewCards = (groupCount, settings) => {
  const tree = plain(h.knockoutTree(h.previewGroupKnockout(groupCount, settings)));
  return tree.columns.flatMap((c) => c.cells).concat(tree.thirdPlace).filter(Boolean)
    .map((c) => ({ round_type: c.match.round_type, bracket_pos: c.match.bracket_pos, code: c.code, a: c.match.team_a_id || c.fromA, b: c.match.team_b_id || c.fromB }));
};
check('khung vòng loại dự kiến khớp cách ghép thật', () => {
  const r = previewCards(2, h.getEventSettings({ third_place: true }));
  deq(r.slice(0, 2).map((m) => [m.a, m.b]), [['Nhất bảng A', 'Nhì bảng B'], ['Nhất bảng B', 'Nhì bảng A']]);
  deq(r.slice(2).map((m) => [m.round_type, m.code, m.a, m.b]), [['final', 'CK', 'Thắng BK1', 'Thắng BK2'], ['third_place', 'Hạng 3', 'Thua BK1', 'Thua BK2']]);
  deq(previewCards(1, h.getEventSettings({})).slice(0, 2).map((m) => [m.a, m.b]), [['Nhất bảng A', 'Hạng 4 bảng A'], ['Nhì bảng A', 'Hạng 3 bảng A']]);
  const three = previewCards(3, h.getEventSettings({}));
  assert.strictEqual(three.filter((m) => m.round_type === 'semifinal' && /^Nhất/.test(m.a)).length, 2, 'hai đội được miễn vòng 1 nằm sẵn ở bán kết');
});
check('sơ đồ dự kiến 6 bảng: mã trận, đội vào thẳng và đường đi khớp nhau', () => {
  const r = previewCards(6, h.getEventSettings({}));
  deq(r.map((m) => [m.code, m.bracket_pos, m.a, m.b]), [
    ['Trận 1', 2, 'Nhì bảng B', 'Nhì bảng C'], ['Trận 2', 4, 'Nhất bảng E', 'Nhì bảng F'],
    ['Trận 3', 6, 'Nhì bảng A', 'Nhì bảng D'], ['Trận 4', 8, 'Nhất bảng F', 'Nhì bảng E'],
    ['TK1', 1, 'Nhất bảng A', 'Thắng trận 1'], ['TK2', 2, 'Nhất bảng D', 'Thắng trận 2'],
    ['TK3', 3, 'Nhất bảng B', 'Thắng trận 3'], ['TK4', 4, 'Nhất bảng C', 'Thắng trận 4'],
    ['BK1', 1, 'Thắng TK1', 'Thắng TK2'], ['BK2', 2, 'Thắng TK3', 'Thắng TK4'],
    ['CK', 1, 'Thắng BK1', 'Thắng BK2'],
  ]);
});
// Sơ đồ 16 đội của chủ dự án: bảng A, B có 5 đội; C, D, E, F có 4 đội.
const OWNER_SLOTS = ['r1g0', 'r3b1', 'r1g2', 'r3g1', 'r1g1', 'r3g0', 'r2g3', 'r2g2', 'r1g4', 'r3b2', 'r1g5', 'r2g1', 'r1g3', 'r2g5', 'r2g4', 'r2g0'];
const SIZES = [5, 5, 4, 4, 4, 4];
check('cặp tự chọn: sơ đồ 16 đội có hạng 3 hợp lệ và hiện đúng tên', () => {
  assert.strictEqual(h.checkKnockoutSlots(OWNER_SLOTS, SIZES).ok, true);
  const r = previewCards(6, h.getEventSettings({ knockout_slots: OWNER_SLOTS }));
  deq(r.slice(0, 4).map((m) => [m.a, m.b]), [['Nhất bảng A', 'Hạng 3 cao nhất'], ['Nhất bảng C', 'Hạng 3 bảng B'], ['Nhất bảng B', 'Hạng 3 bảng A'], ['Nhì bảng D', 'Nhì bảng C']]);
  assert.strictEqual(r.length, 15);
});
check('cặp tự chọn: hạng 3 cao nhất chỉ xét các bảng chưa chọn hạng 3, so theo trung bình mỗi trận', () => {
  const row = (id, wins, losses, f, a) => ({ regId: id, wins, losses, ptsFor: f, ptsAgainst: a });
  const rows = SIZES.map((size, g) => Array.from({ length: size }, (_, i) => row('g' + g + 'r' + (i + 1), 1, 2, 20, 30)));
  rows[0][2] = row('g0r3', 3, 1, 44, 20); // đã vào thẳng, không được tính là hạng 3 cao nhất
  rows[4][2] = row('g4r3', 1, 2, 28, 30);
  rows[5][2] = row('g5r3', 1, 2, 25, 30);
  const ids = plain(h.resolveKnockoutSlots(OWNER_SLOTS, rows));
  deq([ids[0], ids[1], ids[5], ids[9]], ['g0r1', 'g4r3', 'g0r3', 'g5r3']);
  const plan = plain(h.planKnockout({ slots: ids, thirdPlace: true }));
  deq([plan.ok, plan.bracketSize, plan.byes, plan.qualifiers.length, plan.matches.length], [true, 16, 0, 16, 16]);
  const uneven = [[row('a1', 3, 0, 33, 9), row('a2', 2, 2, 40, 40)], [row('b1', 3, 0, 33, 9), row('b2', 2, 1, 30, 25)]];
  deq(plain(h.resolveKnockoutSlots(['r2b1', 'r1g0'], uneven)), ['b2', 'a1'], 'thắng 2/3 hơn thắng 2/4');
});
check('cặp tự chọn: chọn đội đang ở ô khác thì đổi chỗ, hạng 3 cao nhất tự đánh số lại', () => {
  deq(plain(h.changeKnockoutSlot(['r1g0', 'r2g1', 'r1g1', 'r2g0'], 1, 'r2g0')), ['r1g0', 'r2g0', 'r1g1', 'r2g1']);
  deq(plain(h.changeKnockoutSlot(['r1g0', 'r3b1', 'r1g1', 'r3b2'], 1, 'r3g0')), ['r1g0', 'r3g0', 'r1g1', 'r3b1']);
  deq(plain(h.changeKnockoutSlot(['r1g0', 'r3b1', 'r1g1', 'r3b2'], 1, 'r3b2')), ['r1g0', 'r3b2', 'r1g1', 'r3b1']);
});
check('cặp tự chọn: từ chối ô trùng, trận trống, hạng không có', () => {
  const bad = (slots, re) => { const c = h.checkKnockoutSlots(slots, [4, 4]); assert.strictEqual(c.ok, false, slots.join()); assert.match(c.reason, re); };
  bad(['r1g0', 'r1g0', 'r1g1', 'r2g1'], /hai ô/);
  bad(['', '', 'r1g1', 'r2g1'], /ít nhất một đội/);
  bad(['r1g0', 'r5g1', 'r1g1', 'r2g1'], /không có/);
  bad(['r1g0', 'r1g2', 'r1g1', 'r2g1'], /không có/);
  bad(['r1g0', 'r3b1', 'r3g0', 'r3g1'], /Không đủ bảng/);
  bad(['r1g0', 'r1g1', 'r2g0'], /Khung/);
  bad(['r1g0', 'x'], /không có/);
  assert.strictEqual(h.checkKnockoutSlots(['r1g0', '', 'r1g1', 'r2g1'], [4, 4]).ok, true, 'được miễn');
});
check('từ 4 đến 64 đội: mọi số bảng hợp lệ đều chia đều và mọi khung vòng loại đều dùng được', () => {
  for (let n = 4; n <= 64; n++) {
    assert.strictEqual(h.validateDraw({ format: 'groups_knockout', teamCount: n, groupCount: h.suggestGroupCount(n), advancePerGroup: 2 }).ok, true, n + ' đội');
    for (let g = 1; g <= 16; g++) {
      if (!h.validateGroupCount(n, g).ok) continue;
      const sizes = plain(h.groupSizes(n, g));
      assert.strictEqual(sizes.reduce((a, b) => a + b), n);
      assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
      for (let size = 2; size <= n; size *= 2) {
        const slots = plain(h.suggestKnockoutSlots(sizes, size)), c = h.checkKnockoutSlots(slots, sizes);
        assert.ok(c.ok && slots.filter(Boolean).length === size, `${n} đội, ${g} bảng, khung ${size}: ${c.reason}`);
      }
    }
  }
});
check('nhất và nhì cùng bảng ở hai nửa sơ đồ, chỉ gặp lại ở chung kết', () => {
  for (let g = 2; g <= 16; g++) {
    const slots = plain(h.defaultKnockoutSlots(g, h.getEventSettings({})));
    const half = (s) => Math.floor(slots.indexOf(s) / (slots.length / 2));
    for (let i = 0; i < g; i++) assert.notStrictEqual(half('r1g' + i), half('r2g' + i), `${g} bảng, bảng ${i + 1}`);
    assert.strictEqual(new Set(slots.filter(Boolean)).size, 2 * g);
  }
});
// ---- Số đội đi tiếp do ban tổ chức chọn ----
check('số đội đi tiếp: đọc được 3, 4; giá trị lạ về 2', () => {
  const per = (v) => h.getEventSettings({ advance_per_group: v }).advancePerGroup;
  assert.deepStrictEqual([1, 2, 3, 4, 0, -1, 2.5, '3', undefined].map(per), [1, 2, 3, 4, 2, 2, 2, 2, 2]);
});
check('chọn được tối đa bằng bảng ít đội nhất, tổng không quá 64 đội', () => {
  assert.deepStrictEqual([[5, 5], [5, 4, 4], [5], [2, 2], Array(16).fill(5)].map((s) => h.maxAdvance(plain(s))), [5, 4, 5, 2, 4]);
});
check('sơ đồ theo số đội đi tiếp: đủ hạng, đúng luật, đọc lại ra đúng số', () => {
  for (const [groups, size] of [[1, 5], [2, 5], [3, 5], [4, 4], [6, 5], [16, 4]]) {
    const sizes = Array(groups).fill(size);
    for (let per = groups === 1 ? 2 : 1; per <= h.maxAdvance(sizes); per++) {
      const slots = plain(h.advanceSlots(groups, per)), tag = `${groups} bảng lấy ${per}`;
      assert.strictEqual(slots.filter(Boolean).length, groups * per, tag);
      assert.ok(h.checkKnockoutSlots(slots, sizes).ok, tag);
      assert.strictEqual(h.advanceCount(slots, groups), per, tag);
      assert.deepStrictEqual(plain(h.advancingRanks({ format: 'groups_knockout', knockoutSlots: slots }, 0, groups)), Array.from({ length: per }, (_, i) => i + 1), tag);
      for (let i = 0; groups > 1 && i < slots.length; i += 2) if (slots[i] && slots[i + 1]) assert.notStrictEqual(slots[i].slice(2), slots[i + 1].slice(2), tag + ': cùng bảng gặp ngay');
    }
  }
  assert.strictEqual(h.advanceCount(['r1g0', 'r2g1', 'r1g1', 'r3g0'], 2), null);
});
// ---- Giao bảng cho trọng tài ----
const dutyData = () => {
  const evs = [{ id: 'e1', name: 'Đôi nam' }, { id: 'e2', name: 'Đôi nữ', format: 'round_robin' }, { id: 'e3', name: 'Chưa chốt' }];
  const grs = [{ id: 'gb', event_id: 'e1', name: 'Bảng B', group_order: 2 }, { id: 'ga', event_id: 'e1', name: 'Bảng A', group_order: 1 }, { id: 'gc', event_id: 'e2', name: 'Vòng tròn', group_order: 1 }];
  const list = [];
  [['ga', 'e1', 6], ['gb', 'e1', 6], ['gc', 'e2', 3]].forEach(([g, e, n]) => { for (let i = 0; i < n; i++) list.push({ id: g + i, event_id: e, group_id: g, round_type: 'group', match_number: i + 1, scheduled_time: '2030-01-05T0' + (7 + Math.floor(i / 2)) + ':00', status: 'scheduled' }); });
  return [evs, grs, list];
};
check('giao trọng tài: mỗi bảng một việc, vòng loại giao sau được', () => {
  const d = plain(h.refereeDuties(...dutyData()));
  assert.deepStrictEqual(d.map((x) => [x.key, x.name, x.matches.length, x.optional]), [['e1:1', 'Bảng A', 6, false], ['e1:2', 'Bảng B', 6, false], ['e1:ko', 'Vòng loại trực tiếp', 0, true], ['e2:1', 'Vòng tròn', 3, false]]);
  assert.deepStrictEqual(plain(h.uncoveredDuties(d, { 'e1:1': ['An'], 'e1:2': [] })).map((x) => x.key), ['e1:2', 'e2:1']);
});
check('hai trọng tài một bảng: chia xen kẽ, không ai hai trận cùng giờ; một người hai bảng nhận đủ', () => {
  const d = plain(h.refereeDuties(...dutyData()));
  const by = plain(h.assignMatches(d, { 'e1:1': ['An', 'Bình'], 'e1:2': ['Cúc'], 'e2:1': ['Cúc'] }));
  assert.deepStrictEqual(['ga0', 'ga1', 'ga2', 'ga3', 'ga4', 'ga5'].map((id) => by[id]), ['An', 'Bình', 'An', 'Bình', 'An', 'Bình']);
  assert.strictEqual(Object.values(by).filter((n) => n === 'Cúc').length, 9);
  const clash = plain(h.refereeClashes(d, by));
  assert.ok(clash.every((c) => c.name === 'Cúc'));
  assert.deepStrictEqual(clash.map((c) => [c.time, c.count]), [['2030-01-05T07:00', 4], ['2030-01-05T08:00', 3], ['2030-01-05T09:00', 2]]);
});
check('chia đều: bảng nào cũng có người, ai cũng có việc, số trận không lệch nhiều', () => {
  const d = plain(h.refereeDuties(...dutyData()));
  for (const n of [1, 2, 3, 4, 8]) {
    const names = Array.from({ length: n }, (_, i) => 'TT' + i), share = plain(h.shareDuties(d, names));
    assert.deepStrictEqual(plain(h.uncoveredDuties(d, share)), [], n + ' người');
    assert.deepStrictEqual([...new Set(Object.values(share).flat())].sort(), names, n + ' người');
  }
  assert.deepStrictEqual(plain(h.shareDuties(d, [])), {});
});
check('tên trọng tài: mỗi dòng một người, bỏ số thứ tự, trùng tên và dòng trống', () => {
  assert.deepStrictEqual(plain(h.parseRefereeNames(' 1. Nguyễn  An \n\n2) Bình\nbình\n- Cúc\n')), ['Nguyễn An', 'Bình', 'Cúc']);
});
// ---- Bản chia bảng của ban tổ chức ----
const readList = (text, doubles = true) => plain(h.parseGroupList(text.split('\n').map((l) => l.split('\t')), doubles));
const listShape = (r) => r.groups.map((g) => [g.letter, g.court, g.teams.map((t) => t.names.join('/'))]);
const TWO_GROUPS = [['A', 3, ['An/Bình', 'Cúc/Dung']], ['B', 4, ['Em/Giang', 'Hà/Khoa']]];
check('bản chia bảng: chữ chép từ hình, mỗi bảng một khối', () => {
  const r = readList('GIẢI MẪU 2030\nTHI ĐẤU – LÚC 8H\nBẢNG A – Sân 3\nA1 An – Bình\nA2 Cúc-Dung\nBẢNG B - SÂN 4\nB1. Em - Giang\nB2: Hà / Khoa\nAMZ – Kết nối đam mê!');
  deq(listShape(r), TWO_GROUPS);
  deq(r.problems, []);
});
check('bản chia bảng: hai bảng nằm chung một dòng', () => {
  deq(listShape(readList('BẢNG A - Sân 3 BẢNG B - Sân 4\nA1 An - Bình B1 Em - Giang\nA2 Cúc - Dung B2 Hà - Khoa')), TWO_GROUPS);
});
check('bản chia bảng: mã và tên bị tách thành dòng riêng', () => {
  deq(listShape(readList('BẢNG A - Sân 3\nA1\nA2\nAn - Bình\nCúc - Dung\nBẢNG B - Sân 4\nB1\nB2\nEm - Giang\nHà - Khoa')), TWO_GROUPS);
});
check('bản chia bảng: Excel dạng cột Bảng, Sân, VĐV 1, VĐV 2', () => {
  deq(listShape(readList('Bảng\tSân\tVĐV 1\tVĐV 2\nA\t3\tAn\tBình\nA\t3\tCúc\tDung\nB\t4\tEm\tGiang\nB\t4\tHà\tKhoa')), TWO_GROUPS);
});
check('bản chia bảng: Excel mỗi bảng một cột', () => {
  deq(listShape(readList('Bảng A - Sân 3\tBảng B - Sân 4\nAn - Bình\tEm - Giang\nCúc - Dung\tHà - Khoa')), TWO_GROUPS);
  deq(listShape(readList('Bảng A - Sân 3\t\tBảng B - Sân 4\t\nA1\tAn - Bình\tB1\tEm - Giang\nA2\tCúc - Dung\tB2\tHà - Khoa')), TWO_GROUPS);
});
check('bản chia bảng: tên có số, có chữ cái lẻ, và tên xuống dòng', () => {
  const r = readList('Bảng A\nA1 Tiến 72 - Đông A\nA2 hoàng kid -\nhải kid\nBảng B\nB1 Em - Giang\nB2 Hà - Khoa');
  deq(r.groups[0].teams.map((t) => t.names), [['Tiến 72', 'Đông A'], ['hoàng kid', 'hải kid']]);
  assert.strictEqual(r.groups[0].court, null);
});
check('bản chia bảng: nội dung đơn', () => {
  deq(listShape(readList('Bảng A\nA1 An\nA2 Bình\nBảng B\nB1 Cúc\nB2 Dung', false)), [['A', null, ['An', 'Bình']], ['B', null, ['Cúc', 'Dung']]]);
});
check('bản chia bảng: báo rõ chỗ thiếu, trùng, không đọc được', () => {
  const p = (t) => readList(t).problems.join(' | ');
  assert.match(p('chào'), /Không tìm thấy bảng nào/);
  assert.match(p('Bảng A\nA1 An - Bình\nA3 Cúc - Dung\nBảng B\nB1 E - G\nB2 H - K'), /Thiếu A2/);
  assert.match(p('Bảng A\nA1 An - Bình\nA2 Cúc - Dung\nBảng C\nC1 E - G\nC2 H - K'), /Thiếu bảng B/);
  assert.match(p('Bảng A\nA1 An - Bình\nA2 Bình - An\nBảng B\nB1 E - G\nB2 H - K'), /A1 và A2 là cùng một đội/);
  assert.match(p('Bảng A\nA1 An - Bình\nA1 Cúc - Dung\nBảng B\nB1 E - G\nB2 H - K'), /A1 xuất hiện 2 lần/);
  assert.match(p('Bảng A\nA1 An - Bình\nA2 Cúc\nBảng B\nB1 E - G\nB2 H - K'), /A2: "Cúc" chưa đủ hai tên/);
  assert.match(p('Bảng A\nA1 An - Bình\nBảng B\nB1 E - G\nB2 H - K'), /Bảng A cần ít nhất 2 đội/);
});
check('bản chia bảng: nhắc hai bảng chung sân', () => {
  assert.match(readList('Bảng A - Sân 6\nA1 An - Bình\nA2 Cúc - Dung\nBảng B - Sân 6\nB1 E - G\nB2 H - K').notes.join(), /Bảng A và B cùng ở sân 6/);
});
check('bản chia bảng: ghép với đội đã đăng ký, không kể thứ tự và dấu', () => {
  const list = readList('Bảng A\nA1 An - Bình\nA2 Cúc - Dung\nBảng B\nB1 Lê Trang - Em\nB2 Hà - Khoa');
  const m = plain(h.matchGroupList(list.groups, [{ id: 'r1', names: ['Bình', 'An'] }, { id: 'r2', names: ['Cuc', 'Dung'] }, { id: 'r3', names: ['Lê Trang (2)', 'Em'] }, { id: 'r9', names: ['X', 'Y'] }]));
  deq(m.teamIds, [['r1', 'r2'], ['r3', null]]);
  deq(m.leftover, ['r9']);
});
check('sân của bảng được ghi vào các trận của bảng đó', () => {
  const draft = { format: 'groups_knockout', method: 'manual', seed: null, adjusted: false, slots: null, byes: [], groups: [{ name: 'Bảng A', order: 1, teamIds: ['a', 'b'], pots: [], court: 3 }, { name: 'Bảng B', order: 2, teamIds: ['c', 'd'], pots: [] }] };
  let n = 0;
  const save = h.buildDrawSave(draft, { eventId: 'e', revision: 1, newId: () => 'x' + n++ });
  deq(save.matches.map((m) => m.data.court_number), [3, null]);
});
// ---- Tự xếp lịch ----
const rrMatches = (groupId, teams, extra) => plain(h.buildRoundRobin(teams)).map((m, i) => Object.assign({ id: groupId + i, group_id: groupId, round_type: 'group', team_a_id: m.a, team_b_id: m.b, status: 'scheduled', court_number: null, scheduled_time: null }, extra));
const teamsOf = (g, n) => Array.from({ length: n }, (_, i) => g + (i + 1));
const soloPlayers = (list) => { const out = {}; list.forEach((m) => { out[m.team_a_id] = [m.team_a_id]; out[m.team_b_id] = [m.team_b_id]; }); return out; };
const plan = (list, opts) => plain(h.planSchedule(list, Object.assign({ start: '2030-01-05T08:00', minutes: 15, courts: [1, 2], keepCourts: true, busy: [], playersOf: soloPlayers(list) }, opts)));
const noClash = (list, p) => {
  const placed = list.map((m) => Object.assign({}, m, { scheduled_time: p.times[m.id].time, court_number: p.times[m.id].court }));
  const seen = {};
  placed.forEach((m) => [['c' + m.court_number], [m.team_a_id], [m.team_b_id]].forEach(([k]) => { if (!k) return; const key = m.scheduled_time + k; assert.ok(!seen[key], 'trùng ' + key); seen[key] = 1; }));
  return placed;
};
check('xếp lịch: mỗi bảng một sân, đủ trận, không trùng, bảng 5 không ai đánh liền', () => {
  const list = rrMatches('A', teamsOf('a', 5)).concat(rrMatches('B', teamsOf('b', 5)));
  const p = plan(list);
  const placed = noClash(list, p);
  deq([...new Set(placed.filter((m) => m.group_id === 'A').map((m) => m.court_number))], [1]);
  deq([...new Set(placed.filter((m) => m.group_id === 'B').map((m) => m.court_number))], [2]);
  assert.strictEqual(p.end, '2030-01-05T10:30');
  assert.strictEqual(p.backToBack, 0);
});
check('xếp lịch: giữ sân đã gán, hai bảng chung sân thì đánh nối tiếp', () => {
  const list = rrMatches('A', teamsOf('a', 3), { court_number: 6 }).concat(rrMatches('B', teamsOf('b', 3), { court_number: 6 }));
  const p = plan(list, { courts: [5, 6] });
  const placed = noClash(list, p);
  assert.ok(placed.every((m) => m.court_number === 6));
  assert.ok(placed.filter((m) => m.group_id === 'A').every((m) => m.scheduled_time < '2030-01-05T08:45'));
  assert.strictEqual(plan(list, { courts: [5, 6], keepCourts: false }).end, '2030-01-05T08:45');
});
check('xếp lịch: ít bảng nhiều sân thì một bảng dùng nhiều sân', () => {
  const list = rrMatches('A', teamsOf('a', 8));
  const p = plan(list, { courts: [1, 2, 3, 4] });
  noClash(list, p);
  assert.ok(p.end <= '2030-01-05T10:15', p.end);
});
check('xếp lịch: tránh VĐV và sân đang bận ở nội dung khác', () => {
  const list = rrMatches('A', teamsOf('a', 3));
  const p = plan(list, { courts: [1], busy: [{ court: 1, time: '2030-01-05T08:00', players: [] }, { court: 9, time: '2030-01-05T08:20', players: ['a1', 'a2', 'a3'] }] });
  const times = list.map((m) => p.times[m.id].time).sort();
  deq(times, ['2030-01-05T08:45', '2030-01-05T09:00', '2030-01-05T09:15']);
});
check('xếp lịch: vòng loại chờ hết vòng bảng, trận sau chờ trận trước', () => {
  const list = rrMatches('A', teamsOf('a', 3)).concat([
    { id: 's1', round_type: 'semifinal', round_index: 1, bracket_pos: 0, next_match_id: 'f', team_a_id: 'a1', team_b_id: 'a2', status: 'scheduled' },
    { id: 's2', round_type: 'semifinal', round_index: 1, bracket_pos: 1, next_match_id: 'f', team_a_id: 'a3', team_b_id: null, status: 'scheduled' },
    { id: 'f', round_type: 'final', round_index: 2, bracket_pos: 0, team_a_id: null, team_b_id: null, status: 'scheduled' }]);
  const p = plan(list);
  const lastGroup = list.slice(0, 3).map((m) => p.times[m.id].time).sort().pop();
  assert.ok(p.times.s1.time > lastGroup && p.times.s2.time > lastGroup);
  assert.ok(p.times.f.time > p.times.s1.time && p.times.f.time > p.times.s2.time);
});
check('xếp lịch: trận đã có giờ của chính nội dung này được giữ nguyên và chờ xong', () => {
  const fixed = [{ id: 'g', round_type: 'group', status: 'scheduled', scheduled_time: '2030-01-05T09:00', court_number: 1, team_a_id: 'x', team_b_id: 'y' }];
  const p = plan([{ id: 'q', round_type: 'final', round_index: 1, bracket_pos: 0, team_a_id: 'x', team_b_id: 'z', status: 'scheduled' }], { fixed });
  deq(p.times, { q: { time: '2030-01-05T09:15', court: 1 } });
});
check('xếp lịch: báo lỗi khi thiếu sân, giờ hoặc phút sai', () => {
  const list = rrMatches('A', teamsOf('a', 3));
  assert.match(plan(list, { courts: [] }).reason, /ít nhất 1 sân/);
  assert.match(plan(list, { start: '' }).reason, /giờ bắt đầu/);
  assert.match(plan(list, { minutes: 0 }).reason, /phút/);
  assert.match(plan([]).reason, /Không có trận/);
});
check('mô tả số đội mỗi bảng', () => {
  assert.strictEqual(h.groupSizesText(37, 8), '5 bảng 5 đội, 3 bảng 4 đội');
  assert.strictEqual(h.groupSizesText(32, 8), 'mỗi bảng 4 đội');
});
check('cặp tự chọn: gợi ý sẵn khung 4, 8, 16 đội đều hợp lệ; tổng số trận tính theo khung', () => {
  [4, 8, 16].forEach((size) => {
    const slots = plain(h.suggestKnockoutSlots(SIZES, size));
    assert.strictEqual(slots.length, size);
    assert.ok(slots.every(Boolean));
    assert.strictEqual(h.checkKnockoutSlots(slots, SIZES).ok, true, h.checkKnockoutSlots(slots, SIZES).reason);
  });
  assert.strictEqual(h.countDrawMatches({ format: 'groups_knockout', teamCount: 26, groupCount: 6, advancePerGroup: 2, thirdPlace: true, knockoutSlots: OWNER_SLOTS }).knockout, 16);
  deq(plain(h.advancingRanks(h.getEventSettings({ knockout_slots: OWNER_SLOTS }), 0, 6)), [1, 2, 3]);
  deq(plain(h.advancingRanks(h.getEventSettings({ knockout_slots: OWNER_SLOTS }), 4, 6)), [1, 2]);
  deq(plain(h.advancingRanks(h.getEventSettings({}), 4, 6)), [1, 2]);
});
check('tìm tên không phân biệt dấu', () => {
  assert.strictEqual(h.foldVietnamese('  ĐẶNG  Quốc Hưng '), 'dang quoc hung');
  assert.strictEqual(h.foldVietnamese(null), '');
});
check('kiểm phiếu tạo giải chỉ đúng bước và ô bị thiếu', () => {
  const ev = { event_type: 'mixed', name: 'Đôi nam nữ', format: KO };
  const ok = { name: 'Giải A', start_date: '2027-01-15', end_date: '', court_count: 8, events: [ev] };
  const v = (o) => { const r = h.validateTournamentForm({ ...ok, ...o }); assert.strictEqual(!!r.reason, !r.ok); return [r.ok, r.step, r.field]; };
  deq(v({}), [true, null, null]);
  deq(v({ name: ' ' }), [false, 1, 'name']);
  deq(v({ start_date: '' }), [false, 1, 'start_date']);
  deq(v({ end_date: '2027-01-14' }), [false, 1, 'end_date']);
  deq(v({ court_count: 0 }), [false, 1, 'court_count']);
  deq(v({ events: [] }), [false, 2, 'events']);
  deq(v({ events: [{ ...ev, name: '' }] }), [false, 2, 'events.0.name']);
  deq(v({ events: [{ ...ev, rating_min: 4, rating_max: 3 }] }), [false, 2, 'events.0.rating_min']);
  deq(v({ events: [ev, { ...ev, name: ' đôi NAM nữ' }] }), [false, 2, 'events.1.name'], 'trùng tên nội dung');
});
check('bản ghi tạo giải', () => {
  const form = { name: ' Giải A ', start_date: '2027-01-15', court_count: 8, status: 'open', events: [
    { event_type: 'mixed', name: 'Đôi nam nữ', format: 'groups_knockout', third_place: true },
    { event_type: 'mens_singles', name: ' Đơn nam ', format: 'round_robin', third_place: true, entry_fee: 200000, max_players: 8, rating_min: 3, rating_max: 3.5 },
  ] };
  const r = plain(h.buildTournamentSave(form, { tournament: 't1', events: ['e1', 'e2'] }, 'NOW'));
  deq(r.tournament, { id: 't1', data: { name: 'Giải A', start_date: '2027-01-15', end_date: '2027-01-15', venue: 'Sân AMZ Pickleball', court_count: 8, status: 'open', description: '', created_at: 'NOW' } });
  deq(r.events, [
    { id: 'e1', data: { tournament_id: 't1', name: 'Đôi nam nữ', event_type: 'mixed', status: 'open', rating_min: null, rating_max: null, max_players: null, entry_fee: 0, format: 'groups_knockout', third_place: true, advance_per_group: 2 } },
    { id: 'e2', data: { tournament_id: 't1', name: 'Đơn nam', event_type: 'mens_singles', status: 'open', rating_min: 3, rating_max: 3.5, max_players: 8, entry_fee: 200000, format: 'round_robin', third_place: false, advance_per_group: 2 } },
  ]);
});
check('bản chốt ghi số đội đi tiếp khi chia bảng', () => {
  const draft = draftOf({ format: 'groups_knockout', teams: makeTeams(8), groupCount: 2 });
  const save = (o) => plain(h.buildDrawSave(draft, { eventId: 'e1', revision: 1, thirdPlace: false, newId: counter(), ...o })).eventUpdate;
  assert.strictEqual(save({ advancePerGroup: 1 }).advance_per_group, 1);
  assert.strictEqual('advance_per_group' in save({}), false);
});

check('matchSections orders groups, knockout rounds and third place', function() {
  var groups = [
    { id: 'gb', name: 'Bảng B', group_order: 2 },
    { id: 'empty', name: 'Empty', group_order: 3 },
    { id: 'ga', name: 'Bảng A', group_order: 1 }
  ];
  var matches = [
    { id: 'f', round_type: 'final' },
    { id: 'b', round_type: 'group', group_id: 'gb' },
    { id: 'third', round_type: 'third_place' },
    { id: 's', round_type: 'semifinal' },
    { id: 'a', round_type: 'group', group_id: 'ga' },
    { id: 'q', round_type: 'quarterfinal' },
    { id: 'r16', round_type: 'round_of_16' },
    { id: 'r32', round_type: 'round_of_32' },
    { id: 'r64', round_type: 'round_of_64' }
  ];
  var result = h.matchSections(matches, groups);
  deq(result.map(function(section) {
    return [section.key, section.name, section.roundType,
      section.matches.map(function(match) { return match.id; })];
  }), [
    ['ga', 'Bảng A', 'group', ['a']],
    ['gb', 'Bảng B', 'group', ['b']],
    ['round_of_64', '', 'round_of_64', ['r64']],
    ['round_of_32', '', 'round_of_32', ['r32']],
    ['round_of_16', '', 'round_of_16', ['r16']],
    ['quarterfinal', '', 'quarterfinal', ['q']],
    ['semifinal', '', 'semifinal', ['s']],
    ['third_place', '', 'third_place', ['third']],
    ['final', '', 'final', ['f']]
  ]);
  deq(h.matchSections([], groups), []);
});

check('matchSections sorts by match number, bracket position, then id', function() {
  var matches = [
    { id: 'late', round_type: 'group', group_id: 'g', match_number: 2 },
    { id: 'pos', round_type: 'group', group_id: 'g', match_number: 1, bracket_pos: 1 },
    { id: 'b', round_type: 'group', group_id: 'g', match_number: 1 },
    { id: 'a', round_type: 'group', group_id: 'g', match_number: 1, bracket_pos: 0 }
  ];
  var result = h.matchSections(matches, [{ id: 'g', name: 'G', group_order: 1 }]);
  deq(result[0].matches.map(function(match) { return match.id; }),
    ['a', 'b', 'pos', 'late']);
});

check('matchSections keeps unmatched matches last and preserves every occurrence', function() {
  var duplicate = { id: 'duplicate', round_type: 'unknown', match_number: 2 };
  var matches = [
    duplicate,
    { id: 'orphan', round_type: 'group', group_id: 'missing', match_number: 1 },
    { id: 'final', round_type: 'final', group_id: 'g' },
    duplicate,
    { id: 'legacy', group_id: 'g', match_number: 3 }
  ];
  var groups = [
    { id: 'g', name: 'G', group_order: 1 },
    { id: 'g', name: 'Duplicate group', group_order: 2 }
  ];
  var result = h.matchSections(matches, groups);
  deq(result.map(function(section) { return section.key; }), ['final', 'other']);
  deq(result[1], {
    key: 'other',
    name: 'Trận khác',
    roundType: 'group',
    matches: [matches[1], duplicate, duplicate, matches[4]]
  });
  var flattened = [];
  result.forEach(function(section) {
    flattened = flattened.concat(section.matches);
  });
  assert.strictEqual(flattened.length, matches.length);
  matches.forEach(function(match) {
    assert.strictEqual(flattened.filter(function(item) {
      return item === match;
    }).length, matches.filter(function(item) {
      return item === match;
    }).length);
  });
  deq(h.matchSections([{ id: 'third', round_type: 'third_place' }], [])
    .map(function(section) { return section.key; }), ['third_place']);
});

check('filterMatches uses matchState for done and pending and returns a new array', function() {
  var matches = [
    { id: 'waiting', status: 'scheduled', team_a_id: 'a' },
    { id: 'ready', status: 'scheduled', team_a_id: 'a', team_b_id: 'b' },
    { id: 'done', status: 'completed' },
    { id: 'cancelled', status: 'cancelled' }
  ];
  deq(h.filterMatches(matches, 'pending'), [matches[0], matches[1], matches[3]]);
  deq(h.filterMatches(matches, 'done'), [matches[2]]);
  deq(h.filterMatches(matches, 'all'), matches);
  assert.notStrictEqual(h.filterMatches(matches, 'all'), matches);
  deq(h.filterMatches([], 'pending'), []);
});

check('sortByTime orders time, numeric court, then id with missing values last', function() {
  var matches = [
    { id: 'missing-b' },
    { id: 'court10', scheduled_time: '2027-01-15T09:00', court_number: 10 },
    { id: 'no-court', scheduled_time: '2027-01-15T09:00', court_number: null },
    { id: 'b', scheduled_time: '2027-01-15T09:00', court_number: '2' },
    { id: 'earliest', scheduled_time: '2027-01-14T23:00', court_number: 9 },
    { id: 'a', scheduled_time: '2027-01-15T09:00', court_number: 2 },
    { id: 'missing-a', scheduled_time: '', court_number: null },
    { id: 'unscheduled-court', scheduled_time: null, court_number: 1 },
    { id: 'later', scheduled_time: '2027-01-15T10:00', court_number: 1 }
  ];
  deq(h.sortByTime(matches).map(function(match) { return match.id; }), [
    'earliest', 'a', 'b', 'court10', 'no-court', 'later',
    'unscheduled-court', 'missing-a', 'missing-b'
  ]);
  assert.notStrictEqual(h.sortByTime(matches), matches);
  deq(h.sortByTime([]), []);
});

check('timeInputMode uses time for an empty or same-date single-day schedule', function() {
  var tournament = { start_date: '2027-01-15', end_date: '' };
  deq(h.timeInputMode({}, tournament),
    { type: 'time', date: '2027-01-15', value: '' });
  deq(h.timeInputMode({ scheduled_time: null }, tournament),
    { type: 'time', date: '2027-01-15', value: '' });
  deq(h.timeInputMode({ scheduled_time: '2027-01-15T08:35:59' }, tournament),
    { type: 'time', date: '2027-01-15', value: '08:35' });
  deq(h.timeInputMode({ scheduled_time: '2027-01-15T08:35' },
    { start_date: '2027-01-15', end_date: '2027-01-15' }),
    { type: 'time', date: '2027-01-15', value: '08:35' });
});

check('timeInputMode falls back for multiple days, another date or missing dates', function() {
  var match = { scheduled_time: '2027-01-16T08:35:59' };
  deq(h.timeInputMode(match, { start_date: '2027-01-15' }),
    { type: 'datetime-local', date: '', value: '2027-01-16T08:35' });
  deq(h.timeInputMode(match,
    { start_date: '2027-01-16', end_date: '2027-01-17' }),
    { type: 'datetime-local', date: '', value: '2027-01-16T08:35' });
  ['', '2027-1-15', '2027-01-15-extra'].forEach(function(start) {
    deq(h.timeInputMode({}, { start_date: start }),
      { type: 'datetime-local', date: '', value: '' });
  });
  deq(h.timeInputMode(match, {}),
    { type: 'datetime-local', date: '', value: '2027-01-16T08:35' });
});

check('scheduledTime clears empty values and combines only time mode', function() {
  var mode = { type: 'time', date: '2027-01-15' };
  assert.strictEqual(h.scheduledTime(mode, ''), null);
  assert.strictEqual(h.scheduledTime(mode, '08:35'), '2027-01-15T08:35');
  assert.strictEqual(h.scheduledTime({ type: 'datetime-local', date: '' }, ''), null);
  assert.strictEqual(h.scheduledTime({ type: 'datetime-local', date: '' },
    '2027-01-16T09:45'), '2027-01-16T09:45');
});

check('round-robin podium waits for every match and ranks teams from matches', function() {
  var settings = { format: 'round_robin' };
  var matches = [
    { team_a_id: 'a', team_b_id: 'b', score_a: 11, score_b: 5,
      winner_id: 'a', status: 'completed' },
    { team_a_id: 'a', team_b_id: 'c', score_a: 11, score_b: 4,
      winner_id: 'a', status: 'completed' },
    { team_a_id: 'b', team_b_id: 'c', score_a: 11, score_b: 3,
      winner_id: 'b', status: 'completed' }
  ];
  var groups = [{ id: 'g', team_ids: ['unplayed', 'c', 'b', 'a'] }];
  deq(h.eventPodium(settings, [], groups), []);
  deq(h.eventPodium(settings, matches.concat({ status: 'scheduled' }), groups), []);
  deq(h.eventPodium(settings, matches, groups), [
    { rank: 1, teamId: 'a' },
    { rank: 2, teamId: 'b' },
    { rank: 3, teamId: 'c' }
  ]);
  deq(h.eventPodium(settings, matches.slice(0, 1), []), [
    { rank: 1, teamId: 'a' },
    { rank: 2, teamId: 'b' }
  ]);
});

// ---- Honours ----
const koMatch = (round, a, b, sa, sb, more) => Object.assign({ round_type: round, team_a_id: a, team_b_id: b, score_a: sa, score_b: sb, winner_id: sa > sb ? a : b, status: 'completed' }, more);
const koList = () => [koMatch('group', 'a', 'c', 11, 4), koMatch('group', 'b', 'a', 11, 9), koMatch('semifinal', 'a', 'd', 11, 6), koMatch('semifinal', 'b', 'c', 11, 8), koMatch('final', 'b', 'a', 7, 11)];

check('hai đội thua bán kết đồng hạng ba khi giải không có trận tranh hạng ba', () => {
  const ko = { format: 'knockout' };
  deq(h.eventPodium(ko, koList(), []).map((p) => p.rank + p.teamId), ['1a', '2b', '3d', '3c']);
  deq(h.eventPodium(ko, koList().concat({ round_type: 'third_place', status: 'scheduled', team_a_id: 'c', team_b_id: 'd' }), []).map((p) => p.rank + p.teamId), ['1a', '2b'], 'còn trận tranh hạng ba thì chờ');
  deq(h.eventPodium(ko, koList().concat(koMatch('third_place', 'c', 'd', 5, 11)), []).map((p) => p.rank + p.teamId), ['1a', '2b', '3d']);
  deq(h.eventPodium(ko, [koMatch('semifinal', 'b', 'c', 11, 8), koMatch('final', 'a', 'b', 11, 2)], []).map((p) => p.rank + p.teamId), ['1a', '2b', '3c'], 'ba đội: chỉ một bán kết');
});

check('thành tích vinh danh tính từ kết quả thật', () => {
  const ko = { format: 'knockout' }, facts = (list, set = ko) => h.eventHonors(set, list, []).teams.map((t) => t.fact);
  const all = h.eventHonors(ko, koList(), []);
  assert.strictEqual(all.joint, true);
  deq(facts(koList()), ['Thắng chung kết 11–7, thắng 3 trên 4 trận', 'Vào chung kết, thắng 2 trên 3 trận', 'Vào bán kết', 'Vào bán kết']);
  assert.strictEqual(facts([koMatch('semifinal', 'a', 'd', 11, 6), koMatch('final', 'a', 'b', 2, 1)])[0], 'Thắng chung kết 2–1, toàn thắng 2 trận');
  assert.strictEqual(facts([koMatch('semifinal', 'a', 'd', 11, 6), koMatch('final', 'a', 'b', 11, 0, { incident: { type: 'retired', team_id: 'b' } })])[0], 'Vô địch, toàn thắng 2 trận', 'đối thủ bỏ cuộc thì không khoe tỷ số');
  assert.strictEqual(facts(koList().concat(koMatch('third_place', 'c', 'd', 5, 11)))[2], 'Thắng trận tranh hạng ba 11–5, thắng 1 trên 2 trận');
  const rr = [koMatch('group', 'a', 'b', 11, 9), koMatch('group', 'b', 'c', 11, 2), koMatch('group', 'c', 'a', 3, 11)];
  deq(facts(rr, { format: 'round_robin' }), ['Toàn thắng 2 trận', 'Thắng 1 trên 2 trận', 'Lên bục sau 2 trận']);
  assert.strictEqual(h.eventHonors(ko, [], []), null);
});

check('trận bị hủy do rút lui không tính vào thành tích', () => {
  const gone = { round_type: 'group', team_a_id: 'a', team_b_id: 'x', score_a: 0, score_b: 0, winner_id: null, status: 'completed', incident: { type: 'withdrawn', team_id: 'x' } };
  assert.strictEqual(h.eventHonors({ format: 'knockout' }, koList().concat(gone), []).teams[0].fact, 'Thắng chung kết 11–7, thắng 3 trên 4 trận');
});

check('round-robin podium reuses standings tie-breaks and returns at most three', function() {
  var matches = [
    { team_a_id: 'a', team_b_id: 'b', score_a: 11, score_b: 9,
      winner_id: 'a', status: 'completed' },
    { team_a_id: 'b', team_b_id: 'c', score_a: 11, score_b: 2,
      winner_id: 'b', status: 'completed' },
    { team_a_id: 'c', team_b_id: 'a', score_a: 11, score_b: 8,
      winner_id: 'c', status: 'completed' },
    { team_a_id: 'a', team_b_id: 'd', score_a: 11, score_b: 0,
      winner_id: 'a', status: 'completed' }
  ];
  deq(h.eventPodium({ format: 'round_robin' }, matches, []), [
    { rank: 1, teamId: 'a' },
    { rank: 2, teamId: 'b' },
    { rank: 3, teamId: 'c' }
  ]);
});

check('knockout podium requires a completed final and ignores bracket positions', function() {
  var finalMatch = {
    round_type: 'final', team_a_id: 'a', team_b_id: 'b',
    winner_id: 'b', status: 'completed', bracket_pos: 99
  };
  var third = {
    round_type: 'third_place', team_a_id: 'c', team_b_id: 'd',
    winner_id: 'd', status: 'completed', bracket_pos: 1
  };
  ['knockout', 'groups_knockout'].forEach(function(format) {
    var settings = { format: format };
    deq(h.eventPodium(settings, [], []), []);
    deq(h.eventPodium(settings, [third], []), []);
    deq(h.eventPodium(settings, [
      { round_type: 'final', status: 'scheduled' }, third
    ], []), []);
    deq(h.eventPodium(settings, [third, finalMatch], []), [
      { rank: 1, teamId: 'b' },
      { rank: 2, teamId: 'a' },
      { rank: 3, teamId: 'd' }
    ]);
    deq(h.eventPodium(settings, [finalMatch,
      { round_type: 'third_place', status: 'scheduled' }
    ], []), [{ rank: 1, teamId: 'b' }, { rank: 2, teamId: 'a' }]);
  });
  deq(h.eventPodium({ format: 'knockout' }, [{
    round_type: 'final', team_a_id: 'a', team_b_id: 'b',
    winner_id: 'a', status: 'completed'
  }], []), [{ rank: 1, teamId: 'a' }, { rank: 2, teamId: 'b' }]);
});

check('all six helpers preserve frozen inputs', function() {
  function freeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.keys(value).forEach(function(key) { freeze(value[key]); });
      Object.freeze(value);
    }
    return value;
  }

  var matches = freeze([
    {
      id: 'f', round_type: 'final', status: 'completed',
      team_a_id: 'a', team_b_id: 'b', winner_id: 'a',
      score_a: 11, score_b: 5, scheduled_time: '2027-01-15T09:00',
      court_number: 2
    },
    {
      id: 'g', round_type: 'group', group_id: 'g1', status: 'completed',
      team_a_id: 'a', team_b_id: 'c', winner_id: 'a',
      score_a: 11, score_b: 6, match_number: 1
    }
  ]);
  var groups = freeze([{ id: 'g1', name: 'G', group_order: 1 }]);
  var tournament = freeze({ start_date: '2027-01-15', end_date: '' });
  var mode = freeze({ type: 'time', date: '2027-01-15' });
  var settings = freeze({ format: 'knockout' });
  var rrSettings = freeze({ format: 'round_robin' });
  var before = plain([matches, groups, tournament, mode, settings, rrSettings]);

  h.matchSections(matches, groups);
  h.filterMatches(matches, 'pending');
  h.sortByTime(matches);
  h.timeInputMode(matches[0], tournament);
  h.scheduledTime(mode, '10:00');
  h.eventPodium(settings, matches, groups);
  h.eventPodium(rrSettings, matches, groups);

  deq([matches, groups, tournament, mode, settings, rrSettings], before);
});

check('điều phối sân: gợi ý không trùng người, ưu tiên sân đã xếp, báo ai đang bận', () => {
  const m = (id, a, b, extra) => Object.assign({ id, team_a_id: a, team_b_id: b, status: 'scheduled' }, extra);
  const people = { A: ['a1', 'a2'], B: ['b1', 'b2'], C: ['c1', 'c2'], D: ['d1', 'd2'], E: ['e1', 'e2'], F: ['f1', 'f2'], A2: ['a1', 'x'] };
  const plan = h.planCourts([
    m('live', 'A', 'B', { court_number: 2, on_court_at: '2026-12-27T01:00:00Z' }),
    m('busy', 'A2', 'C', { scheduled_time: '2026-12-27T08:00' }),
    m('one', 'C', 'D', { scheduled_time: '2026-12-27T08:10' }),
    m('two', 'C', 'E', { scheduled_time: '2026-12-27T08:20' }),
    m('three', 'E', 'F', { scheduled_time: '2026-12-27T08:30', court_number: 1 }),
    m('done', 'E', 'F', { status: 'completed', court_number: 3, on_court_at: 'x' }),
    m('wait', 'E', null)
  ], 4, people);
  assert.deepStrictEqual(Array.from(plan.courts, (c) => [c.number, c.match && c.match.id, c.next && c.next.id]), [[1, null, 'three'], [2, 'live', null], [3, null, 'one'], [4, null, null]]);
  assert.deepStrictEqual(Array.from(plan.queue, (q) => q.match.id), ['busy', 'one', 'two', 'three']);
  assert.strictEqual(JSON.stringify(plan.queue[0].busy), '[{"player":"a1","court":2}]');
});

console.log(`\n${passCount} passed, ${failCount} failed`);
if (failCount > 0) process.exit(1);
