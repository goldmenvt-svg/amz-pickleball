// "Lịch & điểm" and "Xếp hạng" tabs of the tournament page, and the "Nhập điểm" page for a whole tournament.
// Courts and times save themselves one field at a time, so two people can plan at once without erasing each other.

/* global groupRefereeHTML, matchRefereeHTML, withdrawnTeams, incidentText, document, setTimeout, clearTimeout, TourUI, tournaments, events, groups, matches, registrations, currentTournamentId:writable, _fsdb, _scoreDrafts, esc, toast, showToastError,
   getTeamName, waitingTeamLabel, roundLabelVi, formatDateDMY, eventsOfTournament, activeTournament, eventWaitingForKnockout, findScheduleConflicts, reloadAfterRemoteChange,
   scoreSideHTML, rememberScoreDraft, submitScore, matchHit, foundText, groupTableHTML, knockoutHTML, focusSelectors, restoreFocus, refreshTournamentPage,
   showLoading, planSchedule, minutesOf, timeOfMinutes, getEventSettings, advancingRanks, matchState, MATCH_STATE_LABELS, matchSections, matchGames, refGamesText, filterMatches, sortByTime, timeInputMode, scheduledTime, eventPodium */

var MATCH_FILTERS = [['all', 'Tất cả'], ['pending', 'Chưa đấu'], ['done', 'Đã xong']];
var SCHEDULE_FIELDS = { court: { column: 'court_number', label: 'sân' }, time: { column: 'scheduled_time', label: 'giờ' } };

var MatchesUI = {
  filters: {},  // eventId -> 'all' | 'pending' | 'done'
  auto: {},     // eventId -> { open, start, minutes, courts, keepCourts, oneCourt, redo } of the automatic schedule
  queries: {},  // eventId -> name being searched
  saving: {},   // matchId + '|' + field -> { value, slow }
  errors: {},   // matchId + '|' + field -> { value, text }; no value when what was typed cannot be read
  slowMs: 8000, // Firestore waits for the network instead of failing, so say something after this long
  timeTimer: null,
  timeInput: null, // a time just picked, waiting for timeTimer

  // Saves the waiting time now: a redraw is about to replace its field.
  flushTime: function() {
    var input = MatchesUI.timeInput;
    clearTimeout(MatchesUI.timeTimer);
    MatchesUI.timeInput = null;
    if (input && !input.validity.badInput) saveSchedule(input);
  },

  scheduleHTML: function(ev) {
    var list = matches.filter(function(m) { return m.event_id === ev.id; });
    if (!list.length) return noBracketHTML('Chưa có trận nào để xếp lịch.');
    var mode = MatchesUI.filters[ev.id] || 'all', query = MatchesUI.queries[ev.id] || '';
    var options = { prefix: 't', schedule: true, conflicts: findScheduleConflicts(matches, registrations) };
    var view = matchSections(filterMatches(list, mode), groups.filter(function(g) { return g.event_id === ev.id; })).map(function(s) {
      return '<section class="card tour-block"><h2>' + esc(s.name || roundLabelVi(s.roundType)) + '</h2>' + sectionRefereeHTML(s) + openFirst(s.matches).map(function(m) {
        return matchRowHTML(m, Object.assign({ isHit: matchHit(m, query) }, options));
      }).join('') + '</section>';
    }).join('');
    return (eventWaitingForKnockout([ev.id]) ? knockoutHintHTML(ev, 'Vòng bảng đã xong.') : '') + autoScheduleHTML(ev, list) +
      '<section class="card tour-block"><p class="tour-meta">Chọn sân hoặc giờ là tự lưu.</p><div class="bracket-tools"><div class="tour-events" role="group" aria-label="Lọc trận">' + MATCH_FILTERS.map(function(f) {
        return '<button type="button" class="tour-chip" data-action="match-filter" data-filter="' + f[0] + '" aria-pressed="' + (f[0] === mode) + '">' + f[1] + ' <span>' + filterMatches(list, f[0]).length + '</span></button>';
      }).join('') + '</div><div class="bracket-search"><label class="visually-hidden" for="match-search">Tìm tên VĐV trong các trận</label>' +
      '<input class="form-input" id="match-search" type="search" autocomplete="off" placeholder="Tìm tên VĐV" value="' + esc(query) + '"><span id="match-found" role="status">' + foundText(query, view.split(' is-hit"').length - 1) + '</span></div></div></section>' +
      knockoutHTML(ev) + (view || emptyFilterHTML(mode));
  },

  standingsHTML: function(ev) {
    var list = matches.filter(function(m) { return m.event_id === ev.id; });
    if (!list.length) return noBracketHTML('Chưa có trận nào nên chưa có xếp hạng.');
    var settings = getEventSettings(ev);
    var evGroups = groups.filter(function(g) { return g.event_id === ev.id; }).sort(function(a, b) { return a.group_order - b.group_order; });
    var podium = eventPodium(settings, list, evGroups, withdrawnTeams(ev.id));
    return '<section class="card tour-block"><h2>Hạng chung cuộc</h2>' + (podium.length
      ? '<ol class="podium" role="list">' + podium.map(function(p) {
        return '<li class="podium-' + p.rank + '"><span class="podium-rank">Hạng ' + p.rank + '</span> <strong>' + esc(getTeamName(p.teamId)) + '</strong></li>';
      }).join('') + '</ol><button type="button" class="btn btn-primary" data-action="honor-open">Xem ảnh vinh danh</button>'
      : '<p class="tour-meta">' + (settings.format === 'round_robin' ? 'Hạng chung cuộc hiện khi mọi trận đã xong.' : 'Hạng chung cuộc hiện khi chung kết xong.') + '</p>') + '</section>' + knockoutHTML(ev) +
      evGroups.map(function(g, gi) {
        return '<section class="card group-card"><h3>' + esc(g.name) + '</h3>' + groupRefereeHTML(g) + '<div class="table-scroll">' + groupTableHTML(g, list, advancingRanks(settings, gi, evGroups.length), true) + '</div></section>';
      }).join('');
  }
};

