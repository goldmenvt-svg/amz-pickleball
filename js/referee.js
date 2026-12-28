// The referee's scoreboard (trong-tai.html#<code>). It reads one board document and creates score sheets; it can change nothing else.
// Every tap is kept on the phone, so a closed page or a lost connection never loses a match.

/* global refNameKey, window, document, navigator, localStorage, location, fetch, AbortController, setTimeout, clearTimeout, setInterval, crypto, confirm,
   REF_TARGETS, refGameWinner, refNextStep, refSheetResult, refSwitchDue, refGamesText, refToFirestore, refFromFirestore */

(function() {
  var API = 'https://firestore.googleapis.com/v1/projects/amz-pickleball/databases/(default)/documents';
  var STORE = 'amz-referee', link = location.hash.slice(1).split('/'), code = link[0], own = link[1] || '';
  var MAX_TIMEOUTS = 3, MAX_TW = 2;
  var app = document.getElementById('app');
  var board = null, notice = '', court = '', query = '', sending = false, screen = '', scored = '';
  // {name, court, target, byTwo, draft, sheets: [{id, sheet, label, state}]}; state: queued, sent, applied, review, dismissed, refused.
  var saved = Object.assign({ name: '', draft: null, sheets: [] }, readJSON(STORE));
  court = saved.court || '';

  // ---- Feedback for every tap ----
  // An iPhone cannot vibrate from a web page, so a tap always has a sound as well.
  var audio = null;
  function tones(list) {
    if (saved.mute) return;
    try {
      if (!audio) {
        audio = new (window.AudioContext || window.webkitAudioContext)();
        // Lets an iPhone play even when its silent switch is on.
        if (navigator.audioSession) navigator.audioSession.type = 'playback';
      }
      if (audio.state !== 'running') audio.resume();
      list.forEach(function(pitch, i) {
        var at = audio.currentTime + i * 0.16, tone = audio.createOscillator(), volume = audio.createGain();
        tone.type = 'triangle';
        tone.frequency.value = pitch;
        volume.gain.setValueAtTime(0.7, at);
        volume.gain.exponentialRampToValueAtTime(0.001, at + 0.14);
        tone.connect(volume);
        volume.connect(audio.destination);
        tone.start(at);
        tone.stop(at + 0.15);
      });
    } catch (e) { /* no sound on this phone: the score still counts */ }
  }
  function buzz(pattern) { if (navigator.vibrate) navigator.vibrate(pattern); }

  // Voices load late on some phones: an empty list means "not known yet", so the phone may try.
  function speaksVietnamese() {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return false;
    var voices = window.speechSynthesis.getVoices();
    return !voices.length || voices.some(function(v) { return /^vi/i.test(v.lang); });
  }
  function speak(words) {
    if (saved.mute || !speaksVietnamese()) return;
    var line = new window.SpeechSynthesisUtterance(words), voice = window.speechSynthesis.getVoices().find(function(v) { return /^vi/i.test(v.lang); });
    line.lang = 'vi-VN';
    if (voice) line.voice = voice;
    if (window.speechSynthesis.speaking) window.speechSynthesis.cancel();
    window.speechSynthesis.speak(line);
  }

  function readJSON(key) { try { return JSON.parse(localStorage.getItem(key)) || null; } catch (e) { return null; } }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch (e) { notice = 'Điện thoại không lưu được điểm (bộ nhớ đầy hoặc đang ở chế độ ẩn danh). Đừng đóng trang này.'; }
  }
  function esc(text) { return String(text == null ? '' : text).replace(/[&<>"']/g, function(c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function plain(text) { return String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd'); }
  function say(text) { document.getElementById('live').textContent = text; }
  function randomId() {
    var letters = 'abcdefghijklmnopqrstuvwxyz234567';
    return Array.from(crypto.getRandomValues(new Uint8Array(26)), function(b) { return letters[b % 32]; }).join('');
  }

  // ---- Server ----
  async function request(path, body) {
    var ctrl = new AbortController(), timer = setTimeout(function() { ctrl.abort(); }, 12000);
    try {
      var res = await fetch(API + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal } : { signal: ctrl.signal, cache: 'no-store' });
      return { status: res.status, data: res.ok ? refFromFirestore({ mapValue: { fields: (await res.json()).fields || {} } }) : null };
    } catch (e) {
      return { status: 0, data: null };
    } finally { clearTimeout(timer); }
  }

  // A personal code names its referee: this phone is that person, whoever used it before.
  function claimOwn() {
    var name = own && named().find(function(n) { return refNameKey(n) === own; });
    if (name && saved.name !== name) { saved.name = name; save(); }
  }

  async function loadBoard() {
    if (!/^[a-z2-7]{26}$/.test(code)) { notice = 'Đường dẫn chưa đúng. Hãy quét lại mã QR của ban tổ chức.'; return; }
    var res = await request('/referee_boards/' + code);
    if (res.data) {
      board = res.data;
      notice = '';
      try { localStorage.setItem(STORE + '-board', JSON.stringify({ code: code, board: board })); } catch (e) { /* only the offline copy is missing */ }
    } else if (res.status === 404 || res.status === 403) {
      board = null;
      notice = 'Mã này không còn dùng được. Hãy xin ban tổ chức mã QR mới.';
    } else {
      var kept = readJSON(STORE + '-board');
      if (!board && kept && kept.code === code) board = kept.board;
      notice = 'Đang mất mạng. ' + (board ? 'Vẫn chấm điểm được, phiếu sẽ tự gửi khi có mạng.' : 'Hãy kiểm tra mạng rồi thử lại.');
    }
    claimOwn();
  }

  async function sendSheets() {
    if (sending) return;
    sending = true;
    var changed = false;
    for (var i = 0; i < saved.sheets.length; i++) {
      var item = saved.sheets[i], before = item.state;
      if (item.state === 'queued') {
        var res = await request('/score_sheets?documentId=' + item.id, { fields: refToFirestore(item.sheet).mapValue.fields });
        if (res.status === 200 || res.status === 409) item.state = 'sent';
        // An earlier try may have arrived although its answer was lost: then this one is refused.
        else if (res.status === 403 || res.status === 400) {
          var there = await request('/score_sheets/' + item.id);
          if (there.data) item.state = 'sent';
          else if (there.status) item.state = 'refused';
        }
      } else if (item.state === 'sent' || item.state === 'review') {
        var now = await request('/score_sheets/' + item.id + '?mask.fieldPaths=status');
        if (now.data && ['applied', 'review', 'dismissed'].indexOf(now.data.status) >= 0) item.state = now.data.status;
      }
      if (item.state !== before) changed = true;
    }
    sending = false;
    if (!changed) return;
    save();
    if (screen === 'pick') render();
  }

  // ---- Screens ----
  function render() {
    var draft = saved.draft, next, html;
    if (!draft && !isKnown()) { next = 'name'; html = nameHTML(); }
    else if (draft) { next = draft.step; html = { setup: setupHTML, place: placeHTML, score: scoreHTML, incident: incidentHTML, end: endHTML, sign: signHTML }[draft.step](draft); if (next === 'incident') next += draft.trouble.view; }
    else { next = 'pick'; html = pickHTML(); }
    var active = document.activeElement, focus = next === screen && active && active.dataset ? active.dataset.focus || active.id : null;
    app.innerHTML = html;
    app.className = next === 'score' ? 'score' : '';
    scored = '';
    if (next !== screen) {
      window.scrollTo(0, 0);
      var title = app.querySelector('h1');
      if (title && screen) title.focus();
    } else if (focus) {
      var again = document.getElementById(focus) || app.querySelector('[data-focus="' + focus + '"]');
      if (again) again.focus();
    }
    screen = next;
    if (next === 'sign') startSignature();
  }

  function h1(text) { return '<h1 tabindex="-1">' + esc(text) + '</h1>'; }
  function noticeHTML() { return notice ? '<p class="note" role="alert">' + esc(notice) + '</p>' : ''; }

  var ICONS = { alert: 'M12 4 2.5 20h19zM12 10v4.5M12 17.4v.1', undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', close: 'M6 6l12 12M18 6 6 18', check: 'M5 12.5 10 17 19 7', sound: 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12', mute: 'M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5', swap: 'M7 4v15M7 19l-3-3M7 19l3-3M17 20V5M17 5l-3 3M17 5l3 3' };
  function icon(name) { return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="' + ICONS[name] + '"/></svg>'; }
  function button(act, kind, label, more) { return '<button class="btn ' + kind + '" data-act="' + act + '"' + (more || '') + '>' + label + '</button>'; }

  // Referees the organiser has named choose themselves from the list and get only the matches given to them.
  function named() { return (board && board.referees) || []; }
  function isKnown() { return !!saved.name && (!own || !board || refNameKey(saved.name) === own) && (!named().length || named().indexOf(saved.name) >= 0); }

  function nameHTML() {
    if (own && board) {
      return '<div class="blue">' + h1('Chưa vào được bảng điểm') + '<p>' + esc(board.name) + '</p></div>' + noticeHTML() +
        '<p class="note">Tên trong mã này không còn trong danh sách trọng tài. Hãy xin ban tổ chức mã mới.</p>' + button('reload', 'wide', 'Tải lại danh sách');
    }
    if (named().length) {
      return '<div class="blue">' + h1('Bạn là trọng tài nào?') + '<p>' + esc(board.name) + '</p></div>' + noticeHTML() + '<div class="pair">' + named().map(function(n, i) {
        return button('claim', 'wide', esc(n), ' data-index="' + i + '"');
      }).join('') + '</div>' + '<p class="note">Không thấy tên mình? Hãy báo ban tổ chức thêm bạn vào danh sách rồi bấm nút dưới đây.</p>' + button('reload', 'wide', 'Tải lại danh sách');
    }
    return '<div class="blue">' + h1('Bảng điểm trọng tài') + (board ? '<p>' + esc(board.name) + '</p>' : '') + '</div>' + noticeHTML() +
      '<label for="ref-name">Tên trọng tài</label><input type="text" id="ref-name" maxlength="60" autocomplete="name">' + button('name', 'go wide', 'Bắt đầu');
  }

  function matchList() {
    return Object.keys(board.matches || {}).map(function(id) { return Object.assign({ id: id }, board.matches[id]); });
  }
  function isReported(id) { return saved.sheets.some(function(s) { return s.sheet.match_id === id && s.state !== 'dismissed' && s.state !== 'refused'; }); }
  function infoText(m) { return [m.time ? m.time.substring(11, 16) : '', m.court ? 'Sân ' + m.court : 'Chưa có sân', m.event, m.place, m.number ? 'Trận ' + m.number : ''].filter(Boolean).join(', '); }

  function isMine(m) { return m.referee === saved.name; }
  function onlyMine() { return named().length > 0; }
  function openList() { return matchList().filter(function(m) { return !m.done && !isReported(m.id) && (!onlyMine() || isMine(m)); }); }

  function mineHTML() {
    var places = [], all = matchList().filter(isMine), open = openList();
    all.forEach(function(m) { var place = m.event + ', ' + m.place; if (places.indexOf(place) < 0) places.push(place); });
    return (places.length ? '<h2>Bạn phụ trách</h2><p>' + places.map(esc).join('<br>') + '</p>' : '') + '<div id="ref-list">' +
      (open.length ? listHTML(open) : '<p class="note">' + (all.length ? 'Bạn đã chấm xong các trận được giao.' : 'Ban tổ chức chưa giao trận cho bạn.') + '</p>') + '</div>';
  }

  function pickHTML() {
    var html = '<div class="head"><div>' + h1('Chào ' + saved.name) + '<p class="meta">' + (board ? esc(board.name) : '') + '</p></div>' + (own ? '' : button('rename', 'small', 'Đổi tên')) + '</div>' + noticeHTML();
    if (board && onlyMine()) html += mineHTML();
    else if (board) {
      var open = openList(), count = {};
      open.forEach(function(m) { count[m.court || 0] = (count[m.court || 0] || 0) + 1; });
      if (court !== '' && !count[court]) court = '';
      html += '<h2 id="ref-courts">Bạn đang ở sân nào?</h2><div class="choices" role="group" aria-labelledby="ref-courts">' + [''].concat(Object.keys(count).sort(function(a, b) { return a - b; })).map(function(c) {
        return button('court', '', (c === '' ? 'Mọi sân' : c === '0' ? 'Chưa rõ' : 'Sân ' + c) + '<small>' + (c === '' ? open.length : count[c]) + ' trận</small>', ' data-focus="court-' + c + '" data-court="' + c + '" aria-pressed="' + (court === c) + '"');
      }).join('') + '</div><label for="ref-search">Tìm theo tên</label><input type="search" id="ref-search" autocomplete="off" value="' + esc(query) + '"><div id="ref-list">' + listHTML(open) + '</div>';
    }
    html += button('reload', 'wide', 'Tải lại danh sách');
    if (saved.sheets.length) html += '<h2>Phiếu đã chấm trên máy này</h2>' + saved.sheets.slice().reverse().map(sheetHTML).join('');
    return html;
  }

  function teamsHTML(m) { return '<strong>' + esc(m.names_a.join(' - ')) + '</strong> <span class="vs">gặp</span> <strong>' + esc(m.names_b.join(' - ')) + '</strong>'; }
  function listHTML(open) {
    var list = open.filter(function(m) {
      return onlyMine() || (court === '' || String(m.court || 0) === court) && plain(m.names_a.concat(m.names_b).join(' ')).indexOf(plain(query.trim())) >= 0;
    }).sort(function(a, b) { return (a.time || '9').localeCompare(b.time || '9') || (a.court || 99) - (b.court || 99) || (a.number || 0) - (b.number || 0); });
    if (!list.length) return '<p class="note">Không có trận nào đang chờ chấm ở đây.</p>';
    return list.map(function(m, i) {
      var teams = teamsHTML(m), id = ' data-id="' + esc(m.id) + '"';
      if (i === 0 && !query.trim()) {
        return '<section class="match next blue"><p class="lead">Trận tiếp theo' + (Number(court) && !onlyMine() ? ' ở sân ' + court : '') + '</p>' + teams + '<p class="meta">' + esc(infoText(m)) + '</p>' + button('match', 'go wide', 'Chấm trận này', id) + '</section>';
      }
      return '<button class="match row" data-act="match"' + id + '><span class="meta">' + esc(infoText(m)) + '</span><br>' + teams + '</button>';
    }).join('');
  }

  var STATES = {
    queued: ['wait', 'Chưa gửi. Trang sẽ tự gửi khi có mạng.'],
    sent: ['wait', 'Đã gửi, chờ ban tổ chức.'],
    applied: ['ok', 'Đã vào bảng đấu.'],
    review: ['wait', 'Ban tổ chức cần xem lại.'],
    dismissed: ['', 'Ban tổ chức không dùng phiếu này.'],
    refused: ['wait', 'Không gửi được. Hãy đưa máy cho ban tổ chức xem điểm.']
  };
  function sheetHTML(item) {
    var result = refSheetResult(item.sheet), state = STATES[item.state];
    return '<div class="card"><strong>' + esc(item.label) + '</strong><p>' + esc(refGamesText(result.games || [])) + '</p><p class="state ' + state[0] + '">' + state[1] + '</p>' +
      (item.state === 'refused' ? button('retry', '', 'Gửi lại', ' data-id="' + esc(item.id) + '"') : '') + '</div>';
  }

  function headHTML(d, title, more) {
    return '<div class="head">' + button('cancel', 'round', icon('close'), ' data-focus="cancel" aria-label="Bỏ trận này"') + '<div>' + h1(title) + '<p class="meta">' + esc(infoText(d.match)) + (more || '') + '</p></div>' +
      button('sound', 'round', icon(saved.mute ? 'mute' : 'sound'), ' data-focus="sound" aria-label="Âm thanh khi bấm điểm" aria-pressed="' + !saved.mute + '"') + '</div>';
  }

  function setupHTML(d) {
    return headHTML(d, 'Chuẩn bị trận đấu') + '<div class="next blue">' + teamsHTML(d.match) + '</div><h2 id="ref-target">Chạm mấy điểm?</h2><div class="choices" role="group" aria-labelledby="ref-target">' + REF_TARGETS.map(function(t) {
      return button('target', '', 'Chạm ' + t, ' data-focus="target-' + t + '" data-target="' + t + '" aria-pressed="' + (d.target === t) + '"');
    }).join('') + '</div>' + button('by-two', 'wide', 'Thắng cách 2 điểm: ' + (d.byTwo ? 'Có' : 'Không'), ' data-focus="by-two" aria-pressed="' + d.byTwo + '"') +
      (speaksVietnamese() ? '' : '<p class="meta">Điện thoại này chưa có giọng đọc tiếng Việt. Đến lúc đổi sân sẽ có chuông và dòng nhắc trên màn hình.</p>') + button('setup-done', 'go wide', 'Tiếp tục') + incidentButton('wide');
  }

  function placeHTML(d) {
    function pick(side) {
      var names = d.match['names_' + side], first = d.current['first_' + side];
      if (names.length < 2) return '';
      return '<h2 id="ref-first-' + side + '">Ai đứng ô 1?</h2><div class="pair" role="group" aria-labelledby="ref-first-' + side + '">' + names.map(function(n, i) {
        return button('first', '', '<i class="num" aria-hidden="true">' + (first === null ? '' : first === i ? 1 : 2) + '</i>' + esc(n) + '<span class="hidden">' + (first === null ? '' : first === i ? ', ô 1' : ', ô 2') + '</span>', ' data-focus="first-' + side + i + '" data-side="' + side + '" data-index="' + i + '" aria-pressed="' + (first === i) + '"');
      }).join('') + '</div>';
    }
    var ready = ['a', 'b'].every(function(s) { return d.match['names_' + s].length < 2 || d.current['first_' + s] !== null; });
    return headHTML(d, 'Game ' + (d.games.length + 1) + ': chọn ô 1, ô 2') + pick('a') + pick('b') + button('place-done', 'go wide', 'Bắt đầu game ' + (d.games.length + 1), ready ? '' : ' disabled');
  }

  // Box 1 is on each team's own right, and the two teams face each other.
  function playersHTML(d, side) {
    var names = d.match['names_' + side], first = d.current['first_' + side];
    if (names.length < 2) return '<span class="player left">' + esc(names[0]) + '</span>';
    var both = [first, 1 - first].map(function(i, k) { return '<i class="num">' + (k + 1) + '</i><span>' + esc(names[i]) + '</span>'; });
    if (side === 'b') both.reverse();
    return '<span class="player left">' + both[0] + '</span><span class="player right">' + both[1] + '</span>';
  }

  var BALL = '<svg class="ball" viewBox="0 0 66 66" aria-hidden="true"><circle cx="33" cy="36" r="29" fill="#93b51c"/><circle cx="33" cy="32" r="29" fill="#cdf23f"/><g fill="#93b51c"><circle cx="33" cy="9" r="3"/><circle cx="17" cy="15" r="3"/><circle cx="49" cy="15" r="3"/><circle cx="10" cy="31" r="3"/><circle cx="56" cy="31" r="3"/><circle cx="17" cy="49" r="3"/><circle cx="49" cy="49" r="3"/><circle cx="33" cy="55" r="3"/></g><text x="32" y="41" text-anchor="middle" font-size="25" font-weight="800" fill="#08182a">+1</text></svg>';
  function halfHTML(d, side) {
    var g = d.current, other = side === 'a' ? 'b' : 'a', points = g[side], winner = refGameWinner(g.a, g.b, d.target, d.byTwo), name = d.match['names_' + side].join(' - ');
    var close = !winner && refGameWinner(points + 1, g[other], d.target, d.byTwo) === 'a';
    function uses(field, max, label) {
      var used = g[field + side], dots = '';
      for (var i = 0; i < max; i++) dots += '<i class="dot' + (i < used ? ' on' : '') + '"></i>';
      return button('tick', '', label + '<span class="dots">' + dots + '</span>', ' data-focus="' + field + side + '" data-field="' + field + side + '" data-n="' + (used + 1) % (max + 1) + '" aria-label="' + esc(label + ' của ' + name + ', đã dùng ' + used + ' trên ' + max) + '"');
    }
    return '<section class="half ' + side + (winner === side ? ' won' : '') + (scored === side ? ' hit' : '') + '" aria-label="' + esc(name) + '">' +
      '<button class="tap" data-act="point" data-focus="plus-' + side + '" data-side="' + side + '" data-by="1"' + (winner ? ' disabled' : '') + ' aria-label="' + esc('Cộng 1 điểm cho ' + name + ', đang có ' + points) + '"><span class="say">' + (winner === side ? 'Thắng game' : close ? 'Còn 1 điểm' : '') + '</span>' + playersHTML(d, side) + '<span class="points">' + points + '</span>' + (winner ? '' : BALL) + '</button>' +
      '<div class="kitchen">' + uses('to_', MAX_TIMEOUTS, 'Time-out') + uses('tw_', MAX_TW, 'TW/TF') + button('point', 'minus', '−1', ' data-focus="minus-' + side + '" data-side="' + side + '" data-by="-1"' + (points ? '' : ' disabled') + ' aria-label="' + esc('Bớt 1 điểm của ' + name) + '"') + '</div></section>';
  }

  function undoText(d) {
    if (!d.history.length) return 'Chạm vào nửa sân để cộng điểm';
    var before = JSON.parse(d.history[d.history.length - 1]), now = d.current;
    var field = ['a', 'b', 'to_a', 'to_b', 'tw_a', 'tw_b'].find(function(f) { return before[f] !== now[f]; });
    if (!field) return 'Hoàn tác';
    var what = field.length === 1 ? (now[field] > before[field] ? '+1' : '−1') : field[1] === 'o' ? 'Time-out' : 'TW/TF';
    return 'Hoàn tác: ' + what + ' ' + d.match['names_' + field.slice(-1)].join(', ');
  }

  function scoreHTML(d) {
    var g = d.current, winner = refGameWinner(g.a, g.b, d.target, d.byTwo), swap = refSwitchDue(g, d.target, d.byTwo, d.games.length);
    return headHTML(d, 'Game ' + (d.games.length + 1) + ', chạm ' + d.target, d.games.length ? '. Đã đánh: ' + refGamesText(d.games) : '') + noticeHTML() +
      '<div class="court">' + halfHTML(d, 'a') + (swap ? '<div class="net swap">' + icon('swap') + 'Mời hai đội đổi sân</div>' : '<div class="net"></div>') + halfHTML(d, 'b') + '</div><div class="bar">' +
      (winner ? button('undo', 'round', icon('undo'), ' data-focus="undo" aria-label="' + esc(undoText(d)) + '"') + button('game-done', 'go', icon('check') + 'Kết thúc game ' + refGamesText([g]), ' data-focus="game-done"')
        : button('undo', '', (d.history.length ? icon('undo') : '') + esc(undoText(d)), ' data-focus="undo"' + (d.history.length ? '' : ' disabled')) + incidentButton('')) + '</div>';
  }

  function resultHTML(d) {
    if (d.incident) return gamesHTML(d, outcome(d).games, d.incident.team === 'a' ? 'b' : 'a');
    var next = refNextStep(d.games, d.target, d.byTwo);
    return gamesHTML(d, d.games, next.canSave ? (next.wins.a > next.wins.b ? 'a' : 'b') : '');
  }
  function gamesHTML(d, games, best) {
    return '<table class="result">' + ['a', 'b'].map(function(s) { return '<tr' + (s === best ? ' class="won"' : '') + '><th scope="row">' + esc(d.match['names_' + s].join(' - ')) + '</th>' + games.map(function(g) { return '<td>' + g[s] + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
  }
  function winnerNames(d) {
    if (d.incident) return d.match[d.incident.team === 'a' ? 'names_b' : 'names_a'].join(' - ');
    var wins = refNextStep(d.games, d.target, d.byTwo).wins;
    return d.match[wins.a > wins.b ? 'names_a' : 'names_b'].join(' - ');
  }

  function endHTML(d) {
    var next = refNextStep(d.games, d.target, d.byTwo), n = d.games.length;
    return headHTML(d, 'Xong game ' + n) + resultHTML(d) +
      (next.canSave ? '<h2>' + (n === 1 ? 'Trận chỉ đánh 1 game? ' : '') + esc(winnerNames(d)) + ' thắng trận.</h2>' + button('to-sign', 'go wide', 'Lưu trận') : '<h2>Mỗi đội thắng 1 game, cần đánh game 3.</h2>') +
      (next.canContinue ? button('next-game', 'wide' + (next.canSave ? '' : ' go'), 'Đánh tiếp game ' + (n + 1)) + incidentButton('wide') : '') + button('reopen', 'wide', 'Quay lại sửa game ' + n);
  }

  function signHTML(d) {
    return headHTML(d, 'Người thắng ký') + resultHTML(d) +
      '<canvas id="ref-sign" width="600" height="220" role="img" aria-label="Ô ký tên bằng ngón tay"></canvas><p class="meta">' + esc(winnerNames(d)) + ' ký ở ô trắng. Nếu VĐV đã rời sân thì để trống cũng được.</p>' +
      button('submit', 'go wide', 'Lưu và gửi điểm') + button('clear-sign', 'wide', 'Ký lại') + button('back-end', 'wide', 'Quay lại');
  }

  // ---- Injury, retirement and no-show (rules 21.C, 23.A, 18.F) ----
  var MINUTE = 60000;
  function incidentButton(kind) { return button('incident', kind, icon('alert') + 'Sự cố', ' data-focus="incident"'); }
  function names(d, side) { return d.match['names_' + side].join(' - '); }
  function minutesWaited(t) { return t.clock ? Math.floor((Date.now() - t.clock) / MINUTE) : 0; }
  function isMedical(t) { return t.view === 'medical'; }

  // The game on court counts only when the incident came during it: between games it is already among the finished ones.
  function sheetGames(d) {
    return d.games.concat(d.trouble && d.trouble.back === 'score' && d.current.a + d.current.b ? [d.current] : []);
  }
  function outcome(d) {
    return refSheetResult({ target: d.target, win_by_two: d.byTwo, games: sheetGames(d), incident: d.incident });
  }
  function resultText(result) {
    var pair = [Math.max(result.a, result.b), Math.min(result.a, result.b)].join('–');
    return result.games.length > 1 ? pair + ' (' + refGamesText(result.games) + ')' : pair;
  }

  function clockText(t) {
    var gone = t.clock ? Math.floor((Date.now() - t.clock) / 1000) : 0, left = isMedical(t) ? Math.max(0, 900 - gone) : gone;
    return String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
  }
  function clockHTML(t) { return '<div class="clock" id="ref-clock" role="timer">' + clockText(t) + '</div>'; }

  function runClock() {
    var d = saved.draft, t = d && d.step === 'incident' && d.trouble;
    if (!t || !t.clock || !document.getElementById('ref-clock')) return;
    document.getElementById('ref-clock').textContent = clockText(t);
    var passed = (isMedical(t) ? [15] : [10, 15]).filter(function(m) { return minutesWaited(t) >= m; }).length;
    if (passed <= (t.rung || 0)) return;
    t.rung = passed;
    tones([660, 880, 1175]);
    buzz([200, 100, 200]);
    speak(isMedical(t) ? 'Hết giờ nghỉ y tế.' : 'Đã trễ ' + (passed === 1 ? 'mười' : 'mười lăm') + ' phút.');
    save();
    render();
  }

  function sidesHTML(d) {
    return '<h2 id="ref-loser">Đội nào?</h2><div class="pair" role="group" aria-labelledby="ref-loser">' + ['a', 'b'].map(function(s) {
      return button('loser', 'wide', esc(names(d, s)), ' data-focus="loser-' + s + '" data-side="' + s + '" aria-pressed="' + (d.trouble.team === s) + '"');
    }).join('') + '</div>' + (d.games.length ? '' : '<h2 id="ref-best">Trận này đánh mấy game?</h2><div class="choices" role="group" aria-labelledby="ref-best">' + [[1, '1 game'], [3, 'Thắng 2 trong 3 game']].map(function(o) {
      return button('best-of', '', o[1], ' data-focus="best-' + o[0] + '" data-n="' + o[0] + '" aria-pressed="' + (d.trouble.bestOf === o[0]) + '"');
    }).join('') + '</div>');
  }

  function incidentHTML(d) { return { menu: menuHTML, medical: medicalHTML, retire: retireHTML, late: lateHTML }[d.trouble.view](d); }

  function menuHTML(d) {
    var started = d.trouble.back !== 'setup' || d.games.length > 0, played = d.games.length > (d.late ? 1 : 0) || (d.trouble.back === 'score' && d.current.a + d.current.b > 0);
    return headHTML(d, 'Sự cố') + button('medical', 'wide', 'Nghỉ y tế', started ? '' : ' disabled') + '<p class="meta">Tối đa 15 phút, tính từ lúc người hỗ trợ y tế tới sân. Mỗi VĐV một lần mỗi trận.</p>' +
      button('retire', 'wide', 'Đội không đánh tiếp được', started ? '' : ' disabled') + '<p class="meta">Chấn thương hoặc bỏ giữa trận. Điểm đã đánh được giữ.</p>' +
      button('no-show', 'wide', 'Đội vắng mặt', played ? ' disabled' : '') + '<p class="meta">Trễ 10 phút thua game đầu, trễ 15 phút thua cả trận.</p>' + button('resume', 'go wide', 'Trở lại trận đấu');
  }

  function medicalHTML(d) {
    var t = d.trouble;
    if (t.patient) {
      var over = t.clock && minutesWaited(t) >= 15;
      return headHTML(d, 'Nghỉ y tế: ' + t.patient.name) + clockHTML(t) + (over ? '<p class="note" role="alert">Hết giờ. VĐV phải vào đánh tiếp hoặc đội dừng trận.</p>' : t.clock ? '' : '<p class="note">Người hỗ trợ y tế tới sân thì bấm giờ.</p>') +
        (t.clock ? button('resume', 'go wide', 'VĐV đánh tiếp') + button('retire', 'wide', 'Không đánh tiếp được') : button('clock-start', 'go wide', 'Bắt đầu 15 phút') + button('incident-back', 'wide', 'Quay lại'));
    }
    return headHTML(d, 'Nghỉ y tế cho ai?') + '<div class="pair">' + ['a', 'b'].map(function(s) {
      return d.match['names_' + s].map(function(name, i) {
        var used = (d.medical || []).some(function(m) { return m.key === s + i; });
        return button('patient', 'wide', esc(name) + (used ? ' (đã nghỉ một lần)' : ''), ' data-side="' + s + '" data-index="' + i + '"' + (used ? ' disabled' : ''));
      }).join('');
    }).join('') + '</div>' + button('incident-back', 'wide', 'Quay lại');
  }

  function decide(d, type) { return { type: type, team: d.trouble.team, best_of: d.games.length ? 3 : d.trouble.bestOf }; }

  function retireHTML(d) {
    var t = d.trouble, html = headHTML(d, 'Đội không đánh tiếp được') + sidesHTML(d);
    var preview = Object.assign({}, d, { incident: decide(d, 'retired') }), result = t.team ? outcome(preview) : { ok: false };
    if (t.team && d.match['names_' + t.team].length > 1) html += '<p class="note">Luật cho người còn lại đánh tiếp một mình. Nếu họ muốn đánh, bấm "Trở lại trận đấu".</p>';
    if (result.ok) html += resultHTML(preview) + '<h2>' + esc(winnerNames(preview) + ' thắng ' + resultText(result)) + '.</h2>';
    return html + button('incident-done', 'go wide', 'Tiếp tục tới bước ký', result.ok ? '' : ' disabled') + button('resume', 'wide', 'Trở lại trận đấu') + button('incident-back', 'wide', 'Quay lại');
  }

  function lateHTML(d) {
    var t = d.trouble, ready = t.team && (t.bestOf || d.games.length), html = headHTML(d, 'Đội vắng mặt');
    html += d.late ? '<p class="note">Đã xử thua game 1 cho ' + esc(names(d, d.late)) + '.</p>' : sidesHTML(d);
    if (ready) {
      html += clockHTML(t) + (t.clock ? '' : button('clock-start', 'go wide', 'Bắt đầu tính giờ trễ')) +
        (t.bestOf === 3 && !d.late ? button('late-game', 'wide', 'Xử thua game 1 (trễ 10 phút)') : '') +
        button('late-match', 'wide', 'Xử thua cả trận (trễ ' + lateLimit(d) + ' phút)');
    }
    return html + button('arrived', 'wide' + (t.clock ? ' go' : ''), d.late ? 'Đội đã tới, đánh game 2' : 'Đội đã tới, vào trận') + (d.late ? '' : button('incident-back', 'wide', 'Quay lại'));
  }
  function lateLimit(d) { return d.trouble.bestOf === 1 ? 10 : 15; }
  function mayForfeit(d, limit) {
    var waited = minutesWaited(d.trouble);
    return waited >= limit || confirm('Bạn mới chờ ' + waited + ' phút, luật cho ' + limit + ' phút. Vẫn xử thua ' + names(d, d.trouble.team) + '?');
  }

  var signed = false;
  function startSignature() {
    var canvas = document.getElementById('ref-sign'), ctx = canvas.getContext('2d'), drawing = false;
    signed = false;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.lineWidth = 4;
    ctx.lineCap = ctx.lineJoin = 'round';
    function at(e) { var r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * canvas.width / r.width, (e.clientY - r.top) * canvas.height / r.height]; }
    canvas.addEventListener('pointerdown', function(e) { drawing = true; canvas.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.moveTo.apply(ctx, at(e)); });
    canvas.addEventListener('pointermove', function(e) { if (!drawing) return; signed = true; ctx.lineTo.apply(ctx, at(e)); ctx.stroke(); });
    ['pointerup', 'pointercancel'].forEach(function(t) { canvas.addEventListener(t, function() { drawing = false; }); });
  }

  // ---- Actions ----
  function newGame(d) {
    var last = d.games[d.games.length - 1] || {};
    function first(s) { return d.match['names_' + s].length < 2 ? null : last['first_' + s] === undefined ? null : last['first_' + s]; }
    d.current = { a: 0, b: 0, first_a: first('a'), first_b: first('b'), to_a: 0, to_b: 0, tw_a: 0, tw_b: 0 };
    d.history = [];
    d.step = d.match.names_a.length < 2 && d.match.names_b.length < 2 ? 'score' : 'place';
  }
  function change(d, edit) {
    d.history.push(JSON.stringify(d.current));
    if (d.history.length > 200) d.history.shift();
    edit(d.current);
    say(d.current.a + ' – ' + d.current.b);
  }

  var actions = {
    'name': function() {
      var name = document.getElementById('ref-name').value.trim();
      if (!name) { document.getElementById('ref-name').focus(); return; }
      saved.name = name;
    },
    'claim': function(e) { saved.name = named()[Number(e.index)]; },
    'rename': function() { saved.name = ''; },
    'court': function(e) { court = saved.court = e.court; },
    'reload': function() { refresh(); },
    'retry': function(e) { saved.sheets.find(function(s) { return s.id === e.id; }).state = 'queued'; sendSheets(); },
    'match': function(e) {
      saved.draft = { match: matchList().find(function(m) { return m.id === e.id; }), code: code, id: randomId(), target: saved.target || 11, byTwo: saved.byTwo !== false, step: 'setup', games: [], current: null, history: [] };
      keepAwake();
    },
    'cancel': function(e, d) { if (!(d.games.length || (d.current && d.current.a + d.current.b)) || confirm('Bỏ trận này? Điểm đang chấm sẽ mất.')) saved.draft = null; },
    'target': function(e, d) { d.target = saved.target = Number(e.target); },
    'by-two': function(e, d) { d.byTwo = saved.byTwo = !d.byTwo; },
    'setup-done': function(e, d) { newGame(d); },
    'first': function(e, d) { d.current['first_' + e.side] = Number(e.index); },
    'place-done': function(e, d) { d.step = 'score'; },
    'point': function(e, d) {
      var by = Number(e.by), g = d.current;
      if (by > 0 ? refGameWinner(g.a, g.b, d.target, d.byTwo) : !g[e.side]) return;
      var wasDue = refSwitchDue(g, d.target, d.byTwo, d.games.length);
      change(d, function(c) { c[e.side] += by; });
      if (by > 0) scored = e.side;
      if (by > 0 && !wasDue && refSwitchDue(d.current, d.target, d.byTwo, d.games.length)) {
        tones([660, 880, 1175]);
        buzz([200, 100, 200]);
        speak('Đổi sân. Mời hai đội đổi sân.');
      } else {
        tones([by > 0 ? 880 : 440]);
        buzz(40);
      }
    },
    'tick': function(e, d) { change(d, function(c) { var n = Number(e.n); c[e.field] = c[e.field] === n ? n - 1 : n; }); },
    'sound': function() { saved.mute = !saved.mute; tones([880]); speak('Đã bật âm thanh.'); },
    'undo': function(e, d) { if (d.history.length) { tones([440]); buzz(40); d.current = JSON.parse(d.history.pop()); say(d.current.a + ' – ' + d.current.b); } },
    'game-done': function(e, d) {
      if (!refGameWinner(d.current.a, d.current.b, d.target, d.byTwo)) return;
      d.games.push(d.current);
      d.step = 'end';
    },
    'reopen': function(e, d) { d.current = d.games.pop(); d.step = 'score'; },
    'next-game': function(e, d) { newGame(d); },
    'to-sign': function(e, d) { d.step = 'sign'; },
    'back-end': function(e, d) { d.step = d.incident ? 'incident' : 'end'; d.incident = null; },
    'incident': function(e, d) { d.trouble = { back: d.step, view: 'menu', team: d.late || '', bestOf: d.late ? 3 : 0 }; d.step = 'incident'; },
    'incident-back': function(e, d) { d.trouble.view = 'menu'; d.trouble.patient = d.trouble.clock = null; },
    'resume': function(e, d) { d.step = d.trouble.back; d.trouble = null; },
    'medical': function(e, d) { d.trouble.view = 'medical'; },
    'patient': function(e, d) { d.trouble.patient = { key: e.side + e.index, side: e.side, name: d.match['names_' + e.side][Number(e.index)] }; },
    'clock-start': function(e, d) {
      d.trouble.clock = Date.now();
      d.trouble.rung = 0;
      if (d.trouble.patient) d.medical = (d.medical || []).concat({ key: d.trouble.patient.key, name: d.trouble.patient.name });
    },
    'retire': function(e, d) {
      if (d.trouble.patient) d.trouble.team = d.trouble.patient.side;
      d.trouble.patient = d.trouble.clock = null;
      d.trouble.view = 'retire';
    },
    'no-show': function(e, d) { d.trouble.view = 'late'; },
    'loser': function(e, d) { d.trouble.team = e.side; },
    'best-of': function(e, d) { d.trouble.bestOf = Number(e.n); },
    'incident-done': function(e, d) { d.incident = decide(d, 'retired'); d.step = 'sign'; },
    'late-game': function(e, d) {
      if (!mayForfeit(d, 10)) return;
      var game = { a: 0, b: 0, first_a: null, first_b: null, to_a: 0, to_b: 0, tw_a: 0, tw_b: 0 };
      d.late = d.trouble.team;
      game[d.late === 'a' ? 'b' : 'a'] = d.target;
      d.games = [game];
    },
    'late-match': function(e, d) {
      if (!mayForfeit(d, lateLimit(d))) return;
      d.incident = decide(d, 'no_show');
      d.step = 'sign';
    },
    'arrived': function(e, d) { if (d.late) newGame(d); else d.step = d.trouble.back; d.trouble = null; },
    'clear-sign': function() {},
    'submit': function(e, d) {
      var next = refNextStep(d.games, d.target, d.byTwo);
      if (d.incident) {
        if (!confirm(names(d, d.incident.team) + (d.incident.type === 'retired' ? ' không đánh tiếp được. ' : ' vắng mặt. ') + winnerNames(d) + ' thắng ' + resultText(outcome(d)) + '. Lưu?')) return;
      } else if (!confirm('Trận này đánh ' + d.games.length + ' game. ' + winnerNames(d) + ' thắng ' + (d.games.length === 1 ? refGamesText(d.games) : Math.max(next.wins.a, next.wins.b) + '–' + Math.min(next.wins.a, next.wins.b) + ' (' + refGamesText(d.games) + ')') + '. Lưu?')) return;
      var picture = signed ? document.getElementById('ref-sign').toDataURL('image/png') : null;
      var sheet = {
        code: d.code, match_id: d.match.id, team_a_id: d.match.team_a_id, team_b_id: d.match.team_b_id, target: d.target, win_by_two: d.byTwo, games: sheetGames(d),
        referee: saved.name, signature: picture && picture.length <= 60000 ? picture : null, status: 'new', created_at: new Date().toISOString()
      };
      if (d.incident) sheet.incident = d.incident;
      if (d.medical) sheet.medical = d.medical.map(function(m) { return m.name; });
      saved.sheets = saved.sheets.concat({ id: d.id, sheet: sheet, label: d.match.names_a.join(' - ') + ' gặp ' + d.match.names_b.join(' - '), state: 'queued' }).filter(function(s, i, all) {
        return i >= all.length - 60 || s.state === 'queued' || s.state === 'refused';
      });
      saved.draft = null;
      say('Đã lưu phiếu trên máy, đang gửi.');
      setTimeout(sendSheets, 0);
    }
  };

  app.addEventListener('click', function(e) {
    var button = e.target.closest('[data-act]');
    if (!button || button.disabled) return;
    actions[button.dataset.act](button.dataset, saved.draft);
    save();
    render();
  });
  app.addEventListener('input', function(e) {
    if (e.target.id !== 'ref-search') return;
    query = e.target.value;
    document.getElementById('ref-list').innerHTML = listHTML(openList());
  });
  app.addEventListener('keydown', function(e) { if (e.key === 'Enter' && e.target.id === 'ref-name') app.querySelector('[data-act="name"]').click(); });

  // The screen must not go dark between two points.
  function keepAwake() { if (navigator.wakeLock && saved.draft) navigator.wakeLock.request('screen').catch(function() {}); }

  async function refresh() {
    await loadBoard();
    if (screen === 'name' ? !document.getElementById('ref-name') : screen !== 'sign') render();
    await sendSheets();
  }

  async function start() {
    await loadBoard();
    render();
    keepAwake();
    sendSheets();
    setInterval(runClock, 500);
    setInterval(function() { if (!document.hidden) sendSheets(); }, 15000);
    setInterval(function() { if (!document.hidden && screen === 'pick' && (!document.activeElement || document.activeElement.id !== 'ref-search')) refresh(); }, 45000);
  }
  window.addEventListener('online', refresh);
  window.addEventListener('hashchange', function() { location.reload(); });
  document.addEventListener('visibilitychange', function() { if (!document.hidden) { keepAwake(); sendSheets(); } });
  // The service worker keeps only what passes through it, and on the first visit it starts after this page has loaded:
  // ask for the page again so it also opens without a connection.
  function keepOffline() { ['/trong-tai.html', '/js/referee-core.js', '/js/referee.js'].forEach(function(url) { fetch(url).catch(function() {}); }); }
  if ('serviceWorker' in navigator) {
    if (navigator.serviceWorker.controller) keepOffline();
    navigator.serviceWorker.addEventListener('controllerchange', keepOffline);
    navigator.serviceWorker.register('/sw.js').catch(function() {});
  }
  start();
})();
