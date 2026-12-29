// Winners' ceremony: opens by itself when an event's last deciding match is saved, and puts the names on so-do.html.
// Nobody has to press anything; this page only has to be open on one machine.

/* global window, document, localStorage, setInterval, URL, HonorCard, PublicUI, TourUI, DrawShow, tournaments, events, matches, registrations, players,
   eventHonors, getEventSettings, savedGroups, withdrawnTeams, tournamentDates, isPublicDraw, publicLink, qrSVG, esc, toast, showToastError, openModal, getOpenModal */
/* exported honorsOf */

var HONOR_DAYS = 7; // older tournaments stay quiet: no pop-up and nothing published without being asked

function honorNames(regId) {
  var reg = registrations.find(function(r) { return r.id === regId; }) || {};
  return [reg.player_1_id, reg.player_2_id].filter(Boolean).map(function(id) {
    var p = players.find(function(x) { return x.id === id; });
    return p ? String(p.full_name || p.name).replace(/\s*\(\d+\)$/, '') : '?'; // "(2)" only tells namesakes apart in the list
  });
}

function honorResult(ev) {
  return eventHonors(getEventSettings(ev), matches.filter(function(m) { return m.event_id === ev.id; }), savedGroups(ev.id), withdrawnTeams(ev.id));
}
function honorKey(result) { return result.teams.map(function(t) { return t.rank + ':' + t.teamId; }).join(','); }

// What athletes get to see: event id -> names, ranks and one line of results.
function honorsOf(tId) {
  var out = {};
  events.filter(function(e) { return e.tournament_id === tId; }).forEach(function(ev, order) {
    var result = honorResult(ev);
    if (result) out[ev.id] = { order: order, event: ev.name, joint: result.joint, teams: result.teams.map(function(t) { return { rank: t.rank, names: honorNames(t.teamId), fact: t.fact }; }) };
  });
  return out;
}