function sectionRefereeHTML(section) {
  var group = section.roundType === 'group' && groups.find(function(g) { return g.id === section.key; });
  return group ? groupRefereeHTML(group) : '';
}

function noBracketHTML(text) {
  return '<div class="card empty-state"><p>' + text + ' Hãy bốc thăm và chốt sơ đồ trước.</p><button type="button" class="btn btn-primary" data-action="tab" data-tab="bracket">Đến tab Sơ đồ</button></div>';
}

function emptyFilterHTML(mode) {
  return '<div class="card empty-state"><p>' + (mode === 'done' ? 'Chưa có trận nào đã xong.' : 'Không còn trận nào chưa đấu.') + '</p></div>';
}

function knockoutHintHTML(ev, text) {
  return '<div class="hint-box tour-next"><span>' + esc(text) + '</span><button type="button" class="btn btn-primary" data-action="make-knockout" data-id="' + esc(ev.id) + '">Tạo vòng loại trực tiếp</button></div>';
}

// ---- One match as a row ----
function matchTournament(match) {
  var ev = TourUI.event(match.event_id) || {};
  return tournaments.find(function(t) { return t.id === ev.tournament_id; }) || {};
}

// What the field should show: a value on its way to the server or not saved yet wins over the stored one.
function shownSchedule(match, field) {
  var key = match.id + '|' + field, job = MatchesUI.saving[key] || MatchesUI.errors[key];
  return job && 'value' in job ? job.value : match[SCHEDULE_FIELDS[field].column] || null;
}

function scheduleInfo(match) {
  var time = match.scheduled_time || '';
  var day = time && timeInputMode(match, matchTournament(match)).type !== 'time' ? formatDateDMY(time.substring(0, 10)).substring(0, 5) + ' ' : '';
  return [time ? day + time.substring(11, 16) : '', match.court_number ? 'Sân ' + match.court_number : ''].filter(Boolean).join(' · ') || 'Chưa xếp lịch';
}

function scheduleFieldsHTML(match, versus) {
  var id = esc(match.id), tournament = matchTournament(match);
  var court = Number(shownSchedule(match, 'court')) || 0, courts = Math.max(parseInt(tournament.court_count, 10) || 8, court);
  var time = timeInputMode({ scheduled_time: shownSchedule(match, 'time') }, tournament);
  var html = '<div class="mrow-schedule' + (time.type === 'time' ? '' : ' with-date') + '"><label><span class="mrow-label">Sân</span><select class="form-select" id="court-' + id + '" data-schedule="court" data-id="' + id + '" aria-label="' + esc('Sân của trận ' + versus) + '"><option value="">Chưa chọn</option>';
  for (var c = 1; c <= courts; c++) html += '<option value="' + c + '"' + (c === court ? ' selected' : '') + '>Sân ' + c + '</option>';
  return html + '</select></label><label><span class="mrow-label">' + (time.type === 'time' ? 'Giờ' : 'Ngày, giờ') + '</span><input class="form-input keep" type="' + time.type + '" id="time-' + id + '" data-schedule="time" data-id="' + id + '" data-date="' + time.date + '" value="' + esc(time.value) + '"' +
    (time.type === 'time' ? '' : ' max="9999-12-31T23:59"') + ' aria-label="' + esc('Giờ của trận ' + versus) + '"></label></div>';
}

