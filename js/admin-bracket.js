// "Sơ đồ" tab of the tournament page: draw, swap teams, confirm, then the saved groups and knockout tree.
// Drafts stay in memory until confirmed. Data and saving helpers are globals of admin.html.

/* global groupRefereeHTML, withdrawnTeams, INCIDENT_LABELS, document, confirm, _fsdb, loadAll, players, registrations, readPlayerFile, getPlayerNameById, pairMemberResolver, parseGroupList, matchGroupList, TourUI, groups:writable, matches:writable, events, esc, toast, showToastError, showLoading, openModal, closeModal, getOpenModal, refreshTournamentPage, matchCardHTML,
   getTeamName, getTeamElo, getTeamClubs, getConfirmedTeamsForDraw, isDoublesEvent, roundLabelVi, drawEntriesKey, bracketRevision, newDocId, savedDoc, commitDraw, reloadAfterRemoteChange,
   generateKnockout, resetBracket, submitScore, scoreSideHTML, rememberScoreDraft, showSaveLabel, _scoreDrafts,
   getEventSettings, MAX_GROUPS, suggestGroupCount, validateGroupCount, validateDraw, countDrawMatches, groupSizes, groupSizesText, advancingRanks, newDrawSeed, planDraw, listClubConflicts, previewGroupKnockout,
   draftList, swapDrawTeams, placeDrawTeam, checkDraft, buildDrawSave, calcGroupStandings, knockoutTree, byeTeamId, checkKnockoutSlots, changeKnockoutSlot, suggestKnockoutSlots, defaultKnockoutSlots, advanceSlots, advanceCount, maxAdvance,
   knockoutSourceOptions, knockoutSourceLabel, parseKnockoutSource, commitKnockoutSlots, matchState, matchGames, foldVietnamese, matchHit, eventWaitingForKnockout, knockoutHintHTML */

var DRAW_METHOD_OPTIONS = [
  { value: 'seeded', name: 'Theo hạt giống', hint: 'Đội mạnh được rải đều.' },
  { value: 'random', name: 'Ngẫu nhiên', hint: 'Bốc hoàn toàn may rủi.' },
  { value: 'manual', name: 'Tự xếp', hint: 'Bạn đặt từng đội vào ô.' }
];

var BracketUI = {
  drafts: {},    // eventId -> { draft, entriesKey, format }
  lists: {},     // eventId -> { open, text, parsed, choices } while the organiser's own group list is being read
  options: {},   // eventId -> { method, groupCount, advancePerGroup, avoidSameClub, knockoutSlots }
  pairing: {},   // eventId -> true while the knockout pairs are being chosen by hand
  notes: {},     // eventId -> why the last draft was dropped
  parts: {},     // eventId -> 'groups' | 'knockout'
  queries: {},   // eventId -> name being searched
  selected: null, // { eventId, pos } or { eventId, teamId } for a team that has no place yet
  dragged: null,
  saving: false,

  html: function(ev) {
    return TourUI.hasBracket(ev.id) ? savedBracketHTML(ev) : drawHTML(ev);
  }
};

function currentEvent() { return TourUI.event(TourUI.state.eventId); }
function boldCount(n, word) { return '<strong>' + n + '</strong> ' + word; }

// ---- Before confirming ----
function drawOptions(ev) {
  var settings = getEventSettings(ev);
  var o = BracketUI.options[ev.id] = BracketUI.options[ev.id] || { method: settings.drawMethod, groupCount: 0, advancePerGroup: settings.advancePerGroup, avoidSameClub: true, knockoutSlots: settings.knockoutSlots };
  var n = getConfirmedTeamsForDraw(ev.id).length;
  if (!validateGroupCount(n, o.groupCount).ok) o.groupCount = suggestGroupCount(n);
  var saved = BracketUI.drafts[ev.id], drawn = saved && saved.draft.groups;
  var sizes = drawn ? drawn.map(function(g) { return g.teamIds.length; }) : groupSizes(n, o.groupCount);
  if (o.knockoutSlots && !checkKnockoutSlots(o.knockoutSlots, sizes).ok) o.knockoutSlots = null;
  if (n > 1) o.advancePerGroup = Math.min(o.advancePerGroup, maxAdvance(sizes));
  o.sizes = sizes;
  return o;
}

// "Đội đi tiếp mỗi bảng", before and after the groups are confirmed.
function advanceSelectHTML(id, sizes, slots) {
  var per = advanceCount(slots, sizes.length), html = '';
  for (var n = sizes.length === 1 ? 2 : 1; n <= maxAdvance(sizes); n++) html += '<option value="' + n + '"' + (n === per ? ' selected' : '') + '>' + n + ' đội</option>';
  return '<div class="form-group"><label class="form-label" for="' + id + '">Đội đi tiếp mỗi bảng</label><select class="form-select" id="' + id + '">' +
    (per ? '' : '<option value="" selected disabled>Theo cặp đã tự chọn</option>') + html + '</select></div>';
}

// One group has always sent 4 teams whatever the event says, so another number is kept as a chosen bracket.
function pickAdvance(per) {
  var o = drawOptions(currentEvent()), single = o.sizes.length === 1;
  if (!single) o.advancePerGroup = per;
  o.knockoutSlots = single ? advanceSlots(1, per) : null;
  refreshTournamentPage();
}

// A draft is only good for the teams, seeds and format it was drawn with.
function currentDraft(ev, teams) {
  var saved = BracketUI.drafts[ev.id];
  if (!saved) return null;
  if (saved.entriesKey === drawEntriesKey(teams) && saved.format === getEventSettings(ev).format) return saved.draft;
  dropDraft(ev.id);
  BracketUI.notes[ev.id] = 'Danh sách đội, hạt giống hoặc thể thức đã đổi sau khi bốc nên bản bốc cũ đã bỏ. Hãy bốc lại.';
  return null;
}

function dropDraft(evId) {
  delete BracketUI.drafts[evId];
  BracketUI.selected = null;
}

function drawTotalText(total, format) {
  return format === 'groups_knockout' ? total.group + ' trận vòng bảng + ' + total.knockout + ' trận loại trực tiếp = ' + total.total + ' trận' : total.total + ' trận';
}

