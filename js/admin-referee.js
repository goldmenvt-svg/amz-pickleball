// Referee scoring by QR code: the code itself, the list of matches the phones may read, and the score sheets they send back.
// A sheet is saved through the same transaction as a typed score, so courts, Elo and the next round behave the same.

/* global window, document, location, navigator, setTimeout, setInterval, crypto, confirm, _fsdb, firebase, tournaments, events, registrations, groups, matches, players,
   esc, toast, showToastError, openModal, closeModal, getTeamName, getPlayerNameById, isDoublesEvent, splitPairName, roundLabelVi, formatDateDMY, matchState, matchGames,
   TourUI, renderScores, renderEloTable, refreshTournamentPage, applyScoreResult, commitScoreAndEloTransaction, SCORE_TRANSACTION_MESSAGES, qrMatrix, refSheetResult, refGamesText, refSafeSignature */

var RefereeUI = {
  boards: [],       // {id: code, tournament_id, name, date, matches}, as last written by this browser or read from the server
  sheets: [],       // waiting ('new') and to be checked ('review')
  mine: {},         // ids of sheets this browser has already dealt with
  error: '',
  offline: false,
  busy: false,
  syncing: null,
  stop: null,

  // Called every time the admin data has been loaded.
  start: async function() {
    try {
      var snap = await _fsdb.collection('referee_boards').get();
      this.boards = snap.docs.map(function(d) { return Object.assign({ id: d.id }, d.data()); });
      this.error = '';
    } catch (e) {
      this.error = 'Chưa dùng được bảng điểm trọng tài: cần cập nhật quy tắc Firebase, hoặc đang mất mạng.';
      this.draw();
      return;
    }
    if (!this.stop) this.listen();
    this.draw();
    await this.sync();
  },

  listen: function() {
    var self = this;
    this.stop = _fsdb.collection('score_sheets').where('status', 'in', ['new', 'review']).limit(200).onSnapshot(function(snap) {
      var before = self.sheets;
      self.sheets = snap.docs.map(function(d) { return Object.assign({ id: d.id }, d.data()); });
      // Sheets that left the list without us were handled in another browser: pick up what it saved.
      before.filter(function(s) { return !self.mine[s.id] && !self.sheets.some(function(x) { return x.id === s.id; }); }).forEach(function(s) { refreshMatchFromServer(s.match_id); });
      self.draw();
      self.receive();
    }, function() {
      self.stop = null;
      self.error = 'Không nhận được phiếu của trọng tài. Hãy tải lại trang; nếu vẫn vậy thì cần cập nhật quy tắc Firebase.';
      self.draw();
    });
  },

  // One sheet at a time, oldest first.
  receive: async function() {
    if (this.busy) return;
    this.busy = true;
    try {
      for (;;) {
        var self = this;
        var next = this.sheets.filter(function(s) { return s.status === 'new' && !self.mine[s.id]; }).sort(function(a, b) { return String(a.created_at).localeCompare(String(b.created_at)); })[0];
        if (!next) break;
        this.mine[next.id] = true;
        if (!await receiveSheet(next)) {
          // No answer from the server: the sheet stays 'new' and is tried again later.
          delete this.mine[next.id];
          this.offline = true;
          setTimeout(function() { self.receive(); }, 15000);
          break;
        }
        this.offline = false;
      }
    } finally { this.busy = false; this.draw(); }
  },

  // Writes only what changed since this browser's last look, so an old tab cannot undo the work of another one.
  sync: async function() {
    if (this.syncing) return this.syncing;
    this.syncing = syncBoards();
    try { await this.syncing; } finally { this.syncing = null; }
  },

  board: function(tId) { return this.boards.find(function(b) { return b.tournament_id === tId; }); },

  draw: function() {
    var box = document.getElementById('tour-referee');
    if (!box || !TourUI.isOpen()) return;
    var html = this.html(TourUI.state.tournamentId);
    if (box.dataset.shown === html) return;
    var focus = box.contains(document.activeElement);
    box.innerHTML = html;
    box.dataset.shown = html;
    if (focus) document.getElementById('tour-name').focus({ preventScroll: true });
  },

  html: function(tId) {
    if (this.error) return '<p class="hint-box tour-warn">' + esc(this.error) + '</p>';
    var board = this.board(tId), self = this;
    var review = this.sheets.filter(function(s) { return s.status === 'review' && sheetTournament(s) === tId; });
    return '<div class="ref-bar"><span><strong' + (board && !self.offline ? ' class="ref-live"' : '') + '>Trọng tài chấm bằng điện thoại</strong><span class="tour-meta"> ' +
      (board ? (self.offline ? 'Đang mất mạng, sẽ tự thử lại.' : 'Đang nhận điểm. Hãy để mở trang quản trị này trong lúc thi đấu.') : 'Chưa bật') + '</span></span>' +
      (board ? '<button type="button" class="btn btn-outline" data-action="ref-open">Mã QR</button>' : '<button type="button" class="btn btn-outline" data-action="ref-create">Tạo mã QR</button>') + '</div>' +
      (review.length ? '<section class="hint-box tour-warn ref-review" aria-label="Phiếu cần xem lại"><strong>Phiếu cần xem lại (' + review.length + ')</strong>' + review.map(reviewHTML).join('') + '</section>' : '');
  }
};