function isOpenMatch(match) { return matchState(match) !== 'done'; }
function openFirst(list) { return list.filter(isOpenMatch).concat(list.filter(function(m) { return !isOpenMatch(m); })); }
function hasScoreDraft(match) { var draft = _scoreDrafts[match.id]; return !!draft && (draft.a !== '' || draft.b !== ''); }

// What pressing the save button will record, so a wrong score is seen before it is saved.
function saveLabel(match) {
  var draft = _scoreDrafts[match.id] || {}, a = parseInt(draft.a, 10), b = parseInt(draft.b, 10);
  if (!hasScoreDraft(match)) return 'Bấm + để nhập điểm';
  if (!(a >= 0 && b >= 0) || a === b) return 'Lưu điểm';
  return 'Lưu, ' + getTeamName(a > b ? match.team_a_id : match.team_b_id) + ' thắng ' + Math.max(a, b) + '–' + Math.min(a, b);
}

function showSaveLabel(matchId) {
  var match = matches.find(function(m) { return m.id === matchId; });
  if (!match) return;
  document.querySelectorAll('[data-action="row-score"], #score-save').forEach(function(button) {
    if (button.dataset.id !== matchId) return;
    button.textContent = saveLabel(match);
    button.classList.toggle('is-idle', !hasScoreDraft(match));
    if (button.dataset.versus) button.setAttribute('aria-label', saveLabel(match) + ' (trận ' + button.dataset.versus + ')');
  });
}

function matchRowHTML(match, options) {
  var state = matchState(match), ready = state === 'ready', done = state === 'done';
  var draft = _scoreDrafts[match.id] || { a: '', b: '' };
  function teamName(teamId) { return teamId ? getTeamName(teamId) : waitingTeamLabel(match); }
  var versus = teamName(match.team_a_id) + ' – ' + teamName(match.team_b_id);
  function side(letter, teamId, score) {
    var won = done && match.winner_id === teamId;
    return '<div class="mrow-team' + (won ? ' win' : '') + (teamId ? '' : ' waiting') + '"><span class="mrow-name">' + esc(teamName(teamId)) + '</span>' +
      (ready ? scoreSideHTML(options.prefix + letter + '-' + match.id, getTeamName(teamId), draft[letter]) : done ? '<span class="mcard-score">' + esc(score) + '</span>' : '') +
      (won ? '<span class="visually-hidden">(thắng)</span>' : '') + '</div>';
  }
  var editable = options.schedule && !done;
  var info = [editable ? '' : scheduleInfo(match), options.eventName, options.place, options.schedule && match.match_number ? 'Trận ' + match.match_number : ''].filter(Boolean).join(' · ');
  return '<article class="mrow ' + state + (options.isHit ? ' is-hit' : '') + '" data-id="' + esc(match.id) + '" tabindex="-1" aria-label="' + esc('Trận ' + versus) + '">' +
    '<div class="mcard-top"><span>' + esc(info) + '</span><span class="mcard-state">' + MATCH_STATE_LABELS[state] + '</span></div>' + matchRefereeHTML(match) +
    '<div class="mrow-body"><div class="mrow-teams">' + side('a', match.team_a_id, match.score_a) + side('b', match.team_b_id, match.score_b) + '</div>' +
    (editable || ready ? '<div class="mrow-side">' + (editable ? scheduleFieldsHTML(match, versus) : '') +
      (ready ? '<button type="button" class="btn btn-primary' + (hasScoreDraft(match) ? '' : ' is-idle') + '" data-action="row-score" data-id="' + esc(match.id) + '" data-prefix="' + options.prefix + '" data-versus="' + esc(versus) + '" aria-label="' + esc(saveLabel(match) + ' (trận ' + versus + ')') + '">' + esc(saveLabel(match)) + '</button>' : '') + '</div>' : '') + '</div>' +
    (done ? resultNoteHTML(match) : '') +
    (editable ? '<div class="mrow-note">' + scheduleNoteHTML(match, options.conflicts) + '</div>' : '') + '</article>';
}