function drawHTML(ev) {
  var settings = getEventSettings(ev);
  var o = drawOptions(ev);
  var teams = getConfirmedTeamsForDraw(ev.id);
  var draft = currentDraft(ev, teams);
  var regs = TourUI.activeRegs(ev.id);
  var waiting = regs.filter(function(r) { return r.status !== 'confirmed'; }).length;
  var single = isDoublesEvent(ev.id) ? regs.filter(function(r) { return r.status === 'confirmed' && !r.player_2_id; }).length : 0;
  var plan = { format: settings.format, teamCount: teams.length, groupCount: o.groupCount, advancePerGroup: o.advancePerGroup, thirdPlace: settings.thirdPlace, knockoutSlots: o.knockoutSlots };
  var check = validateDraw(plan);
  var toTeams = ' <button type="button" class="btn btn-outline" data-action="tab" data-tab="teams">Mở tab Đội</button>';
  var html = groupListHTML(ev, settings) + '<section class="card tour-block"><h2>Cách xếp</h2><p class="tour-meta">' + boldCount(teams.length, 'đội đã xác nhận.') + (waiting ? ' ' + boldCount(waiting, 'đội chưa xác nhận nên không có trong lượt bốc này.') : '') + '</p>';
  if (BracketUI.notes[ev.id]) html += '<p class="hint-box tour-warn">' + esc(BracketUI.notes[ev.id]) + '</p>';
  if (single) html += '<div class="hint-box tour-warn">Còn ' + single + ' VĐV chưa có đôi. Hãy ghép cặp xong rồi bốc thăm.' + toTeams + '</div>';
  else if (!check.ok) {
    html += '<div class="hint-box tour-warn">' + esc(check.reason) + (settings.format === 'groups_knockout' && teams.length > 1
      ? ' Ít đội thì nên đổi thể thức sang Vòng tròn. <button type="button" class="btn btn-outline" data-action="edit-event">Đổi thể thức</button>' : toTeams) + '</div>';
  }
  html += '<fieldset class="draw-methods"><legend class="visually-hidden">Cách xếp đội</legend>' + DRAW_METHOD_OPTIONS.map(function(m) {
    return '<label class="choice"><input type="radio" name="draw-method" value="' + m.value + '" id="draw-method-' + m.value + '"' + (o.method === m.value ? ' checked' : '') + '><span><strong>' + m.name + '</strong><span class="tour-meta">' + m.hint + '</span></span></label>';
  }).join('') + '</fieldset>';
  if (settings.format === 'groups_knockout' && check.ok) {
    html += '<div class="form-row"><div class="form-group"><label class="form-label" for="draw-groups">Số bảng</label><select class="form-select" id="draw-groups">';
    var suggested = suggestGroupCount(teams.length);
    for (var c = 1; c <= MAX_GROUPS; c++) {
      if (validateGroupCount(teams.length, c).ok) html += '<option value="' + c + '"' + (c === o.groupCount ? ' selected' : '') + '>' + c + ' bảng: ' + groupSizesText(teams.length, c) + (c === suggested ? ' (gợi ý)' : '') + '</option>';
    }
    html += '</select></div>' + advanceSelectHTML('draw-advance', o.sizes, o.knockoutSlots || defaultKnockoutSlots(o.sizes.length, Object.assign({}, settings, { advancePerGroup: o.advancePerGroup }))) + '</div>';
  }
  if (settings.format !== 'round_robin' && o.method !== 'manual') {
    html += '<label class="draw-check"><input type="checkbox" id="draw-club"' + (o.avoidSameClub ? ' checked' : '') + '> ' + (settings.format === 'knockout' ? 'Tránh 2 đội cùng CLB gặp nhau ở vòng đầu' : 'Tránh 2 đội cùng CLB vào chung bảng') + '</label>';
  }
  if (check.ok) html += '<p id="draw-total">' + esc(drawTotalText(countDrawMatches(plan), settings.format)) + '</p>';
  html += '<button type="button" class="btn ' + (draft ? 'btn-outline' : 'btn-primary') + ' tour-wide" data-action="draw"' + (single || !check.ok ? ' disabled' : '') + '>' +
    (o.method === 'manual' ? (draft ? 'Xếp lại từ đầu' : 'Bắt đầu xếp') : draft ? 'Bốc lại' : 'Bốc thăm') + '</button></section>';
  return html + (draft ? draftHTML(ev, draft, teams, settings, o) : '');
}

function slotHTML(ev, draft, group, index) {
  var pos = { group: group, index: index };
  if (group === null && draft.byes.indexOf(index) >= 0) return '<div class="slot-bye">Miễn vòng 1</div>';
  var teamId = draftList(draft, pos)[index];
  var sel = BracketUI.selected;
  var picked = !!sel && sel.eventId === ev.id && !!sel.pos && sel.pos.group === group && sel.pos.index === index;
  var pot = group !== null && draft.groups[group].pots[index];
  return '<button type="button" class="slot' + (teamId ? '' : ' empty') + '" id="slot-' + (group === null ? 'k' : group) + '-' + index + '" data-action="slot" data-group="' + (group === null ? '' : group) + '" data-index="' + index + '" data-team="' + esc(teamId || '') + '" aria-pressed="' + picked + '"' + (teamId ? ' draggable="true"' : '') + '>' +
    (pot ? '<span class="seed-badge" title="Nhóm hạt giống">' + pot + '</span>' : '') +
    '<span class="slot-name">' + esc(teamId ? getTeamName(teamId) : 'Ô trống') + '</span>' + (teamId ? '<span class="tour-meta">' + esc(teamNote(teamId)) + '</span>' : '') + '</button>';
}

function teamNote(teamId) {
  return getTeamClubs(teamId).filter(function(c, i, all) { return all.indexOf(c) === i; }).concat('Điểm ' + getTeamElo(teamId)).join(' · ');
}

