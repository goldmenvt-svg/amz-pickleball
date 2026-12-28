// Teams that cannot finish, do not come or withdraw (USA Pickleball 2026: 15.B.4.a, 18.F, 22.G, 23.A, 23.B).
// events.withdrawn = {team id: reason} is the only record that keeps a team out of the group standings.
// A cancelled match is a completed 0-0 without Elo, marked with `incident`, so every "all matches done" check still works.

/* global confirm, _fsdb, events, matches, toast, showToastError, showLoading, getTeamName, matchState, planWithdrawal, bracketRevision,
   getScoreTransactionMatchState, createScoreTransactionError, getKnockoutAdvancement, getLoserAdvancement, advanceTeamIn,
   renderScores, refreshTournamentPage, reloadAfterRemoteChange, TourUI */

var INCIDENT_LABELS = { withdrawn: 'Rút lui', retired: 'Bỏ trận', no_show: 'Vắng mặt' };
var INCIDENT_VERBS = { withdrawn: ' rút lui', retired: ' không đánh tiếp được', no_show: ' vắng mặt' };

function incidentText(incident) { return getTeamName(incident.team_id) + INCIDENT_VERBS[incident.type]; }

function withdrawnTeams(evId) {
  var ev = events.find(function(e) { return e.id === evId; });
  return (ev && ev.withdrawn) || {};
}

function isCancelledFor(match, teamId) { return !!match.incident && match.incident.type === 'withdrawn' && match.incident.team_id === teamId; }

// Does its reads at once and returns the function that queues the writes, as Firestore wants all reads first.
async function readWithdrawal(transaction, evId, teamId, reason, exceptMatchId) {
  var eventRef = _fsdb.collection('events').doc(evId), eventSnap = await transaction.get(eventRef);
  if (!eventSnap.exists || eventSnap.data().knockout_generated === true) throw createScoreTransactionError('teams_changed');
  var refs = matches.filter(function(m) {
    return m.event_id === evId && m.round_type === 'group' && m.id !== exceptMatchId && (m.team_a_id === teamId || m.team_b_id === teamId);
  }).map(function(m) { return { id: m.id, ref: _fsdb.collection('matches').doc(m.id) }; });
  var open = [];
  for (var i = 0; i < refs.length; i++) {
    var snap = await transaction.get(refs[i].ref);
    // The SDK reruns a transaction whose answer was lost: matches this team already left are written again.
    if (snap.exists && (getScoreTransactionMatchState(snap.data()).ok || isCancelledFor(snap.data(), teamId))) open.push(refs[i]);
  }
  return function() {
    var update = { withdrawn: Object.assign({}, eventSnap.data().withdrawn), bracket_revision: bracketRevision(eventSnap.data()) + 1 };
    update.withdrawn[teamId] = reason;
    transaction.update(eventRef, update);
    return {
      eventId: evId, eventUpdate: update,
      writes: open.map(function(m) {
        var data = { status: 'completed', score_a: 0, score_b: 0, winner_id: null, elo_applied: false, incident: { type: 'withdrawn', team_id: teamId } };
        transaction.update(m.ref, data);
        return { id: m.id, data: data };
      })
    };
  };
}

function applyWrites(change) {
  change.writes.forEach(function(w) {
    var local = matches.find(function(m) { return m.id === w.id; });
    if (local) Object.assign(local, w.data);
  });
  var ev = events.find(function(e) { return e.id === change.eventId; });
  if (ev) Object.assign(ev, change.eventUpdate);
}

function showIncidentChange(change) {
  applyWrites(change);
  renderScores();
  refreshTournamentPage();
}

// A match decided without being played: no Elo. o: {teamAId, teamBId, scoreA, scoreB, games, incident, sheetId}.
function commitWalkover(matchId, o) {
  var matchRef = _fsdb.collection('matches').doc(matchId);
  return _fsdb.runTransaction(async function(transaction) {
    var snap = await transaction.get(matchRef);
    if (!snap.exists) throw createScoreTransactionError('match_not_found');
    var match = snap.data(), sheetRef = o.sheetId ? _fsdb.collection('score_sheets').doc(o.sheetId) : null;
    if (sheetRef) {
      var sheetSnap = await transaction.get(sheetRef);
      if (!sheetSnap.exists || ['new', 'review'].indexOf(sheetSnap.data().status) < 0) throw createScoreTransactionError('sheet_used');
    }
    var state = getScoreTransactionMatchState(match);
    if (!state.ok) throw createScoreTransactionError(state.reason);
    if (match.team_a_id !== o.teamAId || match.team_b_id !== o.teamBId) throw createScoreTransactionError('teams_changed');
    async function read(id) {
      if (!id) return null;
      var ref = _fsdb.collection('matches').doc(id), next = await transaction.get(ref);
      return { ref: ref, data: next.exists ? next.data() : null };
    }
    var next = await read(match.next_match_id), loserNext = await read(match.loser_next_match_id);
    var withdraw = match.round_type === 'group' ? await readWithdrawal(transaction, match.event_id, o.incident.team_id, o.incident.type, matchId) : null;

    var winnerId = o.incident.team_id === match.team_a_id ? match.team_b_id : match.team_a_id;
    var data = { score_a: o.scoreA, score_b: o.scoreB, games: o.games || null, score_sheet_id: o.sheetId || null, winner_id: winnerId, status: 'completed', elo_applied: false, incident: o.incident };
    transaction.update(matchRef, data);
    if (sheetRef) transaction.update(sheetRef, { status: 'applied' });
    var change = withdraw ? withdraw() : { writes: [] };
    change.writes.push({ id: matchId, data: data });
    [[next, getKnockoutAdvancement(match, winnerId)], [loserNext, getLoserAdvancement(match, winnerId)]].forEach(function(pair) {
      var moved = pair[0] && advanceTeamIn(transaction, pair[0].ref, pair[0].data, pair[1]), slot = {};
      if (!moved) return;
      slot[moved.field] = moved.value;
      change.writes.push({ id: moved.nextMatchId, data: slot });
    });
    return change;
  });
}