// Points of each game and the referee's sheet, when the match has them.
function resultNoteHTML(match) {
  var games = matchGames(match), sheet = match.score_sheet_id;
  return games.length || sheet || match.incident ? '<div class="mrow-games">' + (match.incident ? '<span>' + esc(incidentText(match.incident)) + '</span>' : '') + (games.length ? '<span>Các game: ' + esc(refGamesText(games)) + '</span>' : '') +
    (sheet ? '<button type="button" class="btn btn-outline" data-action="ref-sheet" data-id="' + esc(match.id) + '">Phiếu điểm</button>' : '') + '</div>' : '';
}

// ---- Courts and times ----
function scheduleNoteHTML(match, conflicts) {
  var lines = [], canRetry = false;
  Object.keys(SCHEDULE_FIELDS).forEach(function(field) {
    var key = match.id + '|' + field, job = MatchesUI.saving[key], error = MatchesUI.errors[key];
    if (job) lines.push(job.slow ? 'Máy chủ chưa trả lời nên ' + SCHEDULE_FIELDS[field].label + ' chưa chắc đã lưu. Hãy kiểm tra mạng và khoan đóng trang.' : 'Đang lưu…');
    if (error) { lines.push(error.text); canRetry = canRetry || 'value' in error; }
  });
  function names(ids) {
    return ids.map(function(id) {
      var other = matches.find(function(m) { return m.id === id; });
      return [other.team_a_id, other.team_b_id].map(function(t) { return t ? getTeamName(t) : 'Chờ đội'; }).join(' gặp ');
    }).join('; ');
  }
  var clash = conflicts[match.id], at = (match.scheduled_time || '').substring(11, 16);
  if (clash && clash.court.length) lines.push('⚠ Trùng sân ' + match.court_number + ' lúc ' + at + ' với: ' + names(clash.court));
  if (clash && clash.players.length) lines.push('⚠ VĐV có trận khác lúc ' + at + ': ' + names(clash.players));
  return lines.map(function(line) { return '<p>' + esc(line) + '</p>'; }).join('') +
    (canRetry ? '<button type="button" class="btn btn-outline" data-action="schedule-retry" data-id="' + esc(match.id) + '">Lưu lại</button>' : '');
}

// Only the notes are redrawn after a save: whatever is being typed in other rows is never touched.
function refreshScheduleNotes() {
  var conflicts = findScheduleConflicts(matches, registrations);
  document.querySelectorAll('#tour-body .mrow-note').forEach(function(note) {
    var id = note.parentNode.dataset.id;
    var match = matches.find(function(m) { return m.id === id; });
    var html = match ? scheduleNoteHTML(match, conflicts) : '';
    if (note.dataset.html === html) return;
    var hadFocus = note.contains(document.activeElement);
    note.dataset.html = html;
    note.innerHTML = html;
    if (hadFocus) note.parentNode.focus({ preventScroll: true });
  });
}

function storedSchedule(match, field) {
  return field === 'court' ? Number(match.court_number) || null : (match.scheduled_time || '').substring(0, 16) || null;
}

async function writeSchedule(matchId, field, value) {
  var key = matchId + '|' + field, label = SCHEDULE_FIELDS[field].label, column = SCHEDULE_FIELDS[field].column, gone = false;
  function find() { return matches.find(function(m) { return m.id === matchId; }); }
  if (!find()) return;
  var before = MatchesUI.saving[key];
  delete MatchesUI.errors[key];
  if ((before ? before.value : storedSchedule(find(), field)) === value) { refreshScheduleNotes(); return; }
  var job = MatchesUI.saving[key] = { value: value, slow: false };
  refreshScheduleNotes();
  var timer = setTimeout(function() { job.slow = true; refreshScheduleNotes(); }, MatchesUI.slowMs);
  try {
    var change = {};
    change[column] = value;
    await _fsdb.collection('matches').doc(matchId).update(change);
    if (find()) find()[column] = value;
    var input = document.getElementById('time-' + matchId);
    if (field === 'time' && input && readTime(input) === value) input.defaultValue = input.value;
    if (MatchesUI.saving[key] === job) toast('Đã lưu ' + label);
  } catch (e) {
    gone = e.code === 'not-found' || /No document to update/.test(e.message);
    // A newer choice for the same field is already on its way: only that one counts.
    if (!gone && MatchesUI.saving[key] === job) {
      MatchesUI.errors[key] = { value: value, text: 'Chưa lưu được ' + label + ': ' + e.message };
      showToastError('Chưa lưu được ' + label + '. Hãy thử lại.');
    }
  } finally {
    clearTimeout(timer);
    if (MatchesUI.saving[key] === job) delete MatchesUI.saving[key];
    refreshScheduleNotes();
  }
  if (gone) await reloadAfterRemoteChange();
}

