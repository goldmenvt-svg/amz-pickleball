// "Sân" tab of the tournament page: what is on every court now, and which match goes on next.
// A match on court has `on_court_at`; saving its result frees the court.

/* global document, setInterval, _fsdb, esc, toast, showToastError, tournaments, registrations, matches, groups, eventsOfTournament,
   getTeamName, getPlayerNameById, roundLabelVi, planCourts, noBracketHTML, matchRefereeHTML, refreshTournamentPage, reloadAfterRemoteChange, TourUI */
/* exported CourtsUI */

var QUEUE_SHOWN = 12;

var CourtsUI = {
  all: false,
  busy: false,

  plan: function(tId) {
    var ids = eventsOfTournament(tId).map(function(e) { return e.id; }), playersOf = {};
    var tournament = tournaments.find(function(t) { return t.id === tId; });
    registrations.forEach(function(r) { playersOf[r.id] = [r.player_1_id, r.player_2_id].filter(Boolean); });
    return planCourts(matches.filter(function(m) { return ids.indexOf(m.event_id) >= 0; }), parseInt(tournament.court_count, 10) || 8, playersOf);
  },

  html: function(tId) {
    var plan = this.plan(tId), queue = plan.queue, free = plan.courts.filter(function(c) { return !c.match; });
    var live = plan.courts.length - free.length;
    if (!matches.some(function(m) { return TourUI.event(m.event_id) && TourUI.event(m.event_id).tournament_id === tId; })) return noBracketHTML('Chưa có trận nào để đưa vào sân.');
    return '<section class="card tour-block"><div class="tour-block-head"><div><h2>Đang diễn ra</h2><p class="tour-meta">' + live + ' sân đang đấu, ' + free.length + ' sân trống. Lưu điểm xong, sân tự trống.</p></div></div><div class="courts">' +
      plan.courts.map(courtHTML).join('') + '</div></section>' +
      '<section class="card tour-block"><h2>Chờ vào sân</h2>' + (queue.length ? '<p class="tour-meta">' + queue.length + ' trận, xếp theo giờ thi đấu.' + (free.length ? ' Chạm số sân để đưa trận vào.' : ' Mọi sân đang có trận.') + '</p>' +
        queue.slice(0, this.all ? queue.length : QUEUE_SHOWN).map(function(q) { return waitHTML(q, free); }).join('') +
        (!this.all && queue.length > QUEUE_SHOWN ? '<button type="button" class="btn btn-outline tour-wide" data-action="court-all">Xem cả ' + queue.length + ' trận</button>' : '')
        : '<p class="tour-meta">Không còn trận nào đủ hai đội mà chưa đấu.</p>') + '</section>';
  }
};

function courtMatchInfo(m) {
  var ev = TourUI.event(m.event_id), group = groups.find(function(g) { return g.id === m.group_id; });
  return [(m.scheduled_time || '').substring(11, 16), ev && ev.name, group ? group.name : roundLabelVi(m.round_type), m.match_number ? 'Trận ' + m.match_number : ''].filter(Boolean).join(', ');
}

function courtTeamsHTML(m) {
  return '<div class="court-teams"><p class="tour-meta">' + esc(courtMatchInfo(m)) + '</p><strong>' + esc(getTeamName(m.team_a_id)) + '</strong><span class="tour-meta">gặp</span><strong>' + esc(getTeamName(m.team_b_id)) + '</strong></div>' + matchRefereeHTML(m);
}

function minutesText(since) {
  var minutes = Math.floor((Date.now() - Date.parse(since)) / 60000);
  return minutes > 0 ? 'Đang đấu ' + minutes + ' phút' : 'Vừa vào sân';
}

function courtHTML(court) {
  var m = court.match, next = court.next, n = court.number;
  if (m) {
    return '<article class="court live" aria-label="Sân ' + n + '"><div class="court-head"><h3>Sân ' + n + '</h3><span class="court-min" data-since="' + esc(m.on_court_at) + '">' + minutesText(m.on_court_at) + '</span></div>' + courtTeamsHTML(m) +
      '<div class="tour-actions"><button type="button" class="btn btn-primary" data-action="score" data-id="' + esc(m.id) + '">Nhập điểm</button><button type="button" class="btn btn-outline" data-action="court-leave" data-id="' + esc(m.id) + '" aria-label="Đưa trận ra khỏi sân ' + n + '">Rời sân</button></div></article>';
  }
  return '<article class="court" aria-label="Sân ' + n + '"><div class="court-head"><h3>Sân ' + n + '</h3><span>Trống</span></div>' + (next
    ? courtTeamsHTML(next) + '<div class="tour-actions"><button type="button" class="btn btn-primary" data-action="court-call" data-id="' + esc(next.id) + '" data-court="' + n + '">Đưa vào sân ' + n + '</button></div>'
    : '<p class="tour-meta">Chưa có trận nào phù hợp.</p>') + '</article>';
}

function waitHTML(item, free) {
  var m = item.match;
  return '<div class="court-wait" data-id="' + esc(m.id) + '"><div>' + courtTeamsHTML(m) + (item.busy.length ? '<p class="tour-meta">' + item.busy.map(function(b) { return esc((getPlayerNameById(b.player) || 'VĐV') + ' đang đánh ở sân ' + b.court); }).join(', ') + '.</p>' : '') + '</div>' +
    (item.busy.length || !free.length ? '' : '<div class="tour-actions" role="group" aria-label="Đưa vào sân nào"><span class="tour-meta">Vào sân</span>' + free.map(function(c) {
      return '<button type="button" class="tour-chip" data-action="court-call" data-id="' + esc(m.id) + '" data-court="' + c.number + '" aria-label="Vào sân ' + c.number + '">' + c.number + '</button>';
    }).join('') + '</div>') + '</div>';
}

async function changeCourt(matchId, change, done) {
  if (CourtsUI.busy) return;
  CourtsUI.busy = true;
  var ref = _fsdb.collection('matches').doc(matchId), stale = false;
  var known = matches.find(function(m) { return m.id === matchId; }) || {};
  try {
    await _fsdb.runTransaction(async function(transaction) {
      var snap = await transaction.get(ref), now = snap.exists ? snap.data() : null;
      stale = !now || now.status === 'completed' || (now.on_court_at || null) !== (known.on_court_at || null);
      if (!stale) transaction.update(ref, change);
    });
    if (!stale) {
      Object.assign(known, change);
      toast(done);
    }
  } catch (e) { showToastError('Chưa lưu được, hãy kiểm tra mạng rồi làm lại.'); }
  finally { CourtsUI.busy = false; }
  if (stale) await reloadAfterRemoteChange();
  refreshTournamentPage();
}

Object.assign(TourUI.actions, {
  'court-call': function(d) {
    var court = Number(d.court), plan = CourtsUI.plan(TourUI.state.tournamentId);
    var item = plan.queue.find(function(q) { return q.match.id === d.id; }), place = plan.courts[court - 1];
    if (!item || item.busy.length || !place || place.match) { refreshTournamentPage(); return; }
    return changeCourt(d.id, { court_number: court, on_court_at: new Date().toISOString() }, 'Đã đưa trận vào sân ' + court);
  },
  'court-leave': function(d) { return changeCourt(d.id, { on_court_at: null }, 'Trận đã trở lại danh sách chờ'); },
  'court-all': function() { CourtsUI.all = true; refreshTournamentPage(); }
});

setInterval(function() {
  document.querySelectorAll('.court-min').forEach(function(el) { el.textContent = minutesText(el.dataset.since); });
}, 30000);