var HonorUI = {
  running: {},   // events seen unfinished in this browser
  wanted: {},    // tournament id -> publish even though its date is long past
  seen: {},      // event id -> the result already celebrated on this machine
  eventId: '', key: '', pick: -1, blob: null, url: '', turn: 0, typedAt: 0,

  wants: function(t) {
    var end = Date.parse((t.end_date || t.start_date || t.date || '') + 'T23:59:59');
    return !!this.wanted[t.id] || end > Date.now() - HONOR_DAYS * 86400000;
  },

  tick: function() {
    var ui = this, next = null;
    tournaments.forEach(function(t) {
      events.filter(function(e) { return e.tournament_id === t.id; }).forEach(function(ev) {
        if (!matches.some(function(m) { return m.event_id === ev.id; })) return;
        var result = honorResult(ev);
        if (!result) { ui.running[ev.id] = true; return; }
        if (ui.running[ev.id]) { ui.wanted[t.id] = true; delete ui.running[ev.id]; }
        if (!next && ui.wants(t) && ui.seen[ev.id] !== honorKey(result)) next = ev;
      });
    });
    if (this.isOpen()) { this.refresh(); return; }
    var show = document.getElementById('draw-show');
    if (next && !getOpenModal() && !(show && show.open) && Date.now() - this.typedAt > 4000) this.open(next.id);
  },

  isOpen: function() { return document.getElementById('modal-honor').classList.contains('open'); },

  data: function() {
    var id = this.eventId, ev = events.find(function(e) { return e.id === id; }), t = ev && tournaments.find(function(x) { return x.id === ev.tournament_id; });
    var honor = t && honorsOf(t.id)[id];
    return honor ? { t: t, info: HonorCard.info(honor, t.name, tournamentDates(t)) } : null;
  },

  open: function(evId) {
    this.eventId = evId; this.key = ''; this.pick = -1;
    this.blob = null;
    document.getElementById('honor-picture').removeAttribute('src');
    this.refresh();
    openModal('modal-honor');
  },

  refresh: function() {
    var id = this.eventId, ev = events.find(function(e) { return e.id === id; }), d = this.data();
    if (!d) return;
    this.seen[id] = honorKey(honorResult(ev));
    try { localStorage.setItem('amz_honor_seen', JSON.stringify(this.seen)); } catch (e) { /* private window: it may open again after a reload */ }
    var key = JSON.stringify(d.info);
    if (key !== this.key) { this.key = key; this.pick = Math.min(this.pick, d.info.teams.length - 1); this.draw(d.info); }
    this.link(d.t);
  },

  draw: function(info) {
    var ui = this, turn = ++this.turn, img = document.getElementById('honor-picture'), note = document.getElementById('honor-note'), team = info.teams[this.pick];
    function line(t) { return HonorCard.rankName(t, info.joint) + ': ' + t.names.join(' - '); }
    document.getElementById('honor-title').textContent = 'Vinh danh ' + info.event;
    document.getElementById('honor-picks').innerHTML = [{ i: -1, name: 'Cả nội dung' }].concat(info.teams.map(function(t, i) { return { i: i, name: HonorCard.rankName(t, info.joint), sub: t.names.join(' - ') }; })).map(function(b) {
      return '<button type="button" class="honor-pick" data-action="honor-pick" data-index="' + b.i + '" aria-pressed="' + (b.i === ui.pick) + '"><strong>' + esc(b.name) + '</strong>' + (b.sub ? '<span>' + esc(b.sub) + '</span>' : '') + '</button>';
    }).join('');
    note.textContent = 'Đang làm ảnh…';
    (team ? HonorCard.card(Object.assign({ team: team }, info)) : HonorCard.board(info)).then(function(blob) {
      if (turn !== ui.turn) return;
      if (ui.url) URL.revokeObjectURL(ui.url);
      ui.blob = blob;
      ui.url = img.src = URL.createObjectURL(blob);
      img.alt = team ? line(team) : info.teams.map(line).join('. ');
      note.textContent = '';
    }).catch(function() { if (turn === ui.turn) note.textContent = 'Chưa làm được ảnh. Hãy kiểm tra mạng rồi bấm lại vào tên đội.'; });
  },

  link: function(t) {
    var box = document.getElementById('honor-qr'), doc = PublicUI.docs[t.id], link = publicLink(t.id) + '/' + this.eventId, html;
    if (doc && doc.off) html = '<p>Bạn đã ngừng công khai giải này nên VĐV chưa xem được.</p>';
    else if (doc && doc.honors && doc.honors[this.eventId]) html = qrSVG(link) + '<p><strong>VĐV quét mã để lấy ảnh của mình</strong></p>';
    else if (!this.wants(t)) html = '<p>Giải đã qua nên tên đội đoạt giải chưa được đưa lên trang của VĐV.</p><button type="button" class="btn btn-primary" data-action="honor-publish">Đưa lên trang VĐV</button>';
    else html = PublicUI.ready ? '<p>Đang đưa lên trang của VĐV…</p>' : '<p>Chưa đưa lên trang của VĐV được. Hãy kiểm tra mạng rồi tải lại trang này.</p>';
    if (box.dataset.now !== html) { box.innerHTML = html; box.dataset.now = html; }
  }
};

try { HonorUI.seen = JSON.parse(localStorage.getItem('amz_honor_seen')) || {}; } catch (e) { HonorUI.seen = {}; }

Object.assign(TourUI.actions, {
  'honor-open': function() { HonorUI.open(TourUI.state.eventId); },
  'honor-publish': function() { var d = HonorUI.data(); if (d) { HonorUI.wanted[d.t.id] = true; HonorUI.link(d.t); PublicUI.sync(); } }
});

document.getElementById('modal-honor').addEventListener('click', function(e) {
  var button = e.target.closest('[data-action]'), action = button && button.dataset.action, d = HonorUI.data();
  if (!d) return;
  if (action === 'honor-pick') {
    HonorUI.pick = Number(button.dataset.index);
    HonorUI.draw(d.info);
    document.querySelector('.honor-pick[data-index="' + HonorUI.pick + '"]').focus();
  } else if (action === 'honor-save' && HonorUI.blob) {
    var team = d.info.teams[HonorUI.pick];
    HonorCard.save(HonorUI.blob, HonorCard.fileName((team ? HonorCard.rankName(team, d.info.joint) + ' ' + team.names.join(' ') : 'vinh danh ' + d.info.event)));
  } else if (action === 'honor-full') {
    var box = document.querySelector('#modal-honor .modal');
    if (document.fullscreenElement) document.exitFullscreen(); else if (box.requestFullscreen) box.requestFullscreen().catch(function() {});
  }
});
document.addEventListener('keydown', function(e) { if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) HonorUI.typedAt = Date.now(); });

setInterval(function() { HonorUI.tick(); }, 2000);
window.HonorUI = HonorUI;