function readTime(input) { return scheduledTime({ type: input.type, date: input.dataset.date }, input.value); }

function saveSchedule(input) {
  var field = input.dataset.schedule;
  // A half-typed time reads as empty: that is a mistake, not "no time".
  if (input.validity.badInput) {
    MatchesUI.errors[input.dataset.id + '|' + field] = { text: 'Giờ chưa đủ, chưa lưu. Giờ cũ vẫn giữ nguyên.' };
    refreshScheduleNotes();
    return Promise.resolve();
  }
  return writeSchedule(input.dataset.id, field, field === 'court' ? Number(input.value) || null : readTime(input));
}

// ---- Automatic schedule ----
function autoOptions(ev) {
  var o = MatchesUI.auto[ev.id], tournament = matchTournament({ event_id: ev.id }), courts = [];
  if (o) {
    if (o.start === null) o.start = autoStart(ev, tournament, o.minutes);
    return o;
  }
  for (var c = 1; c <= (parseInt(tournament.court_count, 10) || 8); c++) courts.push(c);
  return MatchesUI.auto[ev.id] = {
    open: false, start: autoStart(ev, tournament, 15), minutes: 15, allCourts: courts, courts: courts.slice(),
    keepCourts: true, oneCourt: groups.filter(function(g) { return g.event_id === ev.id; }).length > 1, redo: false
  };
}

// Right after the last match that already has a time, else 8:00 on the first day.
function autoStart(ev, tournament, minutes) {
  var last = matches.filter(function(m) { return m.event_id === ev.id && m.scheduled_time; }).map(function(m) { return m.scheduled_time; }).sort().pop();
  return last ? timeOfMinutes(minutesOf(last) + minutes) : tournament.start_date ? tournament.start_date + 'T08:00' : '';
}

// The matches to place, and what the plan gives them. Works from the data on screen each time, so a preview is never stale.
function autoSchedule(ev, change) {
  var o = Object.assign({}, autoOptions(ev), change), playersOf = {};
  var open = matches.filter(function(m) { return m.event_id === ev.id && matchState(m) !== 'done'; });
  var order = {};
  groups.forEach(function(g) { order[g.id] = g.group_order; });
  var list = open.filter(function(m) { return o.redo || !m.scheduled_time; }).sort(function(a, b) {
    return (order[a.group_id] || 99) - (order[b.group_id] || 99) || (a.round_index || a.round || 0) - (b.round_index || b.round || 0) ||
      (a.bracket_pos || a.match_number || 0) - (b.bracket_pos || b.match_number || 0) || a.id.localeCompare(b.id);
  });
  registrations.forEach(function(r) { playersOf[r.id] = [r.player_1_id, r.player_2_id].filter(Boolean); });
  var busy = matches.filter(function(m) { return m.event_id !== ev.id && m.scheduled_time && matchState(m) !== 'done'; }).map(function(m) {
    return { time: m.scheduled_time, court: Number(m.court_number) || null, players: (playersOf[m.team_a_id] || []).concat(playersOf[m.team_b_id] || []) };
  });
  return {
    list: list, timed: open.filter(function(m) { return m.scheduled_time; }).length,
    plan: planSchedule(list, {
      start: o.start, minutes: o.minutes, courts: o.courts, keepCourts: o.keepCourts, oneCourt: o.oneCourt, playersOf: playersOf, busy: busy,
      fixed: open.filter(function(m) { return list.indexOf(m) < 0; })
    })
  };
}

