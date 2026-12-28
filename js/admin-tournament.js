// Tournament page of admin.html: tournament cards, the 3-step "create" dialog and the "Đội" tab.
// The "Sơ đồ" tab lives in admin-bracket.js, "Lịch & điểm" and "Xếp hạng" in admin-matches.js. Data and saving helpers are globals of admin.html.

/* global CourtsUI, matchRefereeHTML, withdrawnTeams, INCIDENT_LABELS, window, document, sessionStorage, setTimeout, confirm, firebase, _fsdb, _contactsAvailable, players, tournaments, events, registrations, groups, matches, webRegistrations,
   currentTournamentId:writable, currentEventId:writable, _bracketEventId:writable, esc, toast, showToastError, showLoading, showPage, goPage, openModal, closeModal, getOpenModal, loadAll,
   getTeamName, isDoublesEvent, eventTypeName, tournamentStatusName, tournamentStatusClass, statusLabel, formatDateDMY, syncDateDmyDisplay, eventsOfTournament, newDocId,
   openTournamentModal, deleteTournament, openEventModal, deleteEvent, approveWebReg, rejectWebReg, webRegPhotoHtml, webRegGender, confirmPayment, checkinReg, rejectReg2, deleteReg2, openReg2Modal,
   findOccupyingRegistrations, splitPlayerRecord, normalizePhone, validPhone, renderPlayers2, renderEloTable, renderRegistrations2, updateCounts2, populateTournamentSelects, updateAutoPairStatus, onImportModeChange, onImportTournamentChange,
   getEventSettings, formatSummary, matchState, MATCH_STATE_LABELS, matchProgress, foldVietnamese, normalizeSeed, validateTournamentForm, buildTournamentSave, waitingTeamLabel, eventWaitingForKnockout, orphanRecords, splitPairName, pairMemberResolver, getPlayerNameById, BracketUI, MatchesUI, RefereeUI */

var TOUR_TABS = [{ id: 'teams', label: 'Đội' }, { id: 'bracket', label: 'Sơ đồ' }, { id: 'matches', label: 'Lịch & điểm' }, { id: 'courts', label: 'Sân' }, { id: 'standings', label: 'Xếp hạng' }];
var EVENT_TYPES = ['mens_doubles', 'womens_doubles', 'mixed', 'mens_singles', 'womens_singles'];
var FORMAT_OPTIONS = [
  { value: 'groups_knockout', name: 'Chia bảng + loại trực tiếp', icon: 'M2 3h12v8H2zM2 21h12v8H2zM14 7h8v18h-8M22 16h8', hint: 'Đấu trong bảng trước, đội đứng đầu vào vòng loại. Cần từ 4 đội.' },
  { value: 'round_robin', name: 'Vòng tròn', icon: 'M16 4l11 8-4 14H9L5 12zM16 4L9 26M16 4l7 22M27 12H5M27 12L9 26M5 12l18 14', hint: 'Mọi đội gặp nhau một lần. Hợp với 2 đến 12 đội.' },
  { value: 'knockout', name: 'Loại trực tiếp', icon: 'M2 5h10v8H2M2 19h10v8H2M12 9h8v14h-8M20 16h10', hint: 'Thua là dừng. Từ 2 đến 64 đội.' }
];

var TourUI = {
  state: { tournamentId: '', eventId: '', tab: 'teams' },
  restored: false,
  rendering: false,
  pairKey: null,
  seedErrors: {},
  visited: {},   // tournamentId -> the event and tab it was left on
  wizard: null,
  team: null,
  actions: {},

  event: function(id) { return events.find(function(e) { return e.id === id; }); },
  isOpen: function() { return document.getElementById('page-tournament').classList.contains('active'); },
  say: function(text) { document.getElementById('tour-live').textContent = text; },
  // Rejected and merged registrations no longer take a place.
  activeRegs: function(evId) {
    return registrations.filter(function(r) { return r.event_id === evId && r.status !== 'rejected' && r.status !== 'merged'; });
  },
  // Teams that play: the ones in the bracket once it is confirmed, else every registration.
  teamCount: function(evId) {
    var ids = {};
    groups.forEach(function(g) { if (g.event_id === evId) (g.team_ids || []).forEach(function(id) { ids[id] = true; }); });
    matches.forEach(function(m) { if (m.event_id === evId) [m.team_a_id, m.team_b_id].forEach(function(id) { if (id) ids[id] = true; }); });
    return Object.keys(ids).length || TourUI.activeRegs(evId).length;
  },
  hasBracket: function(evId) {
    return groups.concat(matches).some(function(x) { return x.event_id === evId; });
  },
  nextTab: function(evId) {
    if (!TourUI.hasBracket(evId)) return registrations.filter(function(r) { return r.event_id === evId && r.status === 'confirmed'; }).length < 2 ? 'teams' : 'bracket';
    var list = matches.filter(function(m) { return m.event_id === evId; });
    if (!list.length || eventWaitingForKnockout([evId])) return 'bracket';
    return list.some(function(m) { return matchState(m) !== 'done'; }) ? 'matches' : 'standings';
  },
  remember: function(open) {
    sessionStorage.setItem('amz_admin_tour', JSON.stringify(Object.assign({ open: open }, TourUI.state)));
  },
  // Runs once, after the first load: a page reload comes back to the same tournament, event and tab.
  restore: function() {
    if (TourUI.restored) return;
    TourUI.restored = true;
    var saved = null;
    try { saved = JSON.parse(sessionStorage.getItem('amz_admin_tour')); } catch (e) {}
    if (saved && saved.open) openTournamentPage(saved.tournamentId, saved.eventId, saved.tab);
  }
};

// ---- Tournament cards ----
function progressHTML(progress) {
  if (!progress.total) return '<span class="tour-progress-text">Chưa có trận nào</span>';
  var percent = Math.round(progress.done / progress.total * 100), parts = progress.total <= 16 ? ' style="--n:' + progress.total + '"' : '';
  return '<span class="tour-progress"><span class="tour-bar" role="progressbar" aria-label="Tiến độ trận đấu" aria-valuemin="0" aria-valuenow="' + progress.done + '" aria-valuemax="' + progress.total + '"' + parts + '>' +
    '<span style="width:' + percent + '%"></span></span><span class="tour-progress-text">' + progress.done + '/' + progress.total + ' trận đã xong</span></span>';
}

function tournamentDates(t) {
  var start = t.start_date || t.date;
  return (formatDateDMY(start) || 'Chưa có ngày') + (t.end_date && t.end_date !== start ? ' → ' + formatDateDMY(t.end_date) : '');
}

