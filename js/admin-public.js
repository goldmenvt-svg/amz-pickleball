// Publishes a tournament's groups, schedule and results for players and spectators (so-do.html).
// They read a copy without phone numbers, emails or Elo. The bracket is copied only when the organiser turns it on;
// the winners of a finished event are always copied (honors_only), unless the organiser stopped the page (off).

/* global window, location, navigator, setInterval, confirm, console, _fsdb, firebase, esc, toast, showToastError, tournaments, matches,
   eventsOfTournament, tournamentDates, getTeamName, getEventSettings, roundLabelVi, matchState, calcGroupStandings, advancingRanks, knockoutTree, byeTeamId, withdrawnTeams,
   INCIDENT_LABELS, honorsOf, HonorUI, savedGroups, groupTeamIds, refGamesText, qrSVG, showRefereeModal, TourUI */
/* exported PublicUI */

var PublicUI = {
  docs: {},      // tournament id -> what the server holds, as this browser last saw it
  ready: false,
  syncing: false,

  start: async function() {
    try {
      var snap = await _fsdb.collection('public_draws').get(), found = {};
      snap.docs.forEach(function(d) { found[d.id] = d.data(); });
      this.docs = found;
      this.ready = true;
    } catch (e) { this.ready = false; }
  },

  // Writes only the events and matches that changed here, so an old tab cannot undo another one's results.
  sync: async function() {
    if (this.syncing || !this.ready) return;
    this.syncing = true;
    try {
      for (var id of Object.keys(this.docs)) {
        var ref = _fsdb.collection('public_draws').doc(id), tournament = tournaments.find(function(t) { return t.id === id; });
        if (!tournament) { await ref.delete(); delete this.docs[id]; continue; }
        if (this.docs[id].off) continue;
        var old = this.docs[id], now = old.honors_only ? honorsContent(tournament) : publicContent(tournament), change = {};
        ['name', 'date', 'venue'].forEach(function(k) { if (now[k] !== old[k]) change[k] = now[k]; });
        ['events', 'matches', 'honors'].forEach(function(part) {
          var before = old[part] || {};
          Object.keys(now[part]).forEach(function(k) { if (deepText(now[part][k]) !== deepText(before[k])) change[part + '.' + k] = now[part][k]; });
          Object.keys(before).forEach(function(k) { if (!now[part][k]) change[part + '.' + k] = firebase.firestore.FieldValue.delete(); });
        });
        if (!Object.keys(change).length) continue;
        // Another machine may have opened, narrowed or stopped the page since this one looked.
        var held = await ref.get();
        if (!held.exists) { delete this.docs[id]; continue; }
        if (!!held.data().off !== !!old.off || !!held.data().honors_only !== !!old.honors_only) { this.docs[id] = held.data(); continue; }
        change.updated_at = new Date().toISOString();
        await ref.update(change);
        if (this.docs[id]) this.docs[id] = now;
      }
      await this.addHonors();
    } catch (e) { console.warn('public bracket not updated, will retry:', e && e.code); }
    finally { this.syncing = false; }
  },

  addHonors: async function() {
    for (var t of tournaments) {
      if (this.docs[t.id] || !HonorUI.wants(t)) continue;
      var content = honorsContent(t);
      if (!Object.keys(content.honors).length) continue;
      var ref = _fsdb.collection('public_draws').doc(t.id), held = await ref.get();
      if (!held.exists) await ref.set(Object.assign({ updated_at: new Date().toISOString() }, content));
      this.docs[t.id] = held.exists ? held.data() : content;
    }
  }
};

function isPublicDraw(tId) { var doc = PublicUI.docs[tId]; return !!doc && !doc.off && !doc.honors_only; }
function honorsContent(t) { return { name: t.name, date: tournamentDates(t), venue: t.venue || '', honors_only: true, events: {}, matches: {}, honors: honorsOf(t.id) }; }

// The server gives fields back in its own order, at every level.
function deepText(value) {
  return JSON.stringify(value, function(_, v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    return Object.keys(v).sort().reduce(function(all, k) { all[k] = v[k]; return all; }, {});
  });
}

function publicContent(t) {
  var out = { name: t.name, date: tournamentDates(t), venue: t.venue || '', events: {}, matches: {}, honors: honorsOf(t.id) };
  eventsOfTournament(t.id).forEach(function(ev, order) {
    var list = matches.filter(function(m) { return m.event_id === ev.id; }), settings = getEventSettings(ev), gone = withdrawnTeams(ev.id);
    if (!list.length) return;
    var evGroups = savedGroups(ev.id), knockout = list.filter(function(m) { return m.round_type !== 'group'; });
    var entry = { order: order, name: ev.name, groups: [], rounds: [], third: '' };
    evGroups.forEach(function(g, gi) {
      var own = list.filter(function(m) { return m.group_id === g.id; }), goes = settings.format === 'round_robin' ? [] : advancingRanks(settings, gi, evGroups.length);
      var over = own.length > 0 && own.every(function(m) { return matchState(m) === 'done'; }); // readers take "goes through" as final
      entry.groups.push({ id: g.id, name: g.name, teams: calcGroupStandings(groupTeamIds(g, list).map(function(id) { return { id: id }; }), own, gone).map(function(s, i) {
        return { name: getTeamName(s.regId), won: s.wins, lost: s.losses, diff: s.ptsFor - s.ptsAgainst, note: s.out ? INCIDENT_LABELS[gone[s.regId]] || '' : '', goes: over && !s.out && goes.indexOf(i + 1) >= 0 };
      }) });
      own.forEach(function(m) { out.matches[m.id] = publicMatch(m, ev, g.name); });
    });
    if (knockout.length) {
      var tree = knockoutTree(knockout);
      var add = function(cell, title) {
        out.matches[cell.match.id] = Object.assign(publicMatch(cell.match, ev, title), { code: cell.code, from_a: cell.fromA || '', from_b: cell.fromB || '' });
        return cell.match.id;
      };
      entry.rounds = tree.columns.map(function(col, c) {
        var title = roundLabelVi(col.roundType);
        return { name: title, cells: col.cells.map(function(cell, i) {
          if (cell) return { match: add(cell, title), bye: '' };
          var bye = c === 0 ? byeTeamId(tree, i) : null;
          return { match: '', bye: bye ? getTeamName(bye) : '' };
        }) };
      });
      if (tree.thirdPlace) entry.third = add(tree.thirdPlace, roundLabelVi('third_place'));
    }
    out.events[ev.id] = entry;
  });
  return out;
}