function autoScheduleHTML(ev, all) {
  if (all.every(function(m) { return matchState(m) === 'done'; })) return '';
  var o = autoOptions(ev);
  var html = '<section class="card tour-block" id="auto-schedule"><div class="tour-block-head"><div><h2>Tự xếp lịch</h2><p class="tour-meta">Trang tự chia giờ và sân, tránh trùng sân và trùng người.</p></div>' +
    '<button type="button" class="btn btn-outline" data-action="auto-open" aria-expanded="' + o.open + '">' + (o.open ? 'Đóng' : 'Xếp lịch giúp tôi') + '</button></div>';
  if (!o.open) return html + '</section>';
  var auto = autoSchedule(ev), plan = auto.plan, field = timeInputMode({ scheduled_time: o.start }, matchTournament({ event_id: ev.id }));
  function check(name, label) {
    return '<label class="auto-check"><input type="checkbox" data-auto="' + name + '"' + (o[name] ? ' checked' : '') + '> ' + label + '</label>';
  }
  html += '<div class="auto-fields"><div class="form-group"><label class="form-label" for="auto-start">Giờ bắt đầu</label><input class="form-input" id="auto-start" data-auto="start" type="' + field.type + '" data-date="' + esc(field.date) + '" value="' + esc(field.value) + '"></div>' +
    '<div class="form-group"><label class="form-label" for="auto-minutes">Số phút mỗi trận</label><input class="form-input" id="auto-minutes" data-auto="minutes" type="number" inputmode="numeric" min="5" max="180" value="' + esc(o.minutes) + '"></div></div>' +
    '<fieldset class="court-picks"><legend class="form-label">Sân được dùng</legend>' + o.allCourts.map(function(c) {
      return '<label class="court-pick"><input type="checkbox" data-auto="court" value="' + c + '"' + (o.courts.indexOf(c) >= 0 ? ' checked' : '') + '> Sân ' + c + '</label>';
    }).join('') + '</fieldset>' +
    (all.some(function(m) { return m.court_number && matchState(m) !== 'done'; }) ? check('keepCourts', 'Giữ sân đã chọn sẵn') : '') +
    (all.some(function(m) { return m.round_type === 'group'; }) ? check('oneCourt', 'Mỗi bảng chỉ đánh ở một sân') : '') +
    (auto.timed ? check('redo', 'Xếp lại cả ' + auto.timed + ' trận đã có giờ') : '');
  if (!plan.ok) return html + '<p class="hint-box tour-warn" role="alert">' + esc(plan.reason) + '</p></section>';
  var rows = {}, courts = [], first = null;
  auto.list.forEach(function(m) {
    var at = plan.times[m.id];
    if (courts.indexOf(at.court) < 0) courts.push(at.court);
    if (!first || at.time < first) first = at.time;
    (rows[at.time] = rows[at.time] || {})[at.court] = m;
  });
  courts.sort(function(a, b) { return a - b; });
  function clock(time) { return (time.substring(0, 10) === first.substring(0, 10) ? '' : formatDateDMY(time.substring(0, 10)) + ' ') + time.substring(11, 16); }
  var freed = o.keepCourts && auto.list.some(function(m) { return m.court_number; }) ? autoSchedule(ev, { keepCourts: false }).plan.end : plan.end;
  html += '<h3>' + auto.list.length + ' trận · ' + clock(first) + ' đến ' + clock(plan.end) + '</h3>' +
    '<p class="tour-meta">' + (plan.backToBack ? plan.backToBack + ' trận có đội phải đánh liền hai trận.' : 'Không đội nào phải đánh liền hai trận.') +
    (getEventSettings(ev).format === 'groups_knockout' && !all.some(function(m) { return m.round_type !== 'group'; }) ? ' Vòng loại: khi vòng bảng xong và đã tạo vòng loại, bấm xếp lịch lần nữa.' : '') +
    (freed < plan.end ? ' Bỏ chọn "Giữ sân đã chọn sẵn" thì xong lúc ' + clock(freed) + '.' : '') + '</p>' +
    '<div class="table-scroll" tabindex="0" role="region" aria-label="Lịch xem trước"><table class="auto-table"><thead><tr><th scope="col">Giờ</th>' + courts.map(function(c) { return '<th scope="col">Sân ' + c + '</th>'; }).join('') + '</tr></thead><tbody>' +
    Object.keys(rows).sort().map(function(time) {
      return '<tr><th scope="row">' + clock(time) + '</th>' + courts.map(function(c) { return '<td>' + (rows[time][c] ? autoCellHTML(rows[time][c]) : '') + '</td>'; }).join('') + '</tr>';
    }).join('') + '</tbody></table></div>';
  return html + '<button type="button" class="btn btn-primary tour-wide" data-action="auto-save">Lưu lịch này</button></section>';
}