function commitGroupWithdrawal(evId, teamId) {
  return _fsdb.runTransaction(async function(transaction) { return (await readWithdrawal(transaction, evId, teamId, 'withdrawn', null))(); });
}

// Puts the cancelled matches back; one whose opponent has withdrawn too stays 0-0 on the opponent's account.
function commitTeamReturn(evId, teamId) {
  var eventRef = _fsdb.collection('events').doc(evId);
  return _fsdb.runTransaction(async function(transaction) {
    var eventSnap = await transaction.get(eventRef);
    if (!eventSnap.exists || eventSnap.data().knockout_generated === true) throw createScoreTransactionError('teams_changed');
    var update = { withdrawn: Object.assign({}, eventSnap.data().withdrawn), bracket_revision: bracketRevision(eventSnap.data()) + 1 }, list = [];
    delete update.withdrawn[teamId];
    var ids = matches.filter(function(m) { return m.event_id === evId && isCancelledFor(m, teamId); }).map(function(m) { return m.id; });
    for (var i = 0; i < ids.length; i++) {
      var ref = _fsdb.collection('matches').doc(ids[i]), snap = await transaction.get(ref);
      if (snap.exists && isCancelledFor(snap.data(), teamId)) list.push({ id: ids[i], ref: ref, match: snap.data() });
    }
    transaction.update(eventRef, update);
    return {
      eventId: evId, eventUpdate: update,
      writes: list.map(function(x) {
        var other = x.match.team_a_id === teamId ? x.match.team_b_id : x.match.team_a_id;
        var data = update.withdrawn[other] ? { incident: { type: 'withdrawn', team_id: other } } : { status: 'scheduled', score_a: null, score_b: null, winner_id: null, incident: null };
        transaction.update(x.ref, data);
        return { id: x.id, data: data };
      })
    };
  });
}

async function runIncident(commit, done) {
  showLoading(true);
  try {
    showIncidentChange(await commit());
    toast(done);
  } catch (e) {
    if (e && e.scoreTransactionReason) await reloadAfterRemoteChange();
    else showToastError('Chưa ghi được, hãy kiểm tra mạng rồi bấm lại.');
  } finally { showLoading(false); }
}

Object.assign(TourUI.actions, {
  'team-withdraw': function(d) {
    var ev = TourUI.event(TourUI.state.eventId), name = getTeamName(d.id);
    var plan = planWithdrawal(matches.filter(function(m) { return m.event_id === ev.id; }), d.id);
    if (plan.kind === 'none') { showToastError(name + ' không còn trận nào phải đấu.'); return; }
    if (plan.kind === 'waiting') { showToastError('Trận tới của ' + name + ' chưa có đối thủ. Khi biết đối thủ, hãy bấm lại để đối thủ vào thẳng.'); return; }
    if (plan.kind === 'knockout') {
      var m = plan.open[0], other = m.team_a_id === d.id ? m.team_b_id : m.team_a_id;
      if (!confirm(name + ' rút lui?\n\n- ' + getTeamName(other) + ' thắng trận này mà không cần đấu, ghi 0–0.\n- Không tính Elo.\n\nViệc này không hoàn tác được.')) return;
      return runIncident(function() {
        return commitWalkover(m.id, { teamAId: m.team_a_id, teamBId: m.team_b_id, scoreA: 0, scoreB: 0, incident: { type: 'withdrawn', team_id: d.id } });
      }, 'Đã ghi rút lui. ' + getTeamName(other) + ' thắng trận.');
    }
    if (!confirm(name + ' rút lui?\n\n- ' + plan.open.length + ' trận chưa đánh ghi 0–0, không tính Elo.\n- ' + plan.played + ' trận đã đánh vẫn tính Elo nhưng không tính vào xếp hạng của đội nào.\n- Đội này không được vào vòng loại trực tiếp.\n\nHoàn tác được khi chưa tạo vòng loại trực tiếp.')) return;
    return runIncident(function() { return commitGroupWithdrawal(ev.id, d.id); }, 'Đã ghi ' + name + ' rút lui.');
  },
  'team-return': function(d) {
    var evId = TourUI.state.eventId, name = getTeamName(d.id), reason = withdrawnTeams(evId)[d.id];
    if (!confirm('Cho ' + name + ' thi đấu lại?\n\nCác trận ghi 0–0 của đội trở về "chưa đấu", kết quả của đội được tính lại vào xếp hạng.' + (reason === 'withdrawn' ? '' : '\nTrận xảy ra sự cố vẫn giữ kết quả đã ghi: đội này thua trận đó.'))) return;
    return runIncident(function() { return commitTeamReturn(evId, d.id); }, name + ' đã trở lại thi đấu.');
  }
});