function sheetTournament(sheet) {
  var m = matches.find(function(x) { return x.id === sheet.match_id; });
  var ev = m && events.find(function(e) { return e.id === m.event_id; });
  var board = RefereeUI.boards.find(function(b) { return b.id === sheet.code; });
  return ev ? ev.tournament_id : board ? board.tournament_id : null;
}

function reviewHTML(sheet) {
  var result = refSheetResult(sheet), m = matches.find(function(x) { return x.id === sheet.match_id; });
  var open = result.ok && m && matchState(m) === 'ready' && m.team_a_id === sheet.team_a_id && m.team_b_id === sheet.team_b_id;
  var games = Array.isArray(sheet.games) ? sheet.games.filter(Boolean) : [];
  return '<div class="ref-sheet"><div><strong>' + esc(getTeamName(sheet.team_a_id)) + ' gặp ' + esc(getTeamName(sheet.team_b_id)) + '</strong><p>Phiếu: ' + esc(refGamesText(games)) + ' · Trọng tài: ' + esc(sheet.referee) + '</p><p>' +
    esc(sheet.review_reason || '') + (m && m.status === 'completed' ? ' Kết quả đang dùng: ' + esc(m.score_a + '–' + m.score_b) + '.' : '') + '</p></div><div class="tour-actions">' +
    (open ? '<button type="button" class="btn btn-primary" data-action="ref-use" data-id="' + esc(sheet.id) + '">Dùng phiếu này</button>' : '') +
    '<button type="button" class="btn btn-outline" data-action="ref-dismiss" data-id="' + esc(sheet.id) + '">Bỏ qua</button></div></div>';
}

// ---- Matches the phones may read ----
function teamPlayerNames(regId, eventId) {
  var reg = registrations.find(function(r) { return r.id === regId; });
  if (!reg) return ['?'];
  var first = getPlayerNameById(reg.player_1_id) || '?';
  if (reg.player_2_id) return [first, getPlayerNameById(reg.player_2_id) || '?'];
  return (isDoublesEvent(eventId) && splitPairName(first)) || [first];
}

function boardContent(tournament) {
  var list = {};
  events.filter(function(e) { return e.tournament_id === tournament.id; }).forEach(function(e) {
    matches.filter(function(m) { return m.event_id === e.id && m.team_a_id && m.team_b_id; }).forEach(function(m) {
      var group = groups.find(function(g) { return g.id === m.group_id; });
      list[m.id] = {
        event: e.name, place: group ? group.name : roundLabelVi(m.round_type), court: m.court_number || null, time: m.scheduled_time || null, number: m.match_number || null,
        team_a_id: m.team_a_id, team_b_id: m.team_b_id, names_a: teamPlayerNames(m.team_a_id, e.id), names_b: teamPlayerNames(m.team_b_id, e.id), done: matchState(m) === 'done'
      };
    });
  });
  return { tournament_id: tournament.id, name: tournament.name, date: tournament.start_date ? formatDateDMY(tournament.start_date) : '', matches: list };
}