function autoCellHTML(match) {
  var group = groups.find(function(g) { return g.id === match.group_id; });
  function side(id) { return id ? esc(getTeamName(id)) : 'Chờ đội'; }
  return '<span class="tour-meta">' + esc(group ? group.name : roundLabelVi(match.round_type)) + '</span>' + side(match.team_a_id) + '<span class="auto-vs">gặp</span>' + side(match.team_b_id);
}

function changeAuto(el) {
  var o = autoOptions(TourUI.event(TourUI.state.eventId)), name = el.dataset.auto;
  if (name === 'court') o.courts = o.allCourts.filter(function(c) { return c === Number(el.value) ? el.checked : o.courts.indexOf(c) >= 0; });
  else if (name === 'start') o.start = readTime(el) || '';
  else if (name === 'minutes') o.minutes = Number(el.value);
  else o[name] = el.checked;
  if (name !== 'redo') return;
  var times = matches.filter(function(m) { return m.event_id === TourUI.state.eventId && m.scheduled_time && matchState(m) !== 'done'; }).map(function(m) { return m.scheduled_time.substring(0, 16); }).sort();
  o.start = o.redo ? times[0] : null;
}

async function saveAutoSchedule() {
  var ev = TourUI.event(TourUI.state.eventId), auto = autoSchedule(ev);
  if (MatchesUI.autoSaving || !auto.plan.ok) return;
  if (Object.keys(MatchesUI.saving).length) { showToastError('Đang lưu một thay đổi khác. Hãy bấm lại sau giây lát.'); return; }
  MatchesUI.autoSaving = true;
  showLoading(true);
  try {
    // Firestore takes at most 500 changes at once.
    for (var from = 0; from < auto.list.length; from += 450) {
      var batch = _fsdb.batch(), part = auto.list.slice(from, from + 450);
      part.forEach(function(m) {
        var at = auto.plan.times[m.id];
        batch.update(_fsdb.collection('matches').doc(m.id), { scheduled_time: at.time, court_number: at.court });
      });
      await batch.commit();
      part.forEach(function(p) {
        var at = auto.plan.times[p.id], m = matches.find(function(x) { return x.id === p.id; });
        if (m) Object.assign(m, { scheduled_time: at.time, court_number: at.court });
        delete MatchesUI.errors[p.id + '|time'];
        delete MatchesUI.errors[p.id + '|court'];
      });
    }
    Object.assign(autoOptions(ev), { open: false, redo: false, start: null });
    toast('Đã lưu lịch cho ' + auto.list.length + ' trận');
  } catch (e) {
    if (e.code === 'not-found' || /No document to update/.test(e.message)) await reloadAfterRemoteChange();
    else showToastError('Chưa lưu được lịch: ' + e.message);
  } finally {
    MatchesUI.autoSaving = false;
    showLoading(false);
    refreshTournamentPage();
  }
}

// ---- Scores ----
function saveRowScore(matchId, prefix) {
  function read(letter) { return parseInt(document.getElementById(prefix + letter + '-' + matchId).value, 10); }
  return submitScore(matchId, { a: read('a'), b: read('b') });
}

function optionHTML(value, label, selected) {
  return '<option value="' + esc(value) + '"' + (value === selected ? ' selected' : '') + '>' + esc(label) + '</option>';
}