function renderTournamentList() {
  var focus = focusSelectors(document.activeElement, '#page-tournaments', '#page-tournaments');
  renderOrphans();
  var list = tournaments.slice().sort(function(a, b) { return String(b.start_date || '').localeCompare(String(a.start_date || '')); });
  document.getElementById('tournaments-list').innerHTML = list.map(function(t) {
    var ids = eventsOfTournament(t.id).map(function(e) { return e.id; });
    var teams = ids.reduce(function(n, id) { return n + TourUI.activeRegs(id).length; }, 0);
    var progress = matchProgress(matches.filter(function(m) { return ids.indexOf(m.event_id) >= 0; }));
    var waiting = webRegistrations.filter(function(w) { return w.status === 'pending' && ids.indexOf(w.event_id) >= 0; }).length;
    return '<button type="button" class="tour-card" data-action="open-tournament" data-id="' + esc(t.id) + '">' +
      '<span class="tour-card-top"><span class="tour-card-name">' + esc(t.name) + '</span><span class="badge ' + tournamentStatusClass(t.status) + '">' + esc(tournamentStatusName(t.status)) + '</span></span>' +
      '<span class="tour-meta">' + esc(tournamentDates(t)) + ' · ' + esc(t.court_count || '?') + ' sân</span>' +
      '<span class="tour-meta">' + ids.length + ' nội dung · ' + teams + ' đội</span>' + progressHTML(progress) +
      (waiting ? '<span class="badge badge-orange tour-card-todo">' + waiting + ' đơn chờ duyệt</span>' : '') + '</button>';
  }).join('') || '<div class="card empty-state"><p>Chưa có giải đấu nào</p><button type="button" class="btn btn-primary" data-action="new-tournament">+ Tạo giải đầu tiên</button></div>';
  if (focus) restoreFocus(focus.concat('#tours-title'));
  refreshTournamentPage();
}

// Requests and teams whose event was deleted have no tournament page to be handled on.
function renderOrphans() {
  var lost = orphanRecords();
  document.getElementById('tour-orphans').innerHTML = !lost.web.length && !lost.regs.length ? '' :
    '<section class="card tour-block"><h2>Của nội dung đã xóa</h2><p class="tour-meta">Nội dung thi đấu của các mục này không còn. Hãy từ chối, xóa, hoặc bấm Sửa để chuyển đăng ký sang nội dung khác.</p><div class="web-list">' +
    lost.web.map(function(w) { return webCardHTML(w, w.event_name || ''); }).join('') + lost.regs.map(function(r) {
      return '<div class="web-card" data-id="' + esc(r.id) + '"><div class="web-info"><strong>' + esc(getTeamName(r.id)) + '</strong><div class="tour-meta">Đăng ký · ' + esc(statusLabel(r.status)) + '</div></div>' +
        '<div class="tour-actions">' + [['reg-edit', 'Sửa'], ['reg-reject', 'Từ chối'], ['reg-delete', 'Xóa']].map(function(a) {
          return '<button type="button" class="btn btn-outline' + (a[0] === 'reg-delete' ? ' tour-danger' : '') + '" data-action="' + a[0] + '" data-id="' + esc(r.id) + '" aria-label="' + esc(a[1] + ' đăng ký ' + getTeamName(r.id)) + '">' + a[1] + '</button>';
        }).join('') + '</div></div>';
    }).join('') + '</div></section>';
}

// A request from the website. With `lostEvent` (the name of a deleted event) it can only be rejected.
function webCardHTML(w, lostEvent) {
  return '<div class="web-card">' + webRegPhotoHtml(w.player_photo, 'Ảnh ' + (w.player_name || 'VĐV')) + (w.partner_photo ? webRegPhotoHtml(w.partner_photo, 'Ảnh ' + (w.partner_name || 'đồng đội')) : '') + '<div class="web-info"><strong>' + esc(w.player_name) + (w.partner_name ? ' - ' + esc(w.partner_name) : '') + '</strong>' +
    '<div class="tour-meta">' + esc([lostEvent, w.player_phone, w.player_email, w.level ? 'Trình ' + w.level : '', w.created_at ? 'Gửi ' + formatDateDMY(String(w.created_at).substring(0, 10)) : '', w.note].filter(Boolean).join(' · ')) + '</div></div>' +
    '<div class="tour-actions">' + (lostEvent === undefined ? '<button type="button" class="btn btn-primary" data-action="web-approve" data-id="' + esc(w.id) + '">Duyệt</button>' : '') +
    '<button type="button" class="btn btn-outline" data-action="web-reject" data-id="' + esc(w.id) + '">Từ chối</button></div></div>';
}