// The server gives the fields back in its own order.
function sortedText(entry) { return JSON.stringify(entry, entry && Object.keys(entry).sort()); }

async function syncBoards() {
  for (var i = 0; i < RefereeUI.boards.length; i++) {
    var board = RefereeUI.boards[i], ref = _fsdb.collection('referee_boards').doc(board.id);
    var tournament = tournaments.find(function(t) { return t.id === board.tournament_id; });
    try {
      if (!tournament) {
        await ref.delete();
        RefereeUI.boards.splice(i--, 1);
        continue;
      }
      var now = boardContent(tournament), old = board.matches || {}, change = {};
      ['name', 'date'].forEach(function(k) { if (now[k] !== board[k]) change[k] = now[k]; });
      Object.keys(now.matches).forEach(function(id) { if (sortedText(now.matches[id]) !== sortedText(old[id])) change['matches.' + id] = now.matches[id]; });
      Object.keys(old).forEach(function(id) { if (!now.matches[id]) change['matches.' + id] = firebase.firestore.FieldValue.delete(); });
      if (!Object.keys(change).length) continue;
      await ref.update(change);
      Object.assign(board, now);
    } catch (e) { console.warn('referee board not updated, will retry:', e && e.code); }
  }
}

// ---- Sheets ----
// Resolves to false when the server gave no answer.
async function receiveSheet(sheet) {
  var result = refSheetResult(sheet);
  if (!result.ok) return reviewSheet(sheet, 'Điểm trên phiếu không đúng luật chấm.');
  if (!RefereeUI.boards.some(function(b) { return b.id === sheet.code; })) {
    // The code may have been made in another browser after this page was loaded.
    try {
      var snap = await _fsdb.collection('referee_boards').doc(sheet.code).get();
      if (!snap.exists) return reviewSheet(sheet, 'Phiếu dùng mã QR đã đổi hoặc đã tắt.');
    } catch (e) { return false; }
  }
  return saveSheet(sheet, result);
}

async function saveSheet(sheet, result) {
  try {
    var saved = await commitScoreAndEloTransaction(sheet.match_id, result.a, result.b, 'sheet-' + sheet.id, { sheetId: sheet.id, teamAId: sheet.team_a_id, teamBId: sheet.team_b_id, games: result.games });
    if (matches.some(function(m) { return m.id === sheet.match_id; })) applyScoreResult(saved);
    else await refreshMatchFromServer(sheet.match_id);
    toast('Đã nhận điểm: ' + getTeamName(sheet.team_a_id) + ' gặp ' + getTeamName(sheet.team_b_id) + ', ' + result.a + '–' + result.b);
    return true;
  } catch (e) {
    var reason = e && e.scoreTransactionReason;
    if (!reason || reason === 'transaction_failed') return false;
    if (reason === 'sheet_used' || reason === 'duplicate_operation') { await refreshMatchFromServer(sheet.match_id); return true; }
    if (reason === 'already_completed') await refreshMatchFromServer(sheet.match_id);
    return reviewSheet(sheet, reason === 'already_completed' ? 'Trận này đã có kết quả.' : reason === 'teams_changed' ? 'Hai đội của trận đã đổi sau khi chấm.' : SCORE_TRANSACTION_MESSAGES[reason] || 'Không ghi được phiếu này.');
  }
}

// Never touches a sheet that has been used in the meantime.
async function changeSheet(id, from, data) {
  var ref = _fsdb.collection('score_sheets').doc(id);
  try {
    await _fsdb.runTransaction(async function(transaction) {
      var snap = await transaction.get(ref);
      if (snap.exists && from.indexOf(snap.data().status) >= 0) transaction.update(ref, data);
    });
    return true;
  } catch (e) { return false; }
}
function reviewSheet(sheet, reason) { return changeSheet(sheet.id, ['new'], { status: 'review', review_reason: reason }); }

