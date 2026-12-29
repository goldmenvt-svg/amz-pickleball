// Public bracket page (so-do.html): groups, schedule and results of one published tournament, read only.

/* global window, document, location, fetch, setInterval, AbortController, setTimeout, clearTimeout, refFromFirestore, PublicHonor */

(function() {
  var API = 'https://firestore.googleapis.com/v1/projects/amz-pickleball/databases/(default)/documents/public_draws/';
  var EVERY = 60000; // every reader costs one database read each time
  var place = location.hash.slice(1).split('/'), id = place[0], data = null, eventId = place[1] || '', loadedAt = 0, loading = false, opened = {};
  function el(name) { return document.getElementById(name); }
  function esc(text) { return String(text).replace(/[&<>"']/g, function(c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function plain(text) { return String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd'); }

  function matchList() { return Object.keys(data.matches || {}).map(function(k) { return Object.assign({ id: k }, data.matches[k]); }).sort(inOrder); }
  // Winners are published even when the organiser has not opened the bracket itself.
  function eventList() {
    var honors = data.honors || {}, all = Object.keys(honors).reduce(function(list, k) { list[k] = { order: honors[k].order, name: honors[k].event }; return list; }, {});
    Object.assign(all, data.events);
    return Object.keys(all).map(function(k) { return Object.assign({ id: k }, all[k]); }).sort(function(a, b) { return a.order - b.order; });
  }
  function inOrder(a, b) { return (a.time || '9').localeCompare(b.time || '9') || a.number - b.number; }

  function timeText(m) {
    if (!m.time) return '';
    return m.time.substring(11, 16) + ' ngày ' + m.time.substring(8, 10) + '/' + m.time.substring(5, 7);
  }

  function matchHTML(m, wide) {
    var info = [m.code || '', wide ? data.events[m.event] && data.events[m.event].name : '', wide || !m.code ? m.place : '', timeText(m), m.court ? 'Sân ' + m.court : ''].filter(Boolean).join(', ');
    var state = m.note || (m.state === 'done' ? 'Đã xong' : m.state === 'live' ? 'Đang đấu' : '');
    function side(name, from, score, letter) {
      return '<div class="side' + (m.won === letter ? ' won' : '') + (name ? '' : ' empty') + '"><span>' + esc(name || from || 'Chờ đội') + (m.won === letter ? ' <span class="tag">Thắng</span>' : '') + '</span><span class="score">' + esc(score) + '</span></div>';
    }
    return '<article class="match ' + m.state + '"><p><span class="muted">' + esc(info || 'Chưa xếp lịch') + '</span>' + (state ? '<strong class="state muted">' + esc(state) + '</strong>' : '') + '</p>' +
      side(m.a, m.from_a, m.score_a, 'a') + side(m.b, m.from_b, m.score_b, 'b') + (m.games ? '<p class="muted">Từng game: ' + esc(m.games) + '</p>' : '') + '</article>';
  }

  function foundHTML(query) {
    var words = plain(query), list = matchList().filter(function(m) { return plain(m.a).indexOf(words) >= 0 || plain(m.b).indexOf(words) >= 0; });
    if (!list.length) return '<p class="note">Không thấy trận nào của "' + esc(query) + '". Hãy thử gõ ngắn hơn, ví dụ chỉ gõ tên.</p>';
    function part(title, some) { return some.length ? '<h2>' + title + '</h2><div class="grid">' + some.map(function(m) { return matchHTML(m, true); }).join('') + '</div>' : ''; }
    function is(state) { return list.filter(function(m) { return m.state === state; }); }
    return part('Đang đấu', is('live')) + part('Sắp đấu', is('open')) + part('Đã xong', is('done'));
  }

  function groupHTML(g, all) {
    var own = all.filter(function(m) { return m.group === g.id; });
    return '<section class="group"><h3>' + esc(g.name) + '</h3><table><thead><tr><th scope="col">Hạng</th><th scope="col">Đội</th><th scope="col">Thắng – bại</th><th scope="col">Hiệu số</th></tr></thead><tbody>' + g.teams.map(function(t, i) {
      return '<tr' + (t.goes ? ' class="goes"' : '') + '><td>' + (t.note ? '–' : i + 1) + '</td><td>' + esc(t.name) + (t.goes ? ' <span class="tag">Đi tiếp</span>' : '') + (t.note ? ' <span class="tag out">' + esc(t.note) + '</span>' : '') + '</td><td>' +
        (t.note ? '–' : t.won + '–' + t.lost) + '</td><td>' + (t.note ? '–' : (t.diff > 0 ? '+' : '') + t.diff) + '</td></tr>';
    }).join('') + '</tbody></table><details data-group="' + esc(g.id) + '"' + (opened[g.id] ? ' open' : '') + '><summary>Xem ' + own.length + ' trận</summary>' + own.map(function(m) { return matchHTML(m); }).join('') + '</details></section>';
  }

  function eventHTML(ev) {
    var all = matchList().filter(function(m) { return m.event === ev.id; }), live = all.filter(function(m) { return m.state === 'live'; });
    var rounds = ev.rounds || [], third = ev.third && data.matches[ev.third];
    return (live.length ? '<h2>Đang đấu</h2><div class="grid">' + live.map(function(m) { return matchHTML(m); }).join('') + '</div>' : '') +
      (rounds.length ? '<h2>Vòng loại trực tiếp</h2><div class="rounds" tabindex="0" role="group" aria-label="Sơ đồ loại trực tiếp, vuốt ngang để xem hết">' + rounds.map(function(r) {
        return '<section class="round"><h3>' + esc(r.name) + '</h3><div class="cells">' + r.cells.map(function(c) {
          return '<div class="cell">' + (c.match && data.matches[c.match] ? matchHTML(data.matches[c.match]) : '<div class="bye">' + (c.bye ? '<strong>' + esc(c.bye) + '</strong><br>' : '') + '<span class="muted">Miễn vòng 1</span></div>') + '</div>';
        }).join('') + '</div></section>';
      }).join('') + '</div>' + (third ? '<h3>Tranh hạng ba</h3><div class="grid">' + matchHTML(third) + '</div>' : '') : '') +
      ((ev.groups || []).length ? '<h2>Vòng bảng</h2><div class="grid">' + ev.groups.map(function(g) { return groupHTML(g, all); }).join('') + '</div>' : '');
  }

  function draw() {
    if (!data) { el('view').innerHTML = ''; return; }
    var list = eventList(), query = el('find').value.trim(), active = document.activeElement, focus = active && active.dataset ? active.dataset.event || active.dataset.honor : '';
    var left = (document.querySelector('.rounds') || {}).scrollLeft || 0;
    var ev = list.find(function(e) { return e.id === eventId; }) || list[0];
    eventId = ev ? ev.id : '';
    el('name').textContent = data.name;
    el('search').hidden = !Object.keys(data.matches || {}).length;
    document.title = data.name + ' | AMZ Pickleball';
    el('info').textContent = [data.date, data.venue].filter(Boolean).join(', ');
    el('view').innerHTML = query ? foundHTML(query) : !ev ? '<p class="note">Ban tổ chức chưa chốt sơ đồ. Hãy quay lại sau.</p>' :
      (list.length > 1 ? '<div class="events" role="group" aria-label="Nội dung thi đấu">' + list.map(function(e) {
        return '<button type="button" data-event="' + esc(e.id) + '" aria-pressed="' + (e.id === eventId) + '">' + esc(e.name) + '</button>';
      }).join('') + '</div>' : '<h2>' + esc(ev.name) + '</h2>') + PublicHonor.html((data.honors || {})[ev.id], ev.id) + eventHTML(ev);
    if (left && document.querySelector('.rounds')) document.querySelector('.rounds').scrollLeft = left;
    var again = focus && Array.from(document.querySelectorAll('[data-event], [data-honor]')).find(function(b) { return (b.dataset.event || b.dataset.honor) === focus; });
    if (again) again.focus({ preventScroll: true });
  }

  function say(text) { el('status').textContent = text; el('status').hidden = !text; }

  async function load() {
    if (loading) return;
    if (!/^[\w-]{1,80}$/.test(id)) { say('Đường dẫn chưa đúng. Hãy quét lại mã của ban tổ chức.'); return; }
    loading = true;
    var ctrl = new AbortController(), timer = setTimeout(function() { ctrl.abort(); }, 12000);
    try {
      var res = await fetch(API + id, { signal: ctrl.signal, cache: 'no-store' });
      var found = res.ok ? refFromFirestore({ mapValue: { fields: (await res.json()).fields || {} } }) : null;
      if (found && !found.off) {
        data = found;
        PublicHonor.use(data);
        loadedAt = Date.now();
        el('when').textContent = 'Cập nhật lúc ' + new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + '. Trang tự cập nhật mỗi phút.';
        say('');
        draw();
      } else if (found || res.status === 404 || res.status === 403) {
        data = null;
        draw();
        say('Sơ đồ này chưa công khai hoặc đã ngừng công khai.');
      } else throw new Error(String(res.status));
    } catch (e) { say(data ? 'Đang mất mạng, đây là bản tải gần nhất.' : 'Chưa tải được. Hãy kiểm tra mạng rồi bấm "Tải lại".'); }
    finally { clearTimeout(timer); loading = false; }
  }

  el('find').addEventListener('input', draw);
  el('again').addEventListener('click', load);
  el('view').addEventListener('click', function(e) {
    var button = e.target.closest('[data-event]');
    if (button) { eventId = button.dataset.event; draw(); }
  });
  el('view').addEventListener('toggle', function(e) { if (e.target.dataset.group) opened[e.target.dataset.group] = e.target.open; }, true);
  setInterval(function() { if (!document.hidden) load(); }, EVERY);
  document.addEventListener('visibilitychange', function() { if (!document.hidden && Date.now() - loadedAt > EVERY) load(); });
  window.addEventListener('hashchange', function() { location.reload(); });
  load();
})();