// ---- Page ----
function openTournamentPage(tId, evId, tab) {
  if (!tournaments.some(function(t) { return t.id === tId; })) { TourUI.remember(false); goPage('tournaments'); return; }
  var list = eventsOfTournament(tId);
  var last = TourUI.visited[tId] || {};
  if (!evId && !tab) tab = last.tab;
  var ev = list.find(function(e) { return e.id === (evId || last.eventId); }) || list.find(function(e) { return e.id === currentEventId; }) || list[0];
  TourUI.seedErrors = {};
  TourUI.state = { tournamentId: tId, eventId: ev ? ev.id : '', tab: TOUR_TABS.some(function(x) { return x.id === tab; }) ? tab : ev ? TourUI.nextTab(ev.id) : 'teams' };
  showPage('tournament');
  refreshTournamentPage();
  document.getElementById('tour-name').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

// Editing and deleting stay one tap away, so nobody deletes a tournament while reaching for something else.
function tourMenuHTML(label, actions) {
  return '<details class="tour-menu"><summary class="btn btn-outline btn-round" aria-label="' + label + '"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path stroke-width="3.6" d="M5 12h.01M12 12h.01M19 12h.01"/></svg></summary><div>' + actions + '</div></details>';
}

function tourHeadHTML(t, ev) {
  var html = '<div class="tour-band"><div class="tour-title"><button type="button" class="btn btn-outline btn-round tour-back" data-action="back" aria-label="Tất cả giải"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 6l-6 6 6 6"/></svg></button><div><h1 id="tour-name" tabindex="-1">' + esc(t.name) + '</h1><p class="tour-meta"><span class="badge ' + tournamentStatusClass(t.status) + '">' + esc(tournamentStatusName(t.status)) + '</span> ' +
    esc(tournamentDates(t)) + ' · ' + esc(t.court_count || '?') + ' sân' + (t.venue ? ' · ' + esc(t.venue) : '') + '</p></div>' +
    tourMenuHTML('Sửa hoặc xóa giải', '<button type="button" class="btn btn-outline" data-action="edit-tournament">Sửa giải</button>' +
    '<button type="button" class="btn btn-outline tour-danger" data-action="delete-tournament">Xóa giải</button>') + '</div>';
  if (!ev) return html + '</div>';
  html += '<div class="tour-events" role="group" aria-label="Nội dung thi đấu">' + eventsOfTournament(t.id).map(function(e) {
    return '<button type="button" class="tour-chip" data-action="event" data-id="' + esc(e.id) + '" aria-pressed="' + (e.id === ev.id) + '">' + esc(e.name) + ' <span>' + TourUI.activeRegs(e.id).length + ' đội</span></button>';
  }).join('') + '<button type="button" class="tour-chip tour-chip-add" data-action="new-event">+ Thêm nội dung</button></div></div>';
  var groupCount = groups.filter(function(g) { return g.event_id === ev.id; }).length;
  html += '<div class="tour-summary"><div><strong>' + esc(formatSummary(getEventSettings(ev), TourUI.teamCount(ev.id), groupCount)) + '</strong>' +
    '<div class="tour-meta">' + esc(eventTypeName(ev.event_type)) + ' · ' + esc(statusLabel(ev.status)) + (ev.max_players ? ' · Tối đa ' + esc(ev.max_players) + ' đội' : '') + '</div>' +
    progressHTML(matchProgress(matches.filter(function(m) { return m.event_id === ev.id; }))) + '</div>' +
    tourMenuHTML('Sửa hoặc xóa nội dung', '<button type="button" class="btn btn-outline" data-action="edit-event">Sửa nội dung</button>' +
    '<button type="button" class="btn btn-outline tour-danger" data-action="delete-event">Xóa nội dung</button>') + '</div>';
  html += '<div id="tour-referee">' + RefereeUI.html(t.id) + '</div>';
  function tabButton(id, label) {
    var on = TourUI.state.tab === id;
    return '<button type="button" role="tab" class="tab-btn' + (on ? ' active' : '') + '" id="tab-' + id + '" data-action="tab" data-tab="' + id + '" aria-controls="tour-panel" aria-selected="' + on + '" tabindex="' + (on ? 0 : -1) + '">' + label + '</button>';
  }
  return html + '<div class="tour-tabs"><div role="tablist" aria-label="Phần của nội dung">' + TOUR_TABS.map(function(x) { return tabButton(x.id, esc(x.label)); }).join('') + '</div></div>';
}

// How to find a control again after `page` is redrawn: its id or data attributes, then the row or match it was in.
function focusSelectors(el, page, body) {
  page = page || '#page-tournament';
  body = body || '#tour-body';
  if (!el || !el.closest(page)) return null;
  function attr(node, k) { return '[data-' + k + '="' + window.CSS.escape(node.dataset[k]) + '"]'; }
  var own = el.id ? '#' + window.CSS.escape(el.id) : ['action', 'id', 'tab', 'part', 'filter'].filter(function(k) { return el.dataset[k]; }).map(function(k) { return attr(el, k); }).join('');
  var row = el.closest(body + ' [data-id]');
  return [own && page + ' ' + own, row && body + ' ' + attr(row, 'id')].filter(Boolean);
}

// Focuses the first one that is still there.
function restoreFocus(selectors) {
  selectors.some(function(selector) {
    var el = document.querySelector(selector);
    if (!el) return false;
    if (el !== document.activeElement) {
      el.focus({ preventScroll: true });
      // Setting the value again puts the cursor after the last character, where it was while typing.
      if (el.matches('.score-input, input[type="search"]')) { var value = el.value; el.value = ''; el.value = value; }
    }
    return el === document.activeElement;
  });
}
// Falls back to the open tab, so the keyboard never starts over at the top.
function restoreTourFocus(selectors) { restoreFocus(selectors.concat('#tab-' + TourUI.state.tab, '#tour-name')); }

// Redraws the page if it is open. Text still being typed and the focused control are kept.
function refreshTournamentPage() {
  if (!TourUI.isOpen()) return;
  MatchesUI.flushTime();
  var state = TourUI.state;
  var t = tournaments.find(function(x) { return x.id === state.tournamentId; });
  if (!t) { TourUI.remember(false); goPage('tournaments'); return; }
  var ev = eventsOfTournament(t.id).find(function(e) { return e.id === state.eventId; }) || eventsOfTournament(t.id)[0];
  state.eventId = ev ? ev.id : '';
  TourUI.visited[t.id] = { eventId: state.eventId, tab: state.tab };
  currentTournamentId = t.id;
  currentEventId = state.eventId;
  _bracketEventId = state.eventId;
  TourUI.remember(true);

  var page = document.getElementById('page-tournament');
  var focus = focusSelectors(document.activeElement);
  var typed = Array.prototype.filter.call(page.querySelectorAll('#tour-body input.keep'), function(i) { return i.value !== i.defaultValue && !i.validity.badInput; })
    .map(function(i) { return { id: i.id, type: i.type, value: i.value }; });
  TourUI.rendering = true;
  document.getElementById('tour-head').innerHTML = tourHeadHTML(t, ev);
  var panel = document.getElementById('tour-panel');
  if (ev) { panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', 'tab-' + state.tab); }
  else { panel.removeAttribute('role'); panel.removeAttribute('aria-labelledby'); }
  document.getElementById('tour-body').innerHTML = !ev
    ? '<div class="card empty-state"><p>Giải chưa có nội dung thi đấu nào.</p><button type="button" class="btn btn-primary" data-action="new-event">+ Thêm nội dung</button></div>'
    : state.tab === 'teams' ? teamsTabHTML(ev) : state.tab === 'bracket' ? BracketUI.html(ev) : state.tab === 'matches' ? MatchesUI.scheduleHTML(ev) : state.tab === 'courts' ? CourtsUI.html(state.tournamentId) : MatchesUI.standingsHTML(ev);
  refreshPairing(ev);
  typed.forEach(function(x) { var el = document.getElementById(x.id); if (el && el.type === x.type) el.value = x.value; });
  if (focus) restoreTourFocus(focus);
  TourUI.rendering = false;
}

// The pairing block is static HTML with its own state: it is only reset when the unpaired players change.
function refreshPairing(ev) {
  var single = ev && isDoublesEvent(ev.id) ? TourUI.activeRegs(ev.id).filter(function(r) { return !r.player_2_id && !splitPairName(getPlayerNameById(r.player_1_id)); }) : [];
  document.getElementById('autopair-block').hidden = !single.length || TourUI.state.tab !== 'teams';
  var key = ev ? ev.id + '|' + single.map(function(r) { return [r.id, r.status, r.payment_status].join(':'); }).join('|') : '';
  if (key === TourUI.pairKey) return;
  TourUI.pairKey = key;
  updateAutoPairStatus(ev ? ev.id : null);
}

function matchHit(match, query) {
  var words = foldVietnamese(query);
  return !!words && [match.team_a_id, match.team_b_id].some(function(id) { return id && foldVietnamese(getTeamName(id)).indexOf(words) >= 0; });
}

// One match, used by the group cards and the knockout tree. Matches ready to play open the score dialog.
// In the tree, `cell` adds the match code and says which match a missing team comes from.
function matchCardHTML(match, isHit, cell) {
  var state = matchState(match);
  var info = [(match.scheduled_time || '').substring(11, 16), match.court_number ? 'Sân ' + match.court_number : ''].filter(Boolean).join(' · ');
  function side(teamId, score, from) {
    var won = state === 'done' && match.winner_id === teamId;
    return '<span class="mcard-team' + (won ? ' win' : '') + (teamId ? '' : ' waiting') + '"><span class="mcard-name">' + esc(teamId ? getTeamName(teamId) : from || waitingTeamLabel(match)) + '</span>' +
      '<span class="mcard-score">' + (state === 'done' ? esc(score) : '') + '</span>' + (won ? '<span class="visually-hidden">(thắng)</span>' : '') + '</span>';
  }
  var ready = state === 'ready';
  return '<' + (ready ? 'button type="button" data-action="score"' : 'div') + ' class="mcard ' + state + (isHit ? ' is-hit' : '') + '" data-id="' + esc(match.id) + '"' + (ready ? '' : ' tabindex="-1"') + '>' +
    (ready ? '<span class="visually-hidden">Nhập điểm trận: </span>' : '') +
    '<span class="mcard-top"><span>' + esc(cell ? [cell.code, info].filter(Boolean).join(' · ') : info || 'Chưa xếp lịch') + '</span><span class="mcard-state">' + (match.incident ? INCIDENT_LABELS[match.incident.type] : MATCH_STATE_LABELS[state]) + '</span></span>' + matchRefereeHTML(match) +
    side(match.team_a_id, match.score_a, cell && cell.fromA) + side(match.team_b_id, match.score_b, cell && cell.fromB) + '</' + (ready ? 'button' : 'div') + '>';
}

// ---- "Đội" tab ----
function teamsTabHTML(ev) {
  var regs = registrations.filter(function(r) { return r.event_id === ev.id && r.status !== 'merged'; });
  var web = webRegistrations.filter(function(w) { return w.status === 'pending' && w.event_id === ev.id; });
  var doubles = isDoublesEvent(ev.id);
  var html = '';
  if (web.length) {
    html += '<section class="card tour-block"><h2>Đơn từ website chờ duyệt (' + web.length + ')</h2><div class="web-list">' + web.map(function(w) { return webCardHTML(w); }).join('') + '</div></section>';
  }
  var joined = joinedPairs(ev.id);
  if (joined.length) {
    html += '<section class="card tour-block"><h2>' + joined.length + ' cặp đang ghi thành một VĐV</h2><p class="tour-meta">Mỗi mục dưới đây có hai tên. Bấm nút để tách thành đội hai người, giữ nguyên thanh toán, check-in và hạt giống.</p><ul class="joined-list">' +
      joined.map(function(r) { return '<li>' + esc(getPlayerNameById(r.player_1_id)) + '</li>'; }).join('') + '</ul>' +
      '<div class="tour-actions"><button type="button" class="btn btn-primary" data-action="split-pairs"' + (TourUI.splitting ? ' disabled' : '') + '>Tách thành đội</button></div></section>';
  }
  if (TourUI.hasBracket(ev.id)) {
    html += '<div class="hint-box">Sơ đồ đã chốt. Đội mới không tự vào bảng: muốn thêm đội vào thi đấu, hãy bấm "Chia lại từ đầu" ở tab Sơ đồ khi chưa có kết quả.</div>';
  }
  var confirmed = regs.filter(function(r) { return r.status === 'confirmed'; }).length;
  html += '<section class="card tour-block"><div class="tour-block-head"><div><h2>Danh sách đội</h2><div class="tour-meta">' + confirmed + ' đội đã xác nhận trên ' + TourUI.activeRegs(ev.id).length + ' đội đăng ký</div></div>' +
    '<div class="tour-actions"><button type="button" class="btn btn-outline" data-action="team-import">Tải từ Excel</button><button type="button" class="btn btn-primary" data-action="team-add">+ Thêm đội</button></div></div><div id="tour-teams">';
  if (!regs.length) return html + '<div class="empty-state"><p>Chưa có đội nào. Bấm "Thêm đội" để bắt đầu.</p></div></div></section>';
  html += '<table class="table-cards"><thead><tr><th>Đội</th><th>Hạt giống</th><th>Thanh toán</th><th>Trạng thái</th><th>Check-in</th><th><span class="visually-hidden">Việc khác</span></th></tr></thead><tbody>';
  regs.forEach(function(r) {
    var id = esc(r.id), name = getTeamName(r.id), active = r.status !== 'rejected', out = withdrawnTeams(ev.id)[r.id];
    var error = TourUI.seedErrors[r.id];
    function button(action, label) { return '<button type="button" class="btn btn-outline btn-sm" data-action="' + action + '" data-id="' + id + '" aria-label="' + esc(label + ' ' + name) + '">' + label + '</button>'; }
    html += '<tr data-id="' + id + '" tabindex="-1"><td data-label="Đội"><div class="team-name"><strong>' + esc(name) + '</strong>' + (doubles && !r.player_2_id && active ? ' <span class="badge badge-orange">Chờ ghép cặp</span>' : '') + '</div></td>' +
      '<td data-label="Hạt giống"><div>' + (active ? '<input class="form-input seed-input keep" type="number" inputmode="numeric" min="1" id="seed-' + id + '" data-seed="' + id + '" value="' + esc(r.seed_number || '') + '" placeholder="–" aria-label="Hạt giống của ' + esc(name) + '"' +
        (error ? ' aria-invalid="true" aria-describedby="seed-err-' + id + '"' : '') + '><div class="field-error" id="seed-err-' + id + '">' + esc(error || '') + '</div>' : '–') + '</div></td>' +
      '<td data-label="Thanh toán">' + (r.payment_status === 'paid' ? '<span class="badge badge-green">Đã thanh toán</span>' : active ? button('reg-pay', 'Đã nhận tiền') : '–') + '</td>' +
      '<td data-label="Trạng thái"><span class="badge ' + (r.status === 'confirmed' ? 'badge-green' : active ? 'badge-orange' : 'badge-red') + '">' + esc(statusLabel(r.status)) + '</span>' + (out ? ' <span class="badge badge-red">' + INCIDENT_LABELS[out] + '</span>' : '') + '</td>' +
      '<td data-label="Check-in">' + (r.checkin_status === 'checked_in' ? '<span class="badge badge-green">Đã đến</span>' : active ? button('reg-checkin', 'Check-in') : '–') + '</td>' +
      '<td data-label="Việc khác"><details class="team-more"><summary class="btn btn-outline btn-sm" aria-label="' + esc('Thêm việc cho ' + name) + '">Thêm</summary><div>' + button('reg-edit', 'Sửa') +
        (!TourUI.hasBracket(ev.id) || (out && ev.knockout_generated) ? '' : out ? button('team-return', 'Hoàn tác rút lui') : button('team-withdraw', 'Đội rút lui')) + (active ? button('reg-reject', 'Từ chối') : '') + button('reg-delete', 'Xóa') + '</div></details></td></tr>';
  });
  return html + '</tbody></table></div></section>';
}

// Registrations whose only player is named after two people ("An - Bình").
function joinedPairs(evId) {
  return isDoublesEvent(evId) ? TourUI.activeRegs(evId).filter(function(r) { return !r.player_2_id && splitPairName(getPlayerNameById(r.player_1_id)); }) : [];
}

async function splitJoinedPairs(evId) {
  if (TourUI.splitting) return;
  var mixed = TourUI.event(evId).event_type === 'mixed';
  var resolve = pairMemberResolver(players, registrations, evId);
  var notes = [];
  // At most 4 writes a pair, and a transaction takes 500.
  var plan = joinedPairs(evId).slice(0, 100).map(function(reg) {
    var player = players.find(function(p) { return p.id === reg.player_1_id; });
    var elsewhere = registrations.some(function(r) { return r.id !== reg.id && (r.player_1_id === player.id || r.player_2_id === player.id); });
    var members = splitPairName(playerName(player)).map(function(name) {
      var found = resolve(name);
      if (found.renamed) notes.push('"' + name + '" có trong hai cặp, người sau được ghi là "' + found.name + '".');
      else if (found.id) notes.push('"' + found.name + '" đã có trong danh sách VĐV, sẽ dùng lại hồ sơ đó.');
      return found;
    });
    return { reg: reg, player: player, members: members, rename: !members[0].id && !elsewhere };
  });
  if (!plan.length || !confirm('Tách ' + plan.length + ' mục thành ' + plan.length + ' đội hai người?' + (notes.length ? '\n\n' + notes.join('\n') : ''))) return;
  TourUI.splitting = true;
  showLoading(true);
  try {
    await _fsdb.runTransaction(async function(transaction) {
      var refs = plan.map(function(x) { return _fsdb.collection('registrations').doc(x.reg.id); });
      var fresh = await Promise.all(refs.map(function(ref) { return transaction.get(ref); }));
      fresh.forEach(function(doc, i) {
        var now = doc.exists ? doc.data() : null;
        if (!now || now.player_2_id || now.player_1_id !== plan[i].player.id) throw new Error('đăng ký đã thay đổi trên máy khác, hãy tải lại trang');
      });
      plan.forEach(function(x, i) {
        var gender = mixed ? '' : x.player.gender || '';
        var ids = x.members.map(function(m, slot) {
          if (m.id) return m.id;
          if (!slot && x.rename) {
            transaction.update(_fsdb.collection('players').doc(x.player.id), { full_name: m.name, gender: gender });
            return x.player.id;
          }
          var ref = _fsdb.collection('players').doc();
          transaction.set(ref, { full_name: m.name, gender: gender, amz_rating: x.player.amz_rating == null ? null : x.player.amz_rating, club: x.player.club || '', elo_score: 1000, created_at: new Date().toISOString() });
          return ref.id;
        });
        transaction.update(refs[i], { player_1_id: ids[0], player_2_id: ids[1] });
      });
    });
    toast('Đã tách thành ' + plan.length + ' đội');
    await loadAll();
  } catch (e) { showToastError('Chưa tách được: ' + e.message); } finally {
    TourUI.splitting = false;
    showLoading(false);
    refreshTournamentPage();
  }
}

async function saveSeed(input) {
  var regId = input.dataset.seed;
  var reg = registrations.find(function(r) { return r.id === regId; });
  var text = input.value.trim();
  var seed = text === '' ? null : Number(text);
  // A number input holding text like "-" reports an empty value: that is a mistake, not "no seed".
  var unreadable = input.validity.badInput;
  if (!reg || (!unreadable && (reg.seed_number || null) === seed)) {
    if (TourUI.seedErrors[regId]) { delete TourUI.seedErrors[regId]; refreshTournamentPage(); }
    return;
  }
  var error = '';
  if (unreadable || (seed !== null && normalizeSeed(seed) !== seed)) error = 'Nhập số từ 1 trở lên.';
  var taken = seed !== null && TourUI.activeRegs(reg.event_id).find(function(r) { return r.id !== regId && normalizeSeed(r.seed_number) === seed; });
  if (taken) error = 'Số ' + seed + ' đã dùng cho ' + getTeamName(taken.id) + '.';
  if (!error) {
    try {
      await _fsdb.collection('registrations').doc(regId).update({ seed_number: seed });
      reg.seed_number = seed;
      delete TourUI.seedErrors[regId];
      toast('Đã lưu hạt giống');
      renderRegistrations2();
      return;
    } catch (e) { error = 'Chưa lưu được: ' + e.message; }
  }
  TourUI.seedErrors[regId] = error;
  showToastError(error);
  refreshTournamentPage();
}

// ---- Add a team ----
// `data` is a flat player record; contact fields go to the admin-only collection when it is available.
async function createPlayer(data) {
  var parts = _contactsAvailable ? splitPlayerRecord(data) : { publicData: Object.assign({}, data), contact: {} };
  parts.publicData.created_at = new Date().toISOString();
  if (data.elo_score == null) parts.publicData.elo_score = 1000;
  var ref = _fsdb.collection('players').doc();
  var batch = _fsdb.batch();
  batch.set(ref, parts.publicData);
  if (_contactsAvailable) batch.set(_fsdb.collection('player_contacts').doc(ref.id), parts.contact, { merge: true });
  await batch.commit();
  var player = Object.assign({ id: ref.id }, parts.publicData, parts.contact);
  players.unshift(player);
  renderPlayers2(document.getElementById('searchPlayer').value);
  updateCounts2();
  renderEloTable();
  return player;
}

async function addTeam(team) {
  var data = {
    event_id: team.eventId, player_1_id: team.player1Id, player_2_id: team.player2Id || null,
    payment_status: team.paid ? 'paid' : 'pending', status: team.confirmed ? 'confirmed' : 'pending',
    checkin_status: 'pending', seed_number: null, created_at: new Date().toISOString()
  };
  var ref = await _fsdb.collection('registrations').add(data);
  registrations.unshift(Object.assign({ id: ref.id }, data));
  renderRegistrations2();
  updateCounts2();
}

function openTeamModal(evId) {
  TourUI.team = { eventId: evId, slots: isDoublesEvent(evId) ? [null, null] : [null], confirmed: true, paid: false, creating: null, saving: false };
  renderTeamModal();
  openModal('modal-team');
}

function teamOf(playerId) {
  var taken = findOccupyingRegistrations(registrations, TourUI.team.eventId, playerId, null, null).filter(function(c) { return c.registration.status !== 'merged'; })[0];
  if (taken) return 'Đã có trong đội ' + getTeamName(taken.registration.id);
  return TourUI.team.slots.indexOf(playerId) >= 0 ? 'Đã chọn ở ô trên' : '';
}

function playerName(p) { return p.full_name || p.name || '?'; }

function pickOptionsHTML(slot, query) {
  var words = foldVietnamese(query);
  if (!words) return '';
  var found = players.filter(function(p) { return foldVietnamese(playerName(p)).indexOf(words) >= 0; }).slice(0, 8);
  return (found.map(function(p) {
    var taken = teamOf(p.id);
    return '<button type="button" class="pick-option" data-action="pick" data-slot="' + slot + '" data-id="' + esc(p.id) + '"' + (taken ? ' disabled' : '') + '><strong>' + esc(playerName(p)) + '</strong>' +
      '<span class="tour-meta">' + esc(taken || [p.club, 'Điểm ' + (p.elo_score || 1000)].filter(Boolean).join(' · ')) + '</span></button>';
  }).join('') || '<p class="tour-meta">Không tìm thấy VĐV nào.</p>') +
    '<button type="button" class="btn btn-outline" data-action="pick-new" data-slot="' + slot + '">+ Thêm VĐV mới</button>';
}

function renderTeamModal() {
  var team = TourUI.team;
  var html = team.slots.map(function(id, slot) {
    var label = team.slots.length > 1 ? 'VĐV ' + (slot + 1) + (slot ? ' (có thể để trống, ghép cặp sau)' : ' *') : 'VĐV *';
    var player = id && players.find(function(p) { return p.id === id; });
    if (player) {
      return '<div class="form-group"><span class="form-label">' + label + '</span><div class="pick-chosen"><strong>' + esc(playerName(player)) + '</strong>' +
        '<button type="button" class="btn btn-outline btn-sm" data-action="pick-clear" data-slot="' + slot + '" aria-label="Chọn người khác thay ' + esc(playerName(player)) + '">Đổi</button></div></div>';
    }
    if (team.creating && team.creating.slot === slot) {
      return '<fieldset class="form-group team-new"><legend class="form-label">VĐV mới</legend>' +
        '<label class="form-label" for="team-new-name">Họ tên *</label><input class="form-input" id="team-new-name" value="' + esc(team.creating.name) + '" autocomplete="off">' +
        '<label class="form-label" for="team-new-phone">Số điện thoại (nếu có)</label><input class="form-input" id="team-new-phone" type="tel" inputmode="tel" autocomplete="off">' +
        '<label class="form-label" for="team-new-gender">Giới tính</label><select class="form-select" id="team-new-gender">' +
        [['', 'Chưa chọn'], ['male', 'Nam'], ['female', 'Nữ']].map(function(o) { return '<option value="' + o[0] + '"' + (o[0] === webRegGender(TourUI.event(team.eventId)) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
        '<div class="tour-actions"><button type="button" class="btn btn-primary" data-action="pick-create">Lưu VĐV này</button><button type="button" class="btn btn-outline" data-action="pick-cancel">Bỏ</button></div></fieldset>';
    }
    return '<div class="form-group"><label class="form-label" for="team-q-' + slot + '">' + label + '</label>' +
      '<input class="form-input" id="team-q-' + slot + '" data-slot="' + slot + '" autocomplete="off" placeholder="Gõ tên để tìm, không cần dấu"><div class="pick-list" id="team-list-' + slot + '"></div></div>';
  }).join('');
  html += '<label class="draw-check"><input type="checkbox" id="team-confirmed"' + (team.confirmed ? ' checked' : '') + '> Xác nhận luôn</label>' +
    '<label class="draw-check"><input type="checkbox" id="team-paid"' + (team.paid ? ' checked' : '') + '> Đã thanh toán</label><p class="field-error" id="team-error" role="alert"></p>';
  document.getElementById('team-body').innerHTML = html;
}

function choosePlayer(slot, playerId) {
  TourUI.team.slots[slot] = playerId;
  TourUI.team.creating = null;
  renderTeamModal();
  var next = TourUI.team.slots.indexOf(null);
  document.getElementById(next >= 0 ? 'team-q-' + next : 'team-save').focus();
}

function teamError(text) { document.getElementById('team-error').textContent = text; }

async function createTeamPlayer() {
  var team = TourUI.team, slot = team.creating.slot;
  var name = document.getElementById('team-new-name').value.trim().replace(/\s+/g, ' ');
  var phone = normalizePhone(document.getElementById('team-new-phone').value);
  if (!name) { teamError('Vui lòng nhập họ tên.'); document.getElementById('team-new-name').focus(); return; }
  if (phone && !validPhone(phone)) { teamError('Số điện thoại không hợp lệ (10 số, bắt đầu bằng 03/05/07/08/09).'); document.getElementById('team-new-phone').focus(); return; }
  var same = phone && players.find(function(p) { return p.phone && normalizePhone(p.phone) === phone; });
  if (same) {
    if (teamOf(same.id)) { teamError('Số này là của ' + playerName(same) + '. ' + teamOf(same.id) + '.'); return; }
    choosePlayer(slot, same.id);
    toast('Số này là của ' + playerName(same) + ', đã chọn VĐV có sẵn');
    return;
  }
  if (players.some(function(p) { return foldVietnamese(playerName(p)) === foldVietnamese(name); }) && !confirm('Đã có VĐV tên "' + name + '". Vẫn tạo thêm một người nữa?')) return;
  if (team.saving) return;
  team.saving = true;
  showLoading(true);
  try {
    var player = await createPlayer({ full_name: name, phone: phone, email: '', gender: document.getElementById('team-new-gender').value, club: '', self_rating: null, amz_rating: null, note: '' });
    if (TourUI.team === team) choosePlayer(slot, player.id);
  } catch (e) { teamError('Chưa lưu được VĐV: ' + e.message); } finally { team.saving = false; showLoading(false); }
}

async function saveTeam() {
  var team = TourUI.team;
  var ids = team.slots.filter(Boolean);
  if (team.creating) { teamError('Hãy lưu hoặc bỏ VĐV mới trước.'); return; }
  if (!ids.length) { teamError('Vui lòng chọn VĐV.'); document.getElementById('team-q-0').focus(); return; }
  if (team.saving) return;
  team.saving = true;
  showLoading(true);
  try {
    await addTeam({ eventId: team.eventId, player1Id: ids[0], player2Id: ids[1], confirmed: team.confirmed, paid: team.paid });
    team.saving = false;
    closeModal('modal-team');
    toast('Đã thêm đội');
  } catch (e) { teamError('Chưa lưu được: ' + e.message); } finally { team.saving = false; showLoading(false); }
}

// ---- Create a tournament in 3 steps ----
// The document ids are made when the dialog opens, so pressing "Tạo giải" again can never create a second one.
function openTournamentWizard() {
  TourUI.wizard = {
    step: 1, dirty: false, saving: false, id: newDocId('tournaments'),
    form: { name: '', start_date: '', end_date: '', venue: 'Sân AMZ Pickleball', court_count: '8', status: 'open', description: '', events: [] }
  };
  renderWizard();
  openModal('modal-wizard');
}

function canCloseWizard() {
  var w = TourUI.wizard;
  if (!w) return true;
  if (w.saving || (w.dirty && !confirm('Bỏ giải đang tạo? Những gì đã nhập sẽ mất.'))) return false;
  TourUI.wizard = null;
  return true;
}

function wizardInput(path, label, attrs) {
  var value = path.split('.').reduce(function(o, k) { return o[k]; }, TourUI.wizard.form);
  var id = 'wiz-' + path.replace(/\./g, '-');
  var input = '<input class="form-input' + (/type="date"/.test(attrs) ? ' date-dmy-input' : '') + '" id="' + id + '" data-field="' + path + '" value="' + esc(value) + '" autocomplete="off" ' + (attrs || '') + '>';
  if (/type="date"/.test(attrs)) input = '<div class="date-dmy-wrap">' + input + '<span class="date-dmy-overlay" id="' + id + '-dmy" aria-hidden="true"></span></div>';
  return '<div class="form-group"><label class="form-label" for="' + id + '">' + label + '</label>' + input + '</div>';
}

function renderWizard() {
  var w = TourUI.wizard, form = w.form;
  var html = '<ol class="wiz-steps">' + ['Thông tin', 'Nội dung', 'Thể thức'].map(function(name, i) {
    return '<li' + (i + 1 === w.step ? ' class="current" aria-current="step"' : i + 1 < w.step ? ' class="done"' : '') + '><span>' + (i + 1) + '</span> ' + name + '</li>';
  }).join('') + '</ol><p class="field-error" id="wiz-error" role="alert"></p>';
  if (w.step === 1) {
    html += wizardInput('name', 'Tên giải *', 'placeholder="VD: AMZ Open lần 2"') +
      '<div class="form-row">' + wizardInput('start_date', 'Ngày bắt đầu *', 'type="date"') + wizardInput('court_count', 'Số sân dùng *', 'type="number" inputmode="numeric" min="1"') + '</div>' +
      '<details class="wiz-more"' + (w.more ? ' open' : '') + '><summary>Thêm chi tiết</summary>' + wizardInput('end_date', 'Ngày kết thúc (nếu khác ngày bắt đầu)', 'type="date"') + wizardInput('venue', 'Địa điểm') +
      '<div class="form-group"><label class="form-label" for="wiz-status">Trạng thái</label><select class="form-select" id="wiz-status" data-field="status">' +
      [['open', 'Mở đăng ký'], ['draft', 'Nháp (chưa công khai)']].map(function(o) { return '<option value="' + o[0] + '"' + (form.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
      '<div class="form-group"><label class="form-label" for="wiz-description">Mô tả</label><textarea class="form-textarea" id="wiz-description" data-field="description" placeholder="Thể lệ, giải thưởng, thông tin khác">' + esc(form.description) + '</textarea></div></details>';
  } else if (w.step === 2) {
    html += '<p class="tour-meta">Bấm để thêm nội dung. Có thể thêm cùng một loại nhiều lần, ví dụ hai mức trình.</p><div class="wiz-types" id="wiz-events" tabindex="-1">' + EVENT_TYPES.map(function(type) {
      return '<button type="button" class="tour-chip" data-action="wiz-add" data-type="' + type + '">+ ' + eventTypeName(type) + '</button>';
    }).join('') + '</div>' + form.events.map(function(e, i) {
      return '<fieldset class="wiz-event"><legend>' + esc(eventTypeName(e.event_type)) + '</legend>' + wizardInput('events.' + i + '.name', 'Tên nội dung *') +
        '<div class="form-row">' + wizardInput('events.' + i + '.entry_fee', 'Phí đăng ký (đồng)', 'type="number" inputmode="numeric" min="0" step="1000" placeholder="0"') +
        wizardInput('events.' + i + '.max_players', 'Số đội tối đa', 'type="number" inputmode="numeric" min="2" placeholder="Không giới hạn"') + '</div>' +
        '<div class="form-row">' + wizardInput('events.' + i + '.rating_min', 'Trình thấp nhất', 'type="number" inputmode="decimal" min="0" step="0.5" placeholder="Không giới hạn"') +
        wizardInput('events.' + i + '.rating_max', 'Trình cao nhất', 'type="number" inputmode="decimal" min="0" step="0.5" placeholder="Không giới hạn"') + '</div>' +
        '<button type="button" class="btn btn-outline tour-danger" data-action="wiz-remove" data-index="' + i + '" aria-label="' + esc('Bỏ nội dung ' + e.name) + '">Bỏ nội dung này</button></fieldset>';
    }).join('');
  } else {
    html += form.events.map(function(e, i) {
      return '<fieldset class="wiz-event"><legend>' + esc(e.name) + '</legend>' + FORMAT_OPTIONS.map(function(f) {
        return '<label class="choice"><input type="radio" name="wiz-format-' + i + '" value="' + f.value + '" data-field="events.' + i + '.format"' + (e.format === f.value ? ' checked' : '') + '>' +
          '<svg class="format-icon" viewBox="0 0 32 32" aria-hidden="true"><path d="' + f.icon + '"/></svg>' +
          '<span><strong>' + f.name + '</strong><span class="tour-meta">' + f.hint + '</span></span></label>';
      }).join('') + (e.format === 'round_robin' ? '' : '<label class="draw-check"><input type="checkbox" id="wiz-events-' + i + '-third_place" data-field="events.' + i + '.third_place"' + (e.third_place ? ' checked' : '') + '> Có trận tranh hạng 3</label>') + '</fieldset>';
    }).join('') + '<p class="hint-box">' + (form.status === 'open' ? 'Giải đang để "Mở đăng ký": sau khi tạo, các nội dung này hiện ngay trên trang chủ để khách đăng ký.' : 'Giải đang để "Nháp", chưa mở đăng ký.') + '</p>';
  }
  document.getElementById('wiz-body').innerHTML = html;
  document.getElementById('wiz-foot').innerHTML = (w.step > 1 ? '<button type="button" class="btn btn-outline" data-action="wiz-back">Quay lại</button>' : '<button type="button" class="btn btn-outline" data-action="wiz-cancel">Hủy</button>') +
    (w.step < 3 ? '<button type="button" class="btn btn-primary" data-action="wiz-next">Tiếp tục</button>' : '<button type="button" class="btn btn-primary" data-action="wiz-save">Tạo giải</button>');
  if (w.step === 1) { syncDateDmyDisplay('wiz-start_date'); syncDateDmyDisplay('wiz-end_date'); }
}

function goWizardStep(step) {
  TourUI.wizard.step = step;
  renderWizard();
  var body = document.getElementById('wiz-body');
  body.scrollTop = 0;
  body.querySelector(step === 1 ? '#wiz-name' : step === 2 ? '.wiz-types button' : 'input:checked').focus();
}

// Shows the first problem next to the field it is about, on the step that has the field.
function showWizardProblem(check) {
  if (TourUI.wizard.step !== check.step) goWizardStep(check.step);
  document.getElementById('wiz-error').textContent = check.reason;
  var field = document.getElementById('wiz-' + check.field.replace(/\./g, '-'));
  var more = field.closest('details');
  if (more) more.open = true;
  field.setAttribute('aria-invalid', 'true');
  field.setAttribute('aria-describedby', 'wiz-error');
  field.focus();
}

async function saveWizard() {
  var w = TourUI.wizard;
  if (!w || w.saving) return;
  var check = validateTournamentForm(w.form);
  if (!check.ok) { showWizardProblem(check); return; }
  var save = buildTournamentSave(w.form, { tournament: w.id, events: w.form.events.map(function(e) { return e.id; }) }, new Date().toISOString());
  var ref = _fsdb.collection('tournaments').doc(w.id);
  var alreadySaved = false;
  w.saving = true;
  showLoading(true);
  try {
    await _fsdb.runTransaction(async function(transaction) {
      var snap = await transaction.get(ref);
      alreadySaved = snap.exists;
      if (alreadySaved) return;
      transaction.set(ref, save.tournament.data);
      save.events.forEach(function(e) { transaction.set(_fsdb.collection('events').doc(e.id), e.data); });
    });
    if (alreadySaved) {
      await loadAll();
    } else {
      tournaments.unshift(Object.assign({ id: w.id }, save.tournament.data));
      save.events.forEach(function(e) { events.push(Object.assign({ id: e.id }, e.data)); });
    }
    TourUI.wizard = null;
    closeModal('modal-wizard');
    renderTournamentList();
    updateCounts2();
    populateTournamentSelects();
    openTournamentPage(w.id, save.events[0].id, 'teams');
    toast(alreadySaved ? 'Giải đã được lưu. Hãy kiểm tra lại thông tin.' : 'Đã tạo giải');
  } catch (e) {
    w.saving = false;
    document.getElementById('wiz-error').textContent = 'Lỗi, chưa có gì được lưu: ' + e.message + '. Hãy bấm "Tạo giải" lần nữa.';
  } finally { showLoading(false); }
}

function onWizardInput(input) {
  var w = TourUI.wizard;
  var path = input.dataset.field.split('.');
  var key = path.pop();
  path.reduce(function(o, k) { return o[k]; }, w.form)[key] = input.type === 'checkbox' ? input.checked : input.value;
  w.dirty = true;
  if (input.type === 'date') syncDateDmyDisplay(input.id);
  if (input.getAttribute('aria-invalid')) {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
    document.getElementById('wiz-error').textContent = '';
  }
  if (key === 'format') {
    renderWizard();
    document.querySelector('[name="' + input.name + '"]:checked').focus();
  }
}

// ---- Buttons ----
Object.assign(TourUI.actions, {
  'open-tournament': function(d) { openTournamentPage(d.id); },
  'new-tournament': openTournamentWizard,
  'back': function() { goPage('tournaments'); },
  'edit-tournament': function() { openTournamentModal(TourUI.state.tournamentId); },
  'delete-tournament': function() { deleteTournament(TourUI.state.tournamentId); },
  'event': function(d) { TourUI.seedErrors = {}; TourUI.state.eventId = d.id; refreshTournamentPage(); },
  'new-event': function() { openEventModal(null, TourUI.state.tournamentId); },
  'edit-event': function() { openEventModal(TourUI.state.eventId); },
  'delete-event': function() { deleteEvent(TourUI.state.eventId); },
  'tab': function(d) { TourUI.seedErrors = {}; TourUI.state.tab = d.tab; refreshTournamentPage(); },
  'web-approve': function(d) { approveWebReg(d.id); },
  'web-reject': function(d) { rejectWebReg(d.id); },
  'reg-pay': function(d) { confirmPayment(d.id); },
  'reg-checkin': function(d) { checkinReg(d.id); },
  'reg-edit': function(d) { openReg2Modal(d.id); },
  'reg-reject': function(d) { rejectReg2(d.id); },
  'reg-delete': function(d) { deleteReg2(d.id); },
  'team-add': function() { openTeamModal(TourUI.state.eventId); },
  'split-pairs': function() { return splitJoinedPairs(TourUI.state.eventId); },
  'team-import': function() {
    goPage('import');
    document.getElementById('imp-mode').value = 'B';
    onImportModeChange();
    document.getElementById('imp-tournament').value = TourUI.state.tournamentId;
    onImportTournamentChange();
    document.getElementById('imp-event').value = TourUI.state.eventId;
  },
  'team-save': saveTeam,
  'pick': function(d) { choosePlayer(Number(d.slot), d.id); },
  'pick-clear': function(d) {
    TourUI.team.slots[d.slot] = null;
    renderTeamModal();
    document.getElementById('team-q-' + d.slot).focus();
  },
  'pick-new': function(d) {
    TourUI.team.creating = { slot: Number(d.slot), name: document.getElementById('team-q-' + d.slot).value.trim() };
    renderTeamModal();
    document.getElementById('team-new-phone').focus();
  },
  'pick-cancel': function() {
    var slot = TourUI.team.creating.slot;
    TourUI.team.creating = null;
    renderTeamModal();
    document.getElementById('team-q-' + slot).focus();
  },
  'pick-create': createTeamPlayer,
  'wiz-add': function(d) {
    var list = TourUI.wizard.form.events, base = eventTypeName(d.type), name = base;
    for (var n = 2; list.some(function(e) { return foldVietnamese(e.name) === foldVietnamese(name); }); n++) name = base + ' ' + n;
    list.push({ id: newDocId('events'), event_type: d.type, name: name, entry_fee: '', max_players: '', rating_min: '', rating_max: '', format: 'groups_knockout', third_place: true });
    TourUI.wizard.dirty = true;
    renderWizard();
    document.getElementById('wiz-events-' + (list.length - 1) + '-name').focus();
  },
  'wiz-remove': function(d) {
    TourUI.wizard.form.events.splice(Number(d.index), 1);
    renderWizard();
    document.getElementById('wiz-events').focus();
  },
  'wiz-cancel': function() { closeModal('modal-wizard'); },
  'wiz-back': function() { goWizardStep(TourUI.wizard.step - 1); },
  'wiz-next': function() {
    var check = validateTournamentForm(TourUI.wizard.form);
    if (!check.ok && check.step <= TourUI.wizard.step) showWizardProblem(check);
    else goWizardStep(TourUI.wizard.step + 1);
  },
  'wiz-save': saveWizard
});

document.addEventListener('click', function(e) {
  var button = e.target.closest('[data-action]');
  if (button && !button.disabled && TourUI.actions[button.dataset.action]) TourUI.actions[button.dataset.action](button.dataset);
  else if (e.target.matches('#modal-wizard input[type="date"]') && e.target.showPicker) { try { e.target.showPicker(); } catch (err) {} }
});

document.addEventListener('input', function(e) {
  var el = e.target;
  if (TourUI.wizard && el.dataset.field) onWizardInput(el);
  else if (/^team-q-/.test(el.id)) document.getElementById('team-list-' + el.dataset.slot).innerHTML = pickOptionsHTML(Number(el.dataset.slot), el.value);
  else if (el.id === 'team-confirmed') TourUI.team.confirmed = el.checked;
  else if (el.id === 'team-paid') TourUI.team.paid = el.checked;
});

document.addEventListener('focusout', function(e) {
  if (!TourUI.rendering && e.target.dataset.seed) saveSeed(e.target);
});

document.addEventListener('toggle', function(e) {
  if (TourUI.wizard && e.target.matches('.wiz-more')) TourUI.wizard.more = e.target.open;
}, true);

document.addEventListener('keydown', function(e) {
  var el = e.target;
  if (el.matches('[role="tab"]') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(e.key) >= 0) {
    e.preventDefault();
    var last = TOUR_TABS.length - 1, at = TOUR_TABS.findIndex(function(x) { return x.id === TourUI.state.tab; });
    TourUI.actions.tab({ tab: TOUR_TABS[e.key === 'Home' ? 0 : e.key === 'End' ? last : e.key === 'ArrowRight' ? (at === last ? 0 : at + 1) : (at ? at - 1 : last)].id });
    document.getElementById('tab-' + TourUI.state.tab).focus();
  } else if (e.key === 'Enter' && el.dataset.seed) {
    saveSeed(el);
  } else if (e.key === 'Enter' && /^team-q-/.test(el.id)) {
    e.preventDefault();
    var first = document.querySelector('#team-list-' + el.dataset.slot + ' .pick-option');
    if (first && !first.disabled) first.click();
  }
});

// An open menu closes on a tap elsewhere or on Escape.
document.addEventListener('click', function(e) {
  document.querySelectorAll('.tour-menu[open]').forEach(function(menu) { if (!menu.querySelector('summary').contains(e.target)) menu.open = false; });
});
document.addEventListener('keydown', function(e) {
  var menu = e.key === 'Escape' && document.querySelector('.tour-menu[open]');
  if (!menu) return;
  menu.open = false;
  menu.querySelector('summary').focus();
});