// Takes over what another browser saved for one match, without reloading everything.
async function refreshMatchFromServer(matchId) {
  try {
    var snap = await _fsdb.collection('matches').doc(matchId).get();
    if (!snap.exists) return;
    var data = snap.data(), nextIds = [data.next_match_id, data.loser_next_match_id].filter(Boolean);
    var playerIds = (data.elo_player_ids_a || []).concat(data.elo_player_ids_b || []);
    var others = await Promise.all(nextIds.map(function(id) { return _fsdb.collection('matches').doc(id).get(); }));
    var people = await Promise.all(playerIds.map(function(id) { return _fsdb.collection('players').doc(id).get(); }));
    [snap].concat(others).filter(function(s) { return s.exists; }).forEach(function(s) {
      var local = matches.find(function(m) { return m.id === s.id; });
      if (local) Object.assign(local, s.data()); else matches.push(Object.assign({ id: s.id }, s.data()));
    });
    people.filter(function(s) { return s.exists; }).forEach(function(s) {
      var local = players.find(function(p) { return p.id === s.id; });
      if (local) Object.assign(local, s.data());
    });
    renderScores();
    renderEloTable();
    refreshTournamentPage();
  } catch (e) { console.warn('match not refreshed:', e && e.code); }
}

// ---- Dialog: the QR code, or one sheet ----
function qrSVG(text) {
  var m = qrMatrix(text), size = m.length + 8, path = '';
  m.forEach(function(row, y) { row.forEach(function(dark, x) { if (dark) path += 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z'; }); });
  return '<svg class="ref-qr" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="Mã QR mở bảng điểm trọng tài" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h' + size + 'v' + size + 'H0z"/><path fill="#000" d="' + path + '"/></svg>';
}

function showRefereeModal(title, html) {
  document.getElementById('referee-title').textContent = title;
  document.getElementById('referee-body').innerHTML = html;
  if (!document.getElementById('modal-referee').classList.contains('open')) openModal('modal-referee');
}

function refereeLink(code) { return location.origin + '/trong-tai.html#' + code; }

function showCode(board) {
  showRefereeModal('Mã QR trọng tài', qrSVG(refereeLink(board.id)) +
    '<p>Trọng tài mở máy ảnh điện thoại, quét mã này, rồi chọn trận để chấm. Bấm lưu xong, điểm tự vào bảng đấu khi trang quản trị đang mở.</p>' +
    '<p class="ref-link">' + esc(refereeLink(board.id)) + '</p><div class="tour-actions"><button type="button" class="btn btn-primary" data-action="ref-copy">Sao chép đường dẫn</button>' +
    '<button type="button" class="btn btn-outline" data-action="ref-rotate">Đổi mã</button><button type="button" class="btn btn-outline tour-danger" data-action="ref-off">Tắt</button></div>' +
    '<p class="tour-meta">Ai có mã này đều gửi được điểm. Chỉ đưa cho trọng tài; nếu lộ ra ngoài thì bấm "Đổi mã".</p>');
}

async function createCode(tId, oldCode) {
  var letters = 'abcdefghijklmnopqrstuvwxyz234567';
  var code = Array.from(crypto.getRandomValues(new Uint8Array(26)), function(b) { return letters[b % 32]; }).join('');
  var data = boardContent(tournaments.find(function(t) { return t.id === tId; }));
  try {
    var batch = _fsdb.batch();
    batch.set(_fsdb.collection('referee_boards').doc(code), data);
    if (oldCode) batch.delete(_fsdb.collection('referee_boards').doc(oldCode));
    await batch.commit();
  } catch (e) { showToastError('Chưa tạo được mã: ' + e.message); return; }
  RefereeUI.boards = RefereeUI.boards.filter(function(b) { return b.id !== oldCode; }).concat(Object.assign({ id: code }, data));
  RefereeUI.draw();
  showCode(RefereeUI.board(tId));
}

function sheetHTML(sheet, match) {
  var sides = [['a', match.team_a_id], ['b', match.team_b_id]], signature = refSafeSignature(sheet.signature);
  return (sheet.games || []).map(function(g, i) {
    return '<h4>Game ' + (i + 1) + ': ' + esc(g.a + '–' + g.b) + '</h4><ul class="ref-game">' + sides.map(function(s) {
      var names = teamPlayerNames(s[1], match.event_id), first = g['first_' + s[0]];
      var order = names.length > 1 && (first === 0 || first === 1) ? 'Ô 1: ' + names[first] + ', ô 2: ' + names[1 - first] : names.join(' - ');
      return '<li><strong>' + esc(order) + '</strong><br>Time-out: ' + esc(g['to_' + s[0]] || 0) + ' · TW/TF: ' + esc(g['tw_' + s[0]] || 0) + '</li>';
    }).join('') + '</ul>';
  }).join('') + '<p>Chạm ' + esc(sheet.target) + (sheet.win_by_two ? ', thắng cách 2 điểm' : '') + ' · Trọng tài: ' + esc(sheet.referee) + '</p>' +
    (signature ? '<p>Người thắng ký:</p><img class="ref-signature" src="' + signature + '" alt="Chữ ký của đội thắng">' : '<p class="tour-meta">Không có chữ ký.</p>');
}

Object.assign(TourUI.actions, {
  'ref-create': function() { return createCode(TourUI.state.tournamentId); },
  'ref-open': function() { showCode(RefereeUI.board(TourUI.state.tournamentId)); },
  'ref-copy': function() {
    navigator.clipboard.writeText(refereeLink(RefereeUI.board(TourUI.state.tournamentId).id)).then(function() { toast('Đã sao chép đường dẫn'); }, function() { showToastError('Không sao chép được. Hãy bôi đen đường dẫn để chép.'); });
  },
  'ref-rotate': function() {
    if (confirm('Đổi mã QR?\n\nMã cũ hết dùng ngay. Trọng tài phải quét mã mới; trận đang chấm dở bằng mã cũ sẽ không gửi được.')) return createCode(TourUI.state.tournamentId, RefereeUI.board(TourUI.state.tournamentId).id);
  },
  'ref-off': async function() {
    var board = RefereeUI.board(TourUI.state.tournamentId);
    if (!confirm('Tắt mã QR trọng tài?\n\nTrọng tài sẽ không gửi điểm được nữa. Điểm đã lưu vẫn còn.')) return;
    try { await _fsdb.collection('referee_boards').doc(board.id).delete(); } catch (e) { showToastError('Chưa tắt được: ' + e.message); return; }
    RefereeUI.boards = RefereeUI.boards.filter(function(b) { return b !== board; });
    closeModal('modal-referee');
    RefereeUI.draw();
  },
  'ref-use': async function(d) {
    var sheet = RefereeUI.sheets.find(function(s) { return s.id === d.id; });
    RefereeUI.mine[d.id] = true;
    if (!await saveSheet(sheet, refSheetResult(sheet))) { delete RefereeUI.mine[d.id]; showToastError('Chưa ghi được, hãy kiểm tra mạng rồi bấm lại.'); }
    RefereeUI.draw();
  },
  'ref-dismiss': async function(d) {
    RefereeUI.mine[d.id] = true;
    if (!await changeSheet(d.id, ['new', 'review'], { status: 'dismissed' })) showToastError('Chưa bỏ qua được, hãy kiểm tra mạng rồi bấm lại.');
  },
  'ref-sheet': async function(d) {
    var match = matches.find(function(m) { return m.id === d.id; });
    showRefereeModal('Phiếu điểm', '<p>Đang tải…</p>');
    var html;
    try {
      var snap = await _fsdb.collection('score_sheets').doc(match.score_sheet_id).get();
      html = snap.exists ? sheetHTML(snap.data(), match) : '<p>Không tìm thấy phiếu.</p>';
    } catch (e) { html = '<p>Không tải được phiếu. Hãy kiểm tra mạng rồi mở lại.</p>'; }
    document.getElementById('referee-body').innerHTML = html;
  }
});

setInterval(function() { if (RefereeUI.boards.length && !RefereeUI.error) RefereeUI.sync(); }, 4000);
window.addEventListener('online', function() { RefereeUI.receive(); });