// "Nhập điểm": every event of the tournament in one list by time, for whoever stands at the courts.
function renderScores() {
  if (!document.getElementById('page-scores').classList.contains('active')) return;
  var tournament = activeTournament(), evs = tournament ? eventsOfTournament(tournament.id) : [];
  var tSelect = document.getElementById('scores-tournament'), eSelect = document.getElementById('scores-event');
  var evId = evs.some(function(e) { return e.id === eSelect.value; }) ? eSelect.value : '';
  tSelect.innerHTML = (tournament ? '' : '<option value="">Chọn giải đấu</option>') + tournaments.map(function(t) { return optionHTML(t.id, t.name, tournament && tournament.id); }).join('');
  eSelect.innerHTML = '<option value="">Tất cả nội dung</option>' + evs.map(function(e) { return optionHTML(e.id, e.name, evId); }).join('');
  var shown = evId ? evs.filter(function(e) { return e.id === evId; }) : evs;
  var ids = shown.map(function(e) { return e.id; });
  var list = matches.filter(function(m) { return ids.indexOf(m.event_id) >= 0; });
  var mode = document.getElementById('scores-filter').value;
  var html;
  if (!tournament) {
    html = '<div class="card empty-state"><p>' + (tournaments.length ? 'Chọn giải đấu để nhập điểm.' : 'Chưa có giải đấu nào.') + '</p></div>';
  } else if (!list.length) {
    html = '<div class="card empty-state"><p>Chưa có trận nào. Hãy bốc thăm trong trang giải trước.</p><button type="button" class="btn btn-primary" data-action="open-tournament" data-id="' + esc(tournament.id) + '">Mở trang giải</button></div>';
  } else {
    var rows = openFirst(sortByTime(filterMatches(list, mode))).map(function(m) {
      var group = groups.find(function(g) { return g.id === m.group_id; });
      return matchRowHTML(m, { prefix: 's', schedule: false, eventName: shown.length > 1 ? TourUI.event(m.event_id).name : '', place: m.round_type === 'group' ? (group || {}).name : roundLabelVi(m.round_type) });
    }).join('');
    html = shown.filter(function(e) { return eventWaitingForKnockout([e.id]); }).map(function(e) { return knockoutHintHTML(e, e.name + ': vòng bảng đã xong.'); }).join('') +
      (rows ? '<div class="card tour-block">' + rows + '</div>' : emptyFilterHTML(mode));
  }
  var focus = focusSelectors(document.activeElement, '#scores-container', '#scores-container');
  document.getElementById('scores-container').innerHTML = html;
  if (focus) restoreFocus(focus.concat('#scores-container .mrow', '#scores-filter'));
}

// ---- Events ----
Object.assign(TourUI.actions, {
  'auto-open': function() { var o = autoOptions(TourUI.event(TourUI.state.eventId)); o.open = !o.open; refreshTournamentPage(); },
  'auto-save': saveAutoSchedule,
  'match-filter': function(d) { MatchesUI.filters[TourUI.state.eventId] = d.filter; refreshTournamentPage(); },
  'schedule-retry': function(d) {
    Object.keys(SCHEDULE_FIELDS).forEach(function(field) {
      var error = MatchesUI.errors[d.id + '|' + field];
      if (error && 'value' in error) writeSchedule(d.id, field, error.value);
    });
  },
  'row-score': function(d) { saveRowScore(d.id, d.prefix); }
});

document.addEventListener('change', function(e) {
  var el = e.target;
  if (el.dataset.auto && el.type === 'checkbox') { changeAuto(el); refreshTournamentPage(); }
  else if (el.dataset.schedule === 'court') saveSchedule(el);
  else if (el.dataset.schedule === 'time') {
    // Phone pickers leave the field focused after "Set", so do not wait for the focus to move.
    clearTimeout(MatchesUI.timeTimer);
    MatchesUI.timeInput = el;
    MatchesUI.timeTimer = setTimeout(MatchesUI.flushTime, 1500);
  } else if (el.id === 'scores-tournament') { currentTournamentId = el.value; document.getElementById('scores-event').value = ''; renderScores(); }
  else if (el.id === 'scores-event' || el.id === 'scores-filter') renderScores();
});

document.addEventListener('focusout', function(e) {
  if (!TourUI.rendering && e.target.dataset.schedule === 'time') { MatchesUI.timeInput = null; saveSchedule(e.target); }
});

document.addEventListener('input', function(e) {
  if (e.target.matches('.mrow .score-input')) rememberScoreDraft(e.target);
  if (e.target.id === 'auto-start' || e.target.id === 'auto-minutes') {
    // Redraw a little later: redrawing when the field loses focus would swallow a click on "Lưu lịch này".
    changeAuto(e.target);
    clearTimeout(MatchesUI.autoTimer);
    MatchesUI.autoTimer = setTimeout(refreshTournamentPage, 400);
    return;
  }
  if (e.target.id !== 'match-search') return;
  MatchesUI.queries[TourUI.state.eventId] = e.target.value;
  var hits = 0;
  document.querySelectorAll('#tour-body .mrow').forEach(function(row) {
    var hit = matchHit(matches.find(function(m) { return m.id === row.dataset.id; }), e.target.value);
    row.classList.toggle('is-hit', hit);
    if (hit && ++hits === 1) row.scrollIntoView({ block: 'nearest' });
  });
  document.getElementById('match-found').textContent = foundText(e.target.value, hits);
});

document.addEventListener('keydown', function(e) {
  if (e.key !== 'Enter') return;
  if (e.target.dataset.schedule === 'time') saveSchedule(e.target);
  else if (e.target.matches('.mrow .score-input')) saveRowScore(e.target.id.slice(3), e.target.id.charAt(0));
});