function draftHTML(ev, draft, teams, settings, o) {
  var check = checkDraft(draft, teams);
  var html = '<section class="card tour-block"><div class="tour-block-head"><div><h2>' + (draft.method === 'manual' ? 'Bản tự xếp' : 'Kết quả bốc thăm') + ' <span class="badge badge-orange">Chưa lưu</span>' + (draft.adjusted ? ' <span class="badge badge-blue">Đã chỉnh tay</span>' : '') + '</h2>' +
    (draft.seed ? '<p class="tour-meta">Mã bốc thăm: <strong>' + esc(draft.seed) + '</strong></p>' : '') + '</div>' +
    '<div class="tour-actions">' + (check.ok ? '<button type="button" class="btn btn-outline" data-action="draw-show">Trình chiếu</button>' : '') +
    '<button type="button" class="btn btn-primary" data-action="confirm-draw"' + (check.ok ? '' : ' disabled') + '>Chốt và tạo trận đấu</button></div></div>' +
    '<p class="hint-box">' + (draft.method === 'manual' ? 'Chạm một đội ở mục "Chưa xếp" rồi chạm ô muốn đặt. Chạm hai đội đã xếp để đổi chỗ.' : 'Muốn đổi chỗ: chạm một đội, rồi chạm đội kia.') + '</p>';
  if (check.missing.length) {
    html += '<div class="unplaced"><h3>Còn ' + check.missing.length + ' đội chưa xếp</h3><div>' + check.missing.map(function(id) {
      var picked = !!BracketUI.selected && BracketUI.selected.teamId === id;
      return '<button type="button" class="tour-chip" data-action="pick-team" data-id="' + esc(id) + '" aria-pressed="' + picked + '" draggable="true">' + esc(getTeamName(id)) + '</button>';
    }).join('') + '</div></div>';
  }
  var conflicts = listClubConflicts(draft, teams);
  if (conflicts.length) {
    html += '<div class="hint-box tour-warn">Đội cùng CLB gặp nhau sớm:<ul>' + conflicts.map(function(c) { return '<li>' + esc(c.where + ': ' + c.club + ' (' + c.teamIds.length + ' đội)') + '</li>'; }).join('') + '</ul></div>';
  }
  if (draft.slots) {
    html += '<div class="draft-grid">';
    for (var i = 0; i < draft.slots.length; i += 2) {
      html += '<div class="draft-pair"><h3>Cặp ' + (i / 2 + 1) + '</h3>' + slotHTML(ev, draft, null, i) + slotHTML(ev, draft, null, i + 1) + '</div>';
    }
    return html + '</div></section>';
  }
  html += '<div class="draft-grid">' + draft.groups.map(function(g, gi) {
    return '<div class="group-card"><h3>' + esc(g.name + (g.court ? ' · Sân ' + g.court : '')) + '</h3>' + g.teamIds.map(function(_, index) { return slotHTML(ev, draft, gi, index); }).join('') + '</div>';
  }).join('') + '</div>';
  if (settings.format === 'groups_knockout') {
    html += '<h3>Vòng loại sau vòng bảng (dự kiến)</h3>' + knockoutPreviewHTML(ev, draft.groups.map(function(g) { return g.teamIds.length; }), Object.assign({}, settings, { advancePerGroup: o.advancePerGroup, knockoutSlots: o.knockoutSlots }), true);
  }
  return html + '</section>';
}

// ---- The organiser's own group list ----
var GROUP_LIST_SAMPLE = 'Bảng,Sân,VĐV 1,VĐV 2\r\nA,3,Nguyễn An,Trần Bình\r\nA,3,Lê Cúc,Phạm Dung\r\nB,4,Võ Em,Đỗ Giang\r\nB,4,Bùi Hà,Hồ Khoa\r\n';

function groupListState(evId) { return BracketUI.lists[evId] = BracketUI.lists[evId] || { open: false, text: '', parsed: null, choices: {} }; }

// What the list means for this event right now: rows to show, and the reasons it cannot be used yet.
function groupListPlan(ev) {
  var list = groupListState(ev.id), parsed = list.parsed, settings = getEventSettings(ev);
  var regs = TourUI.activeRegs(ev.id).map(function(r) {
    return { id: r.id, confirmed: r.status === 'confirmed', names: [r.player_1_id, r.player_2_id].filter(Boolean).map(getPlayerNameById) };
  });
  var match = matchGroupList(parsed.groups, regs), taken = {}, blocks = parsed.problems.slice(), fresh = [];
  var resolve = pairMemberResolver(players, registrations, ev.id);
  var rows = parsed.groups.map(function(g, gi) {
    return { group: g, teams: g.teams.map(function(t, ti) {
      var chosen = !match.teamIds[gi][ti] && list.choices[t.code];
      if (chosen && match.leftover.indexOf(chosen) >= 0 && !taken[chosen]) taken[chosen] = true; else chosen = null;
      var row = { code: t.code, names: t.names, regId: match.teamIds[gi][ti] || chosen, chosen: chosen };
      if (!row.regId) { row.members = t.names.map(resolve); fresh.push(row); }
      return row;
    }) };
  });
  var leftover = match.leftover.filter(function(id) { return !taken[id]; });
  var used = rows.reduce(function(all, r) { return all.concat(r.teams.map(function(t) { return t.regId; })); }, []);
  var waiting = regs.filter(function(r) { return used.indexOf(r.id) >= 0 && !r.confirmed; });
  leftover = leftover.filter(function(id) { return regs.some(function(r) { return r.id === id && r.confirmed; }); });
  if (waiting.length) blocks.push('Đội chưa xác nhận: ' + waiting.map(function(r) { return getTeamName(r.id); }).join(', ') + '. Hãy xác nhận ở tab Đội trước.');
  if (leftover.length) {
    blocks.push('Đội đã xác nhận nhưng không có trong bản chia: ' + leftover.map(getTeamName).join(', ') + '. ' +
      (fresh.length ? 'Nếu chỉ là viết tên khác, hãy chọn đúng đội ở bên dưới.' : 'Hãy thêm vào bản chia, hoặc bỏ đội ở tab Đội.'));
  }
  if (!parsed.problems.length) {
    var count = rows.reduce(function(sum, r) { return sum + r.teams.length; }, 0);
    var check = settings.format === 'round_robin' && rows.length > 1 ? { ok: false, reason: 'Nội dung này đang là Vòng tròn nên chỉ có một bảng. Hãy sửa thể thức sang Chia bảng + loại trực tiếp.' }
      : validateDraw({ format: settings.format, teamCount: count, groupCount: rows.length, advancePerGroup: drawOptions(ev).advancePerGroup });
    if (!check.ok) blocks.push(check.reason);
  }
  return { rows: rows, fresh: fresh, blocks: blocks, options: match.leftover };
}

