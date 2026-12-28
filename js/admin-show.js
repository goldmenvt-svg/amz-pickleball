// Shows a finished draw on a big screen, one team at a time. It only replays the result: nothing is drawn or saved here.

/* global window, document, setTimeout, clearTimeout, esc, getTeamName, getEventSettings, TourUI, BracketUI, savedGroups, groupTeamIds, matches, tournaments */


// Groups or first-round pairs of the draft on screen, else of the confirmed bracket.
function drawShowSource(ev) {
  var kept = BracketUI.drafts[ev.id], draft = kept && kept.format === getEventSettings(ev).format ? kept.draft : null;
  if (draft && draft.slots) {
    var pairs = [];
    for (var i = 0; i < draft.slots.length; i += 2) pairs.push({ name: 'Cặp ' + (i / 2 + 1), teams: [draft.slots[i], draft.slots[i + 1]] });
    return { seed: draft.seed || '', boxes: pairs };
  }
  if (draft) return { seed: draft.seed || '', boxes: draft.groups.map(function(g) { return { name: g.name, teams: g.teamIds }; }) };
  var list = matches.filter(function(m) { return m.event_id === ev.id; });
  return { seed: ev.draw_seed || '', boxes: savedGroups(ev.id).map(function(g) { return { name: g.name, teams: groupTeamIds(g, list) }; }) };
}

var DrawShow = { steps: [], at: 0, auto: false, timer: null };

// One team to every box in turn, the way lots are drawn.
function drawShowSteps(boxes) {
  var steps = [], longest = Math.max.apply(null, boxes.map(function(b) { return b.teams.length; }).concat(0));
  for (var i = 0; i < longest; i++) boxes.forEach(function(b, box) { if (b.teams[i]) steps.push({ box: box, index: i, name: getTeamName(b.teams[i]), place: b.name }); });
  return steps;
}

function openDrawShow() {
  var ev = TourUI.event(TourUI.state.eventId), source = drawShowSource(ev);
  if (!source.boxes.length) return;
  var tournament = tournaments.find(function(t) { return t.id === ev.tournament_id; });
  var dialog = document.createElement('dialog');
  dialog.id = 'draw-show';
  dialog.setAttribute('aria-labelledby', 'show-title');
  dialog.innerHTML = '<header><div><h2 id="show-title">' + esc(ev.name) + '</h2><p>' + esc(tournament.name) + (source.seed ? '. Mã bốc thăm: ' + esc(source.seed) : '') + '</p></div>' +
    '<button type="button" class="btn btn-outline" data-show="close">Đóng</button></header>' +
    '<div class="show-now" role="status"></div><div class="show-boxes">' + source.boxes.map(function(b) {
      return '<section><h3>' + esc(b.name) + '</h3><ol>' + b.teams.map(function() { return '<li></li>'; }).join('') + '</ol></section>';
    }).join('') + '</div><footer><button type="button" class="btn btn-primary" data-show="next">Đội tiếp theo</button><button type="button" class="btn btn-outline" data-show="auto" aria-pressed="false">Tự chạy</button>' +
    '<button type="button" class="btn btn-outline" data-show="all">Hiện hết</button><button type="button" class="btn btn-outline" data-show="again">Chiếu lại</button></footer>';
  document.body.appendChild(dialog);
  DrawShow.steps = drawShowSteps(source.boxes);
  dialog.addEventListener('click', function(e) {
    var button = e.target.closest('[data-show]');
    if (button) showActions[button.dataset.show]();
  });
  dialog.addEventListener('close', function() {
    clearTimeout(DrawShow.timer);
    DrawShow.auto = false;
    if (document.fullscreenElement) document.exitFullscreen().catch(function() {});
    dialog.remove();
    var back = document.querySelector('[data-action="draw-show"]');
    if (back) back.focus({ preventScroll: true });
  });
  dialog.showModal();
  if (dialog.requestFullscreen) dialog.requestFullscreen().catch(function() {});
  showActions.again();
}

function drawShowTo(at) {
  var dialog = document.getElementById('draw-show'), steps = DrawShow.steps, now = steps[at - 1];
  DrawShow.at = at;
  var lists = dialog.querySelectorAll('.show-boxes ol');
  dialog.querySelectorAll('.show-boxes li').forEach(function(li) { li.textContent = ''; li.className = ''; });
  steps.slice(0, at).forEach(function(s, i) {
    var li = lists[s.box].children[s.index];
    li.textContent = s.name;
    if (i === at - 1) { li.className = 'new'; li.scrollIntoView({ block: 'nearest' }); }
  });
  dialog.querySelector('.show-now').innerHTML = now ? '<strong>' + esc(now.name) + '</strong><span>vào ' + esc(now.place) + '</span>' : '<strong>Sẵn sàng</strong><span>' + steps.length + ' đội</span>';
  var over = at >= steps.length;
  if (over) DrawShow.auto = false;
  dialog.querySelector('[data-show="next"]').disabled = over;
  dialog.querySelector('[data-show="all"]').disabled = over;
  var auto = dialog.querySelector('[data-show="auto"]');
  auto.disabled = over;
  auto.setAttribute('aria-pressed', String(DrawShow.auto));
  auto.textContent = DrawShow.auto ? 'Tạm dừng' : 'Tự chạy';
  clearTimeout(DrawShow.timer);
  if (DrawShow.auto) DrawShow.timer = setTimeout(showActions.next, DrawShow.pace || 2500);
}

var showActions = {
  close: function() { document.getElementById('draw-show').close(); },
  next: function() { if (DrawShow.at < DrawShow.steps.length) drawShowTo(DrawShow.at + 1); },
  auto: function() {
    DrawShow.auto = !DrawShow.auto;
    drawShowTo(DrawShow.at + (DrawShow.auto ? 1 : 0));
  },
  all: function() { DrawShow.auto = false; drawShowTo(DrawShow.steps.length); },
  again: function() { DrawShow.auto = false; drawShowTo(0); document.querySelector('#draw-show [data-show="next"]').focus(); }
};

Object.assign(TourUI.actions, { 'draw-show': openDrawShow });
window.DrawShow = DrawShow;