function publicMatch(m, ev, place) {
  var done = matchState(m) === 'done';
  return {
    event: ev.id, place: place, group: m.group_id || '', number: m.match_number || 0, court: Number(m.court_number) || 0, time: m.scheduled_time || '',
    a: m.team_a_id ? getTeamName(m.team_a_id) : '', b: m.team_b_id ? getTeamName(m.team_b_id) : '',
    score_a: done && m.score_a !== null ? m.score_a : '', score_b: done && m.score_b !== null ? m.score_b : '',
    games: done && Array.isArray(m.games) && m.games.length > 1 ? refGamesText(m.games) : '',
    won: !done || !m.winner_id ? '' : m.winner_id === m.team_a_id ? 'a' : 'b',
    state: done ? 'done' : m.on_court_at && m.court_number ? 'live' : 'open',
    note: m.incident ? INCIDENT_LABELS[m.incident.type] || '' : ''
  };
}

function publicLink(tId) { return location.origin + '/so-do.html#' + tId; }

function showPublic() {
  var tId = TourUI.state.tournamentId, link = publicLink(tId);
  showRefereeModal('Sơ đồ cho VĐV và khán giả', isPublicDraw(tId)
    ? qrSVG(link) + '<p><strong>Đang công khai.</strong> Ai quét mã hoặc mở đường dẫn đều xem được bảng, lịch, kết quả và tìm trận của mình. Trang tự cập nhật khi trang quản trị đang mở.</p><p class="ref-link">' + esc(link) + '</p>' +
      '<div class="tour-actions"><button type="button" class="btn btn-primary" data-action="public-copy">Sao chép đường dẫn</button><a class="btn btn-outline" href="' + esc(link) + '" target="_blank" rel="noopener">Xem thử</a><button type="button" class="btn btn-outline tour-danger" data-action="public-off">Ngừng công khai</button></div>'
    : '<p>VĐV quét mã là xem được bảng đấu, lịch, kết quả của cả giải và tìm trận của mình.</p><p class="hint-box">Mọi người có đường dẫn sẽ thấy tên VĐV. Không có số điện thoại, email hay điểm Elo.</p>' +
      '<button type="button" class="btn btn-primary" data-action="public-on">Công khai sơ đồ</button>' +
      (PublicUI.docs[tId] && !PublicUI.docs[tId].off ? '<p>Tên các đội đoạt giải đã tự lên trang để VĐV lấy ảnh vinh danh.</p><button type="button" class="btn btn-outline tour-danger" data-action="public-off">Ngừng công khai vinh danh</button>' : ''));
}

Object.assign(TourUI.actions, {
  'public-open': async function() {
    if (!PublicUI.ready) await PublicUI.start();
    showPublic();
  },
  'public-on': async function() {
    var tId = TourUI.state.tournamentId, data = publicContent(tournaments.find(function(t) { return t.id === tId; }));
    try { await _fsdb.collection('public_draws').doc(tId).set(Object.assign({ updated_at: new Date().toISOString() }, data)); }
    catch (e) { showToastError(e.code === 'permission-denied' ? 'Chưa công khai được: cần Publish quy tắc Firebase mới.' : 'Chưa công khai được, hãy kiểm tra mạng rồi làm lại.'); return; }
    PublicUI.docs[tId] = data;
    PublicUI.ready = true;
    toast('Đã công khai sơ đồ');
    if (TourUI.state.tournamentId === tId) showPublic();
  },
  'public-off': async function() {
    var tId = TourUI.state.tournamentId;
    if (!confirm('Ngừng công khai' + (isPublicDraw(tId) ? ' sơ đồ' : ' vinh danh') + '?\n\nVĐV sẽ không xem được nữa. Dữ liệu giải vẫn còn nguyên.')) return;
    // With winners already known the page would come back by itself, so a mark without any names stays behind.
    var ref = _fsdb.collection('public_draws').doc(tId), stop = Object.keys(honorsOf(tId)).length ? { off: true } : null;
    try { await (stop ? ref.set(stop) : ref.delete()); } catch (e) { showToastError('Chưa ngừng được, hãy kiểm tra mạng rồi làm lại.'); return; }
    if (stop) PublicUI.docs[tId] = stop; else delete PublicUI.docs[tId];
    showPublic();
  },
  'public-copy': function() {
    navigator.clipboard.writeText(publicLink(TourUI.state.tournamentId)).then(function() { toast('Đã sao chép đường dẫn'); }, function() { showToastError('Không sao chép được. Hãy bôi đen đường dẫn để chép.'); });
  }
});

setInterval(function() { PublicUI.sync(); }, 5000);
window.PublicUI = PublicUI;