function groupListHTML(ev, settings) {
  if (settings.format === 'knockout') return '';
  var list = groupListState(ev.id);
  var html = '<section class="card tour-block" id="group-list"><div class="tour-block-head"><div><h2>Đã chia bảng sẵn?</h2><p class="tour-meta">Đưa bản chia của bạn vào, trang tự đặt đội vào đúng bảng.</p></div>' +
    '<button type="button" class="btn btn-outline" data-action="list-open" aria-expanded="' + list.open + '">' + (list.open ? 'Đóng' : 'Tải bản chia của tôi') + '</button></div>';
  if (!list.open) return html + '</section>';
  html += '<div class="bracket-tools"><label class="btn btn-outline imp-file-btn"><input type="file" id="list-file" class="visually-hidden" accept=".xlsx,.csv,.txt">Chọn tệp Excel, CSV</label>' +
    '<a class="btn btn-outline" download="mau-chia-bang.csv" href="data:text/csv;charset=utf-8,%EF%BB%BF' + encodeURIComponent(GROUP_LIST_SAMPLE) + '">Tải tệp mẫu</a></div>' +
    '<div class="form-group"><label class="form-label" for="list-text">Hoặc dán chữ vào đây</label>' +
    '<textarea class="form-textarea" id="list-text" rows="8" placeholder="BẢNG A - Sân 3&#10;A1 Nguyễn An - Trần Bình&#10;A2 Lê Cúc - Phạm Dung">' + esc(list.text) + '</textarea>' +
    '<p class="tour-meta">Chỉ có hình? Mở hình trên điện thoại, nhấn giữ vào chữ, chọn sao chép rồi dán vào đây.</p></div>' +
    '<button type="button" class="btn btn-outline tour-wide" data-action="list-read">Đọc bản chia</button>';
  if (!list.parsed) return html + '</section>';
  var plan = groupListPlan(ev), teamCount = plan.rows.reduce(function(sum, r) { return sum + r.teams.length; }, 0);
  if (teamCount) {
    html += '<h3 class="list-summary">Đọc được ' + plan.rows.length + ' bảng · ' + teamCount + ' đội' + (plan.fresh.length ? ' · ' + plan.fresh.length + ' đội mới sẽ được thêm' : '') + '</h3>';
  }
  if (plan.blocks.length) html += '<div class="hint-box tour-warn" role="alert">Cần sửa trước khi dùng:<ul>' + plan.blocks.map(function(b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul></div>';
  if (list.parsed.notes.length) html += '<p class="hint-box">' + esc(list.parsed.notes.join(' ')) + '</p>';
  if (list.parsed.ignored.length) html += '<p class="tour-meta">Dòng bỏ qua: ' + esc(list.parsed.ignored.join(' · ')) + '</p>';
  if (!teamCount) return html + '</section>';
  html += '<div class="draft-grid">' + plan.rows.map(function(r) {
    return '<div class="group-card"><h3>' + esc('Bảng ' + r.group.letter + (r.group.court ? ' · Sân ' + r.group.court : '')) + '</h3><ul class="list-teams">' + r.teams.map(function(t) {
      return '<li><strong>' + esc(t.code) + '</strong> ' + esc(t.names.join(' - ')) + listTeamNoteHTML(t, plan) + '</li>';
    }).join('') + '</ul></div>';
  }).join('') + '</div>';
  return html + '<button type="button" class="btn btn-primary tour-wide" data-action="list-use"' + (plan.blocks.length || list.stale ? ' disabled' : '') + '>Dùng bản chia này</button></section>';
}

function listTeamNoteHTML(team, plan) {
  if (team.regId && !team.chosen) return '';
  var known = (team.members || []).filter(function(m) { return m.id; }).map(function(m) { return m.name; });
  var note = team.chosen ? '' : '<span class="tour-meta">Đội mới' + (known.length ? ' · dùng lại VĐV đã có: ' + esc(known.join(', ')) : '') + '</span>';
  if (!plan.options.length) return note;
  return note + '<select class="form-select" data-list-team="' + esc(team.code) + '" aria-label="' + esc(team.code + ' là đội nào') + '"><option value="">Thêm đội mới</option>' + plan.options.map(function(id) {
    return '<option value="' + esc(id) + '"' + (id === team.chosen ? ' selected' : '') + '>Là đội ' + esc(getTeamName(id)) + '</option>';
  }).join('') + '</select>';
}

function readGroupList(ev, table) {
  var list = groupListState(ev.id);
  list.parsed = parseGroupList(table, isDoublesEvent(ev.id));
  list.choices = {};
  list.stale = false;
  refreshTournamentPage();
  TourUI.say(list.parsed.groups.length ? 'Đã đọc ' + list.parsed.groups.length + ' bảng.' : list.parsed.problems[0]);
}

async function readGroupListFile(input) {
  var ev = currentEvent(), file = input.files && input.files[0];
  if (!file) return;
  try {
    // Plain text keeps its lines: it is not always a comma-separated table.
    var table = /\.txt$/i.test(file.name) ? textTable(await file.text()) : await readPlayerFile(file);
    groupListState(ev.id).text = table.map(function(row) { return row.join('\t').replace(/\t+$/, ''); }).join('\n');
    readGroupList(ev, table);
  } catch (e) { showToastError('Không đọc được tệp: ' + e.message); }
}

function textTable(text) { return text.split(/\r\n|\r|\n/).map(function(line) { return line.split('\t'); }); }

// Adds the teams that are not registered yet, then opens the list as a draft. Matches are only made by "Chốt".
async function useGroupList() {
  var ev = currentEvent(), plan = groupListPlan(ev);
  if (BracketUI.saving || plan.blocks.length || !mayReplaceDraft(ev.id)) return;
  if (plan.fresh.length && !confirm('Thêm ' + plan.fresh.length + ' đội mới vào ' + ev.name + '?\nĐội mới được xác nhận luôn, ghi là chưa thanh toán.')) return;
  BracketUI.saving = true;
  showLoading(true);
  try {
    if (plan.fresh.length) {
      var batch = _fsdb.batch(), now = new Date().toISOString();
      var gender = { mens_doubles: 'male', mens_singles: 'male', womens_doubles: 'female', womens_singles: 'female' }[ev.event_type] || '';
      plan.fresh.forEach(function(t) {
        var ids = t.members.map(function(m) {
          if (m.id) return m.id;
          var id = newDocId('players');
          batch.set(_fsdb.collection('players').doc(id), { full_name: m.name, gender: gender, amz_rating: ev.rating_max || ev.rating_min || null, club: '', elo_score: 1000, source: 'group_list', created_at: now });
          return id;
        });
        t.regId = newDocId('registrations');
        batch.set(_fsdb.collection('registrations').doc(t.regId), { event_id: ev.id, player_1_id: ids[0], player_2_id: ids[1] || null, status: 'confirmed', payment_status: 'pending', checkin_status: 'pending', seed_number: null, source: 'group_list', created_at: now });
      });
      await batch.commit();
      await loadAll();
    }
    var settings = getEventSettings(ev), o = drawOptions(ev);
    dropDraft(ev.id);
    delete BracketUI.notes[ev.id];
    Object.assign(o, { method: 'manual', groupCount: plan.rows.length });
    BracketUI.drafts[ev.id] = {
      draft: {
        format: settings.format, method: 'manual', seed: null, adjusted: false, slots: null, byes: [],
        groups: plan.rows.map(function(r, i) { return { name: 'Bảng ' + r.group.letter, order: i + 1, teamIds: r.teams.map(function(t) { return t.regId; }), pots: [], court: r.group.court }; })
      },
      entriesKey: drawEntriesKey(getConfirmedTeamsForDraw(ev.id)), format: settings.format
    };
    delete BracketUI.lists[ev.id];
    refreshTournamentPage();
    toast('Đã đặt đội vào ' + plan.rows.length + ' bảng. Xem lại rồi bấm "Chốt và tạo trận đấu"');
  } catch (e) {
    showToastError('Chưa dùng được bản chia: ' + e.message);
  } finally {
    BracketUI.saving = false;
    showLoading(false);
  }
}

// Hand-made changes are lost by drawing again, so ask first.
function mayReplaceDraft(evId) {
  var saved = BracketUI.drafts[evId];
  var placed = saved && saved.draft.method === 'manual' && (saved.draft.slots || saved.draft.groups.reduce(function(all, g) { return all.concat(g.teamIds); }, [])).some(Boolean);
  return !saved || !(saved.draft.adjusted || placed) || confirm('Bản đang xếp có chỗ bạn đã chỉnh tay và chưa lưu. Bỏ bản này?');
}

function drawTeams() {
  var ev = currentEvent();
  var o = drawOptions(ev), settings = getEventSettings(ev), teams = getConfirmedTeamsForDraw(ev.id);
  if (!mayReplaceDraft(ev.id)) return;
  dropDraft(ev.id);
  delete BracketUI.notes[ev.id];
  var plan = planDraw({ format: settings.format, teams: teams, groupCount: o.groupCount, seed: newDrawSeed(), method: o.method, avoidSameClub: o.avoidSameClub, advancePerGroup: o.advancePerGroup });
  if (plan.ok) BracketUI.drafts[ev.id] = { draft: plan.draft, entriesKey: drawEntriesKey(teams), format: settings.format };
  else showToastError(plan.reason);
  refreshTournamentPage();
  if (plan.ok) TourUI.say(o.method === 'manual' ? 'Đã mở các ô trống để xếp.' : 'Đã bốc thăm xong, chưa lưu.');
}

function changeDrawOption(change) {
  var ev = currentEvent();
  if (mayReplaceDraft(ev.id)) { change(drawOptions(ev)); dropDraft(ev.id); }
  refreshTournamentPage();
}

// Moves `from` (a place, or a team without a place) to the place `to`.
function moveTeam(from, to) {
  var saved = BracketUI.drafts[from.eventId];
  var name = getTeamName(from.teamId || draftList(saved.draft, from.pos)[from.pos.index]);
  var other = draftList(saved.draft, to)[to.index];
  saved.draft = from.teamId ? placeDrawTeam(saved.draft, from.teamId, to) : swapDrawTeams(saved.draft, from.pos, to);
  BracketUI.selected = null;
  refreshTournamentPage();
  TourUI.say(other && !from.teamId ? 'Đã đổi chỗ ' + name + ' và ' + getTeamName(other) + '.' : 'Đã xếp ' + name + '.');
}

function slotPos(data) { return { group: data.group === '' ? null : Number(data.group), index: Number(data.index) }; }

function tapSlot(data) {
  var evId = TourUI.state.eventId, pos = slotPos(data), sel = BracketUI.selected;
  if (sel && sel.eventId !== evId) sel = null;
  if (sel && !(sel.pos && sel.pos.group === pos.group && sel.pos.index === pos.index)) { moveTeam(sel, pos); return; }
  if (!sel && !data.team) { TourUI.say('Ô trống. Hãy chọn một đội trước.'); return; }
  BracketUI.selected = sel ? null : { eventId: evId, pos: pos };
  refreshTournamentPage();
  TourUI.say(sel ? 'Đã bỏ chọn.' : 'Đã chọn ' + getTeamName(data.team) + '. Hãy chọn chỗ muốn đổi.');
}

function clearSelection() {
  BracketUI.selected = null;
  refreshTournamentPage();
  TourUI.say('Đã bỏ chọn.');
}

async function confirmDraw() {
  var ev = currentEvent();
  if (BracketUI.saving || TourUI.hasBracket(ev.id)) return;
  var teams = getConfirmedTeamsForDraw(ev.id), settings = getEventSettings(ev);
  var draft = currentDraft(ev, teams);
  if (!draft) { refreshTournamentPage(); return; }
  var check = checkDraft(draft, teams);
  if (!check.ok) { showToastError(check.reason); return; }
  var save = buildDrawSave(draft, { eventId: ev.id, revision: bracketRevision(ev) + 1, thirdPlace: settings.thirdPlace, advancePerGroup: drawOptions(ev).advancePerGroup, knockoutSlots: drawOptions(ev).knockoutSlots, newId: newDocId });
  if (!confirm((save.groups.length ? 'Chốt ' + save.groups.length + ' bảng' : 'Chốt sơ đồ loại trực tiếp') + ' và tạo ' + save.matches.length + ' trận?' + (draft.seed ? '\nMã bốc thăm: ' + draft.seed : ''))) return;
  BracketUI.saving = true;
  showLoading(true);
  try {
    await commitDraw(ev.id, save, drawEntriesKey(teams), settings);
    groups = groups.concat(save.groups.map(savedDoc));
    matches = matches.concat(save.matches.map(savedDoc));
    Object.assign(ev, save.eventUpdate);
    dropDraft(ev.id);
    delete BracketUI.parts[ev.id];
    refreshTournamentPage();
    toast('Đã chốt và tạo ' + save.matches.length + ' trận');
  } catch (e) {
    if (e.drawReason === 'changed') { dropDraft(ev.id); await reloadAfterRemoteChange(); }
    else showToastError('Lỗi khi lưu sơ đồ (chưa có gì được lưu): ' + e.message);
  } finally {
    BracketUI.saving = false;
    showLoading(false);
  }
}

// ---- After confirming ----
function savedBracketHTML(ev) {
  var settings = getEventSettings(ev);
  var evMatches = matches.filter(function(m) { return m.event_id === ev.id; });
  var evGroups = savedGroups(ev.id);
  var knockout = evMatches.filter(function(m) { return m.round_type !== 'group'; });
  var part = !evGroups.length ? 'knockout' : settings.format === 'round_robin' ? 'groups' : BracketUI.parts[ev.id] || (knockout.length ? 'knockout' : 'groups');
  var notes = [ev.draw_method === 'manual' ? 'Xếp tay' : '', ev.draw_seed ? 'Mã bốc thăm: ' + ev.draw_seed : '', ev.draw_adjusted ? 'Đã chỉnh tay' : ''].filter(Boolean).join(' · ');
  var view = part === 'groups' ? evGroups.map(function(g, gi) { return groupCardHTML(g, evMatches, advancingRanks(settings, gi, evGroups.length)); }).join('') : knockoutHTML(ev, isSearchHit, true);
  var query = BracketUI.queries[ev.id] || '';
  var html = '<section class="card tour-block"><div class="tour-block-head"><div><h2>Sơ đồ đã chốt</h2><p class="tour-meta">' + esc(notes ? notes + '. ' : '') + 'Chạm trận "Sẵn sàng" để nhập điểm.</p></div>' +
    '<div class="tour-actions">' + (evGroups.length ? '<button type="button" class="btn btn-outline" data-action="draw-show">Trình chiếu</button>' : '') +
    '<button type="button" class="btn btn-outline" data-action="public-open">Cho VĐV xem</button><button type="button" class="btn btn-outline tour-danger" data-action="reset-draw">Chia lại từ đầu</button></div></div>' +
    (eventWaitingForKnockout([ev.id]) ? knockoutHintHTML(ev, 'Vòng bảng đã xong.') : '') +
    '<div class="bracket-tools">' + (evGroups.length && settings.format !== 'round_robin' ? '<div class="tour-events" role="group" aria-label="Phần của sơ đồ">' + [['groups', 'Vòng bảng'], ['knockout', 'Vòng loại trực tiếp']].map(function(p) {
      return '<button type="button" class="tour-chip" data-action="part" data-part="' + p[0] + '" aria-pressed="' + (p[0] === part) + '">' + p[1] + '</button>';
    }).join('') + '</div>' : '') +
    '<div class="bracket-search"><label class="visually-hidden" for="bracket-search">Tìm tên VĐV trong sơ đồ</label><input class="form-input" id="bracket-search" type="search" autocomplete="off" placeholder="Tìm tên VĐV" value="' + esc(query) + '"><span id="bracket-found" role="status">' + foundText(query, view.split(' is-hit"').length - 1) + '</span></div></div></section>';
  return html + '<div id="bracket-view">' + view + '</div>';
}

function groupMatches(group, evMatches) {
  return evMatches.filter(function(m) { return m.group_id === group.id; }).sort(function(a, b) { return (a.match_number || 0) - (b.match_number || 0); });
}

function groupTeamIds(group, evMatches) {
  var ids = Array.isArray(group.team_ids) && group.team_ids.length ? group.team_ids : groupMatches(group, evMatches).reduce(function(all, m) { return all.concat(m.team_a_id, m.team_b_id); }, []);
  return ids.filter(function(id, i) { return id && ids.indexOf(id) === i; });
}

function groupTableHTML(group, evMatches, advancing, showElo) {
  var list = groupMatches(group, evMatches);
  var ids = groupTeamIds(group, evMatches);
  var started = list.some(function(m) { return matchState(m) === 'done'; });
  return '<table class="group-table"><thead><tr><th>Hạng</th><th>Đội</th><th><abbr title="Thắng – Thua">T–B</abbr></th><th>Hiệu số</th>' + (showElo ? '<th>Phong độ TB</th>' : '') + '</tr></thead><tbody>' +
    calcGroupStandings(ids.map(function(id) { return { id: id }; }), list, withdrawnTeams(group.event_id)).map(function(s, i) {
      var goes = started && !s.out && advancing.indexOf(i + 1) >= 0, diff = s.ptsFor - s.ptsAgainst;
      return '<tr data-id="' + esc(s.regId) + '"' + (goes ? ' class="advancing"' : '') + '><td>' + (s.out ? '–' : i + 1) + '</td><td>' + esc(getTeamName(s.regId)) + (goes ? ' <span class="badge badge-green">Đi tiếp</span>' : '') + (s.out ? ' <span class="badge badge-red">' + INCIDENT_LABELS[s.out] + '</span>' : '') + '</td><td>' + (s.out ? '–' : s.wins + '–' + s.losses) + '</td><td>' + (s.out ? '–' : (diff > 0 ? '+' : '') + diff) + '</td>' +
        (showElo ? '<td>' + getTeamElo(s.regId) + '</td>' : '') + '</tr>';
    }).join('') + '</tbody></table>' + (mixedGames(list) ? '<p class="tour-meta">Bảng này có trận 1 game và trận nhiều game nên hiệu số giữa các đội không còn ngang nhau. Nên đánh cùng một kiểu trong một bảng.</p>' : '');
}

function mixedGames(list) {
  var done = list.filter(function(m) { return matchState(m) === 'done' && !m.incident; }), long = done.filter(function(m) { return matchGames(m).length; });
  return long.length > 0 && long.length < done.length;
}

function groupCardHTML(group, evMatches, advancing) {
  return '<section class="card group-card"><h3>' + esc(group.name) + '</h3>' + groupRefereeHTML(group) + groupTableHTML(group, evMatches, advancing) +
    '<div class="match-grid">' + groupMatches(group, evMatches).map(function(m) { return matchCardHTML(m, isSearchHit(m)); }).join('') + '</div></section>';
}

// Every round gets as many cells as a full tree would have, so byes leave a gap and the lines still meet.
// pairHTML (when given) draws every pair of the first round, byes included.
function treeHTML(tree, cardHTML, teamName, pairHTML) {
  return '<div class="bk-scroll" tabindex="0" role="group" aria-label="Sơ đồ loại trực tiếp, cuộn ngang để xem hết"><div class="bk">' + tree.columns.map(function(col, c) {
    return '<div class="bk-col"><h3 class="bk-title">' + esc(roundLabelVi(col.roundType)) + '</h3><div class="bk-cells">' + col.cells.map(function(cell, i) {
      if (pairHTML && c === 0) return '<div class="bk-cell">' + pairHTML(cell, i) + '</div>';
      if (cell) return '<div class="bk-cell">' + cardHTML(cell) + '</div>';
      var byeTeam = c === 0 ? byeTeamId(tree, i) : null;
      return '<div class="bk-cell empty"><div class="slot-bye">' + (byeTeam ? '<strong>' + esc(teamName(byeTeam)) + '</strong><span class="tour-meta">Miễn vòng 1, vào thẳng ' + esc(roundLabelVi(tree.columns[1].roundType)) + '</span>' : 'Miễn vòng 1') + '</div></div>';
    }).join('') + '</div></div>';
  }).join('') + '</div></div>' + (tree.thirdPlace ? '<div class="bk-third"><h3>' + esc(roundLabelVi('third_place')) + '</h3>' + cardHTML(tree.thirdPlace) + '</div>' : '');
}

// Before the groups are finished: the same tree with "Nhất bảng A" instead of team names.
// sizes: number of teams in each group. editable: the pairs of the first round can be chosen here.
function knockoutPreviewHTML(ev, sizes, settings, editable) {
  function line(name, from) { return '<span class="mcard-team' + (name ? '' : ' waiting') + '"><span class="mcard-name">' + esc(name || from) + '</span></span>'; }
  var editing = editable && !!BracketUI.pairing[ev.id];
  var slots = settings.knockoutSlots || defaultKnockoutSlots(sizes.length, settings);
  var options = editing ? knockoutSourceOptions(slots, sizes) : [];
  function pickHTML(index, matchName) {
    return '<select class="form-select" id="kslot-' + index + '" data-kslot="' + index + '" aria-label="' + esc('Đội thứ ' + (index % 2 + 1) + ' của ' + matchName) + '">' + options.map(function(group) {
      return '<optgroup label="' + (group.rank === 1 ? 'Nhất bảng' : group.rank === 2 ? 'Nhì bảng' : 'Hạng ' + group.rank) + '">' + group.sources.map(function(source) {
        return '<option value="' + source + '"' + (source === slots[index] ? ' selected' : '') + '>' + esc(knockoutSourceLabel(source)) + '</option>';
      }).join('') + '</optgroup>';
    }).join('') + '<option value=""' + (slots[index] ? '' : ' selected') + '>Không có đội</option></select>';
  }
  function pairHTML(cell, i) {
    var name = cell ? cell.code : 'Cặp ' + (i + 1);
    return '<div class="mcard"><span class="mcard-top"><span>' + esc(name) + '</span>' + (cell ? '' : '<span>Được miễn</span>') + '</span>' + pickHTML(2 * i, name) + pickHTML(2 * i + 1, name) + '</div>';
  }
  return '<div class="ko-preview">' + (editable ? knockoutToolsHTML(slots, sizes, settings, editing, TourUI.hasBracket(ev.id)) : '') +
    treeHTML(knockoutTree(previewGroupKnockout(sizes.length, settings)), function(cell) {
      return '<div class="mcard"><span class="mcard-top">' + esc(cell.code) + '</span>' + line(cell.match.team_a_id, cell.fromA) + line(cell.match.team_b_id, cell.fromB) + '</div>';
    }, function(label) { return label; }, editing ? pairHTML : null) + '</div>';
}

function knockoutToolsHTML(slots, sizes, settings, editing, saved) {
  var custom = !!settings.knockoutSlots, teamCount = sizes.reduce(function(sum, n) { return sum + n; }, 0);
  var html = '<div class="ko-tools">' + (saved ? advanceSelectHTML('ko-advance', sizes, slots) : '');
  if (editing) {
    html += '<div class="form-group"><label class="form-label" for="ko-size">Số đội vào vòng loại</label><select class="form-select" id="ko-size"><option value="">Theo mặc định (' + defaultKnockoutSlots(sizes.length, Object.assign({}, settings, { knockoutSlots: null })).filter(Boolean).length + ' đội)</option>';
    for (var size = 2; size <= Math.min(teamCount, 64); size *= 2) html += '<option value="' + size + '"' + (custom && size === slots.length ? ' selected' : '') + '>Khung ' + size + ' đội</option>';
    html += '</select></div>';
  }
  html += '<button type="button" class="btn btn-outline" data-action="edit-pairs">' + (editing ? 'Xong' : 'Tự chọn cặp đấu') + '</button></div>';
  if (editing) html += '<p class="hint-box">Chọn đội cho từng ô ở cột đầu. Đội đang ở ô khác sẽ đổi chỗ với ô này. Mỗi trận 2 đội, đội thắng đi tiếp.</p>';
  var notes = pairingNotes(slots, sizes);
  return html + (custom && notes.length ? '<div class="hint-box tour-warn">' + notes.map(function(n) { return '<p>' + esc(n) + '</p>'; }).join('') + '</div>' : '');
}

// Allowed, but worth a second look.
function pairingNotes(slots, sizes) {
  var notes = [], left = sizes.map(function(_, g) { return 'r1g' + g; }).filter(function(s) { return slots.indexOf(s) < 0; });
  if (left.length && !slots.some(function(s) { return /^r1b/.test(s); })) notes.push('Chưa có trong sơ đồ: ' + left.map(knockoutSourceLabel).join(', ') + '.');
  for (var i = 0; i < slots.length; i += 2) {
    var a = parseKnockoutSource(slots[i]), b = parseKnockoutSource(slots[i + 1]);
    if (sizes.length > 1 && a && b && a.group !== null && a.group === b.group) notes.push(knockoutSourceLabel(slots[i]) + ' gặp lại đội cùng bảng ngay trận đầu.');
  }
  return notes;
}

function savedGroups(evId) { return groups.filter(function(g) { return g.event_id === evId; }).sort(function(a, b) { return a.group_order - b.group_order; }); }
function savedGroupSizes(evId) { return savedGroups(evId).map(function(g) { return groupTeamIds(g, matches).length; }); }

// The pairs as they stand now: in the draft before confirming, on the event afterwards.
function pairingState(ev) {
  var settings = getEventSettings(ev);
  if (TourUI.hasBracket(ev.id)) return { saved: true, sizes: savedGroupSizes(ev.id), settings: settings };
  var o = drawOptions(ev), draft = currentDraft(ev, getConfirmedTeamsForDraw(ev.id));
  return draft && draft.groups && { saved: false, sizes: draft.groups.map(function(g) { return g.teamIds.length; }), settings: Object.assign({}, settings, { advancePerGroup: o.advancePerGroup, knockoutSlots: o.knockoutSlots }) };
}

function pickKnockoutTeam(index, source) {
  var state = pairingState(currentEvent());
  if (!state) return;
  var slots = state.settings.knockoutSlots || defaultKnockoutSlots(state.sizes.length, state.settings);
  setKnockoutSlots(state, changeKnockoutSlot(slots, index, source));
}

function resizeKnockout(size) {
  var state = pairingState(currentEvent());
  if (state) setKnockoutSlots(state, size ? suggestKnockoutSlots(state.sizes, size) : null);
}

async function setKnockoutSlots(state, slots) {
  var ev = currentEvent(), check = slots ? checkKnockoutSlots(slots, state.sizes) : { ok: true };
  if (!check.ok || BracketUI.saving) {
    if (!check.ok) showToastError(check.reason);
    refreshTournamentPage();
    return;
  }
  if (!state.saved) { drawOptions(ev).knockoutSlots = slots; refreshTournamentPage(); return; }
  BracketUI.saving = true;
  showLoading(true);
  try {
    await commitKnockoutSlots(ev.id, slots, { revision: bracketRevision(ev), slots: state.settings.knockoutSlots });
    ev.knockout_slots = slots;
    if (BracketUI.options[ev.id]) BracketUI.options[ev.id].knockoutSlots = slots;
    toast('Đã lưu cặp đấu');
  } catch (e) {
    if (e.drawReason === 'changed') await reloadAfterRemoteChange();
    else showToastError('Chưa lưu được cặp đấu: ' + e.message);
  } finally {
    BracketUI.saving = false;
    showLoading(false);
    refreshTournamentPage();
  }
}

// The knockout of an event as one card, for every tab that shows it: real matches, or the expected tree until they exist.
function knockoutHTML(ev, isHit, editable) {
  var settings = getEventSettings(ev);
  if (settings.format === 'round_robin') return '';
  var list = matches.filter(function(m) { return m.event_id === ev.id && m.round_type !== 'group'; });
  if (list.length) {
    return '<section class="card tour-block"><h2>Sơ đồ nhánh</h2>' + treeHTML(knockoutTree(list), function(cell) { return matchCardHTML(cell.match, !!isHit && isHit(cell.match), cell); }, getTeamName) + '</section>';
  }
  var sizes = savedGroupSizes(ev.id);
  return !sizes.length ? '' : '<section class="card tour-block"><h2>Sơ đồ nhánh (dự kiến)</h2><p class="tour-meta">Tên đội được điền khi mọi trận vòng bảng đã xong và bạn bấm "Tạo vòng loại trực tiếp".</p>' + knockoutPreviewHTML(ev, sizes, settings, editable) + '</section>';
}

function isSearchHit(match) { return matchHit(match, BracketUI.queries[match.event_id]); }

function searchBracket(text) {
  BracketUI.queries[TourUI.state.eventId] = text;
  var hits = 0;
  document.querySelectorAll('#bracket-view .mcard').forEach(function(card) {
    var hit = isSearchHit(matches.find(function(m) { return m.id === card.dataset.id; }));
    card.classList.toggle('is-hit', hit);
    if (hit && ++hits === 1) card.scrollIntoView({ block: 'nearest', inline: 'center' });
  });
  document.getElementById('bracket-found').textContent = foundText(text, hits);
}

function foundText(query, hits) {
  return !foldVietnamese(query) ? '' : hits ? 'Tìm thấy ' + hits + ' trận' : 'Không tìm thấy trong phần này';
}

function openScoreModal(matchId) {
  var m = matches.find(function(x) { return x.id === matchId; });
  if (!m || matchState(m) !== 'ready') return;
  var draft = _scoreDrafts[m.id] || { a: '', b: '' };
  document.getElementById('score-body').innerHTML = [['ma-', m.team_a_id, draft.a], ['mb-', m.team_b_id, draft.b]].map(function(side) {
    return '<div class="score-line"><strong>' + esc(getTeamName(side[1])) + '</strong>' + scoreSideHTML(side[0] + m.id, getTeamName(side[1]), side[2]) + '</div>';
  }).join('');
  document.getElementById('score-save').dataset.id = m.id;
  showSaveLabel(m.id);
  openModal('modal-score');
}

async function saveScoreModal(data) {
  var scores = { a: parseInt(document.getElementById('ma-' + data.id).value, 10), b: parseInt(document.getElementById('mb-' + data.id).value, 10) };
  var saved = await submitScore(data.id, scores);
  var m = matches.find(function(x) { return x.id === data.id; });
  if (saved || !m || matchState(m) !== 'ready') closeModal('modal-score');
}

Object.assign(TourUI.actions, {
  'draw': drawTeams,
  'slot': tapSlot,
  'pick-team': function(d) {
    var again = BracketUI.selected && BracketUI.selected.teamId === d.id;
    BracketUI.selected = again ? null : { eventId: TourUI.state.eventId, teamId: d.id };
    refreshTournamentPage();
    TourUI.say(again ? 'Đã bỏ chọn.' : 'Đã chọn ' + getTeamName(d.id) + '. Hãy chọn ô để xếp.');
  },
  'confirm-draw': confirmDraw,
  'list-open': function() { var list = groupListState(TourUI.state.eventId); list.open = !list.open; refreshTournamentPage(); },
  'list-read': function() { readGroupList(currentEvent(), textTable(groupListState(TourUI.state.eventId).text)); },
  'list-use': useGroupList,
  'part': function(d) { BracketUI.parts[TourUI.state.eventId] = d.part; refreshTournamentPage(); },
  'edit-pairs': function() {
    var evId = TourUI.state.eventId;
    BracketUI.pairing[evId] = !BracketUI.pairing[evId];
    refreshTournamentPage();
  },
  'make-knockout': function(d) { delete BracketUI.parts[d.id]; generateKnockout(d.id); },
  'reset-draw': function() { resetBracket(TourUI.state.eventId); },
  'score': function(d) { openScoreModal(d.id); },
  'score-save': saveScoreModal
});

document.addEventListener('change', function(e) {
  var el = e.target;
  if (el.name === 'draw-method') changeDrawOption(function(o) { o.method = el.value; });
  else if (el.id === 'draw-groups') changeDrawOption(function(o) { o.groupCount = Number(el.value); o.knockoutSlots = null; });
  else if (el.id === 'draw-advance') pickAdvance(Number(el.value));
  else if (el.id === 'ko-advance') { var state = pairingState(currentEvent()); if (state) setKnockoutSlots(state, advanceSlots(state.sizes.length, Number(el.value))); }
  else if (el.id === 'list-file') readGroupListFile(el);
  else if (el.dataset.listTeam) { groupListState(TourUI.state.eventId).choices[el.dataset.listTeam] = el.value; refreshTournamentPage(); }
  else if (el.id === 'ko-size') resizeKnockout(Number(el.value));
  else if (el.dataset.kslot) pickKnockoutTeam(Number(el.dataset.kslot), el.value);
  else if (el.id === 'draw-club') drawOptions(currentEvent()).avoidSameClub = el.checked;
});

document.addEventListener('input', function(e) {
  if (e.target.id === 'bracket-search') searchBracket(e.target.value);
  else if (e.target.id === 'list-text') {
    // The list below was read from the old text: it has to be read again before use.
    var list = groupListState(TourUI.state.eventId), use = document.querySelector('[data-action="list-use"]');
    list.text = e.target.value;
    list.stale = true;
    if (use) use.disabled = true;
  }
  else if (e.target.closest('#modal-score') && e.target.classList.contains('score-input')) rememberScoreDraft(e.target);
});

document.addEventListener('keydown', function(e) {
  if (e.key === 'Escape' && BracketUI.selected && !getOpenModal()) clearSelection();
  if (e.key === 'Enter' && e.target.closest('#modal-score .score-input')) document.getElementById('score-save').click();
});

// Dragging does the same as tapping two teams.
document.addEventListener('dragstart', function(e) {
  var el = e.target.closest && e.target.closest('#tour-body [draggable="true"]');
  if (!el) return;
  BracketUI.dragged = Object.assign({ eventId: TourUI.state.eventId }, el.dataset.action === 'slot' ? { pos: slotPos(el.dataset) } : { teamId: el.dataset.id });
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', el.textContent);
});
document.addEventListener('dragover', function(e) {
  if (BracketUI.dragged && e.target.closest('.slot')) e.preventDefault();
});
document.addEventListener('drop', function(e) {
  var slot = e.target.closest('.slot');
  if (!BracketUI.dragged || !slot) return;
  e.preventDefault();
  var from = BracketUI.dragged;
  BracketUI.dragged = null;
  if (BracketUI.drafts[from.eventId]) moveTeam(from, slotPos(slot.dataset));
});
document.addEventListener('dragend', function() { BracketUI.dragged = null; });
