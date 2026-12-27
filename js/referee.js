// The referee's scoreboard (trong-tai.html#<code>). It reads one board document and creates score sheets; it can change nothing else.
// Every tap is kept on the phone, so a closed page or a lost connection never loses a match.

/* global window, document, navigator, localStorage, location, fetch, AbortController, setTimeout, clearTimeout, setInterval, crypto, confirm,
   REF_TARGETS, refGameWinner, refNextStep, refSheetResult, refSwitchAt, refGamesText, refToFirestore, refFromFirestore */

(function() {
  var API = 'https://firestore.googleapis.com/v1/projects/amz-pickleball/databases/(default)/documents';
  var STORE = 'amz-referee', code = location.hash.slice(1);
  var MAX_TIMEOUTS = 3, MAX_TW = 2;
  var app = document.getElementById('app');
  var board = null, notice = '', court = '', query = '', sending = false, screen = '';
  // {name, draft, sheets: [{id, sheet, label, state}]}; state: queued, sent, applied, review, dismissed, refused.
  var saved = Object.assign({ name: '', draft: null, sheets: [] }, readJSON(STORE));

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
    if (!saved.name) { next = 'name'; html = nameHTML(); }
    else if (draft) { next = draft.step; html = { setup: setupHTML, place: placeHTML, score: scoreHTML, end: endHTML, sign: signHTML }[draft.step](draft); }
    else { next = 'pick'; html = pickHTML(); }
    var active = document.activeElement, focus = next === screen && active && active.dataset ? active.dataset.focus || active.id : null;
    app.innerHTML = html;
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

  function nameHTML() {
    return h1('Bảng điểm trọng tài') + (board ? '<p class="meta">' + esc(board.name) + '</p>' : '') + noticeHTML() +
      '<label for="ref-name">Tên trọng tài</label><input type="text" id="ref-name" maxlength="60" autocomplete="name">' +
      '<button class="main wide" data-act="name">Bắt đầu</button>';
  }

  function matchList() {
    return Object.keys(board.matches || {}).map(function(id) { return Object.assign({ id: id }, board.matches[id]); });
  }
  function isReported(id) { return saved.sheets.some(function(s) { return s.sheet.match_id === id && s.state !== 'dismissed' && s.state !== 'refused'; }); }
  function infoText(m) { return [m.time ? m.time.substring(11, 16) : '', m.court ? 'Sân ' + m.court : 'Chưa có sân', m.event, m.place, m.number ? 'Trận ' + m.number : ''].filter(Boolean).join(' · '); }

  function pickHTML() {
    var html = h1('Chọn trận') + '<p class="meta">' + (board ? esc(board.name) + ' · ' : '') + 'Trọng tài: ' + esc(saved.name) + ' <button data-act="rename">Đổi tên</button></p>' + noticeHTML();
    if (board) {
      var open = matchList().filter(function(m) { return !m.done && !isReported(m.id); });
      var courts = open.map(function(m) { return m.court || 0; }).filter(function(c, i, all) { return all.indexOf(c) === i; }).sort(function(a, b) { return a - b; });
      if (court !== '' && courts.indexOf(Number(court)) < 0) court = '';
      html += '<div class="chips" role="group" aria-label="Chọn sân"><button data-act="court" data-focus="court-" data-court="" aria-pressed="' + (court === '') + '">Mọi sân</button>' + courts.map(function(c) {
        return '<button data-act="court" data-focus="court-' + c + '" data-court="' + c + '" aria-pressed="' + (court === String(c)) + '">' + (c ? 'Sân ' + c : 'Chưa có sân') + '</button>';
      }).join('') + '</div><label for="ref-search">Tìm theo tên</label><input type="search" id="ref-search" autocomplete="off" value="' + esc(query) + '"><div id="ref-list">' + listHTML(open) + '</div>';
    }
    html += '<button class="wide" data-act="reload">Tải lại danh sách</button>';
    if (saved.sheets.length) html += '<h2>Phiếu đã chấm trên máy này</h2>' + saved.sheets.slice().reverse().map(sheetHTML).join('');
    return html;
  }

  function listHTML(open) {
    var list = open.filter(function(m) {
      return (court === '' || String(m.court || 0) === court) && plain(m.names_a.concat(m.names_b).join(' ')).indexOf(plain(query.trim())) >= 0;
    }).sort(function(a, b) { return (a.time || '9').localeCompare(b.time || '9') || (a.court || 99) - (b.court || 99) || (a.number || 0) - (b.number || 0); });
    return list.map(function(m) {
      return '<button class="match" data-act="match" data-id="' + esc(m.id) + '"><span class="meta">' + esc(infoText(m)) + '</span><strong>' + esc(m.names_a.join(' - ')) + '</strong><span class="vs">gặp</span><strong>' + esc(m.names_b.join(' - ')) + '</strong></button>';
    }).join('') || '<p class="note">Không có trận nào đang chờ chấm ở đây.</p>';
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
      (item.state === 'refused' ? '<button data-act="retry" data-id="' + esc(item.id) + '">Gửi lại</button>' : '') + '</div>';
  }

  function matchHeadHTML(d) { return '<p class="meta">' + esc(infoText(d.match)) + (board && board.date ? ' · ' + esc(board.date) : '') + '</p>'; }
  function backHTML() { return '<button class="wide" data-act="cancel">Bỏ trận này</button>'; }

  function setupHTML(d) {
    return h1(d.match.names_a.join(' - ') + ' gặp ' + d.match.names_b.join(' - ')) + matchHeadHTML(d) + '<h2>Chạm mấy điểm?</h2><div class="chips" role="group" aria-label="Điểm chạm">' + REF_TARGETS.map(function(t) {
      return '<button data-act="target" data-focus="target-' + t + '" data-target="' + t + '" aria-pressed="' + (d.target === t) + '">Chạm ' + t + '</button>';
    }).join('') + '</div><button data-act="by-two" data-focus="by-two" aria-pressed="' + d.byTwo + '">Thắng cách 2 điểm: ' + (d.byTwo ? 'Có' : 'Không') + '</button>' +
      '<button class="main wide" data-act="setup-done">Tiếp tục</button>' + backHTML();
  }

  function placeHTML(d) {
    function pick(side) {
      var names = d.match['names_' + side], first = d.current['first_' + side];
      if (names.length < 2) return '';
      return '<h2>' + esc(names.join(' - ')) + '</h2><p class="meta">Ai đứng ô 1?</p><div class="chips" role="group" aria-label="' + esc('Người đứng ô 1 của ' + names.join(' - ')) + '">' + names.map(function(n, i) {
        return '<button data-act="first" data-focus="first-' + side + i + '" data-side="' + side + '" data-index="' + i + '" aria-pressed="' + (first === i) + '">' + (first === null ? '' : first === i ? 'Ô 1: ' : 'Ô 2: ') + esc(n) + '</button>';
      }).join('') + '</div>';
    }
    var ready = ['a', 'b'].every(function(s) { return d.match['names_' + s].length < 2 || d.current['first_' + s] !== null; });
    return h1('Game ' + (d.games.length + 1) + ': chọn ô 1, ô 2') + matchHeadHTML(d) + pick('a') + pick('b') +
      '<button class="main wide" data-act="place-done"' + (ready ? '' : ' disabled') + '>Bắt đầu game ' + (d.games.length + 1) + '</button>' + backHTML();
  }

  function namesHTML(d, side, game) {
    var names = d.match['names_' + side], first = game['first_' + side];
    if (names.length < 2) return '<span>' + esc(names[0]) + '</span>';
    return [first, 1 - first].map(function(i, k) { return '<span><b class="box">' + (k + 1) + '</b>' + esc(names[i]) + '</span>'; }).join('');
  }

  function teamHTML(d, side) {
    var g = d.current, points = g[side], winner = refGameWinner(g.a, g.b, d.target, d.byTwo), name = d.match['names_' + side].join(' - '), strip = '';
    for (var n = 0; n <= Math.max(d.target, points); n++) strip += '<li class="' + (n === points ? 'now' : n < points ? 'done' : '') + '">' + n + '</li>';
    function ticks(field, max, label) {
      var html = '<div><span>' + label + '</span>';
      for (var i = 1; i <= max; i++) {
        var on = g[field + side] >= i;
        html += '<button class="tick" data-act="tick" data-focus="' + field + side + i + '" data-field="' + field + side + '" data-n="' + i + '" aria-pressed="' + on + '" aria-label="' + esc(label + ' ' + i + ' của ' + name) + '">' + (on ? '✕' : '') + '</button>';
      }
      return html + '</div>';
    }
    return '<section class="team' + (winner === side ? ' won' : '') + '" aria-label="' + esc(name) + '"><div class="team-head"><div class="team-name">' + namesHTML(d, side, g) + '</div><div class="points">' + points + '</div></div>' +
      '<ul class="strip" aria-hidden="true">' + strip + '</ul><div class="pads"><button data-act="point" data-focus="minus-' + side + '" data-side="' + side + '" data-by="-1"' + (points ? '' : ' disabled') + ' aria-label="' + esc('Bớt 1 điểm của ' + name) + '">−1</button>' +
      '<button class="main" data-act="point" data-focus="plus-' + side + '" data-side="' + side + '" data-by="1"' + (winner ? ' disabled' : '') + ' aria-label="' + esc('Cộng 1 điểm cho ' + name) + '">+1</button></div>' +
      '<div class="ticks">' + ticks('to_', MAX_TIMEOUTS, 'Time-out') + ticks('tw_', MAX_TW, 'TW/TF') + '</div></section>';
  }

  function scoreHTML(d) {
    var g = d.current, winner = refGameWinner(g.a, g.b, d.target, d.byTwo), swap = refSwitchAt(d.target, d.games.length);
    return h1('Game ' + (d.games.length + 1) + ' · chạm ' + d.target) + matchHeadHTML(d) + (d.games.length ? '<p class="meta">Các game trước: ' + refGamesText(d.games) + '</p>' : '') + noticeHTML() +
      teamHTML(d, 'a') + teamHTML(d, 'b') + (Math.max(g.a, g.b) === swap ? '<p class="note">Có đội chạm ' + swap + ' điểm: nhắc hai đội đổi sân.</p>' : '') +
      '<div class="bar"><button data-act="undo" data-focus="undo"' + (d.history.length ? '' : ' disabled') + '>Hoàn tác</button><button class="main" data-act="game-done" data-focus="game-done"' + (winner ? '' : ' disabled') + '>Kết thúc game</button></div>' + backHTML();
  }

  function resultHTML(d) {
    return '<div class="card">' + ['a', 'b'].map(function(s) { return '<p><strong>' + esc(d.match['names_' + s].join(' - ')) + '</strong>: ' + d.games.map(function(g) { return g[s]; }).join(' · ') + '</p>'; }).join('') + '</div>';
  }
  function winnerNames(d) {
    var wins = refNextStep(d.games, d.target, d.byTwo).wins;
    return d.match[wins.a > wins.b ? 'names_a' : 'names_b'].join(' - ');
  }

  function endHTML(d) {
    var next = refNextStep(d.games, d.target, d.byTwo), n = d.games.length;
    return h1('Xong game ' + n) + matchHeadHTML(d) + resultHTML(d) +
      (next.canSave ? '<p>' + (n === 1 ? 'Nếu trận chỉ đánh 1 game: ' : '') + '<strong>' + esc(winnerNames(d)) + '</strong> thắng trận.</p><button class="main wide" data-act="to-sign">Lưu trận</button>' : '<p>Mỗi đội thắng 1 game, cần đánh game 3.</p>') +
      (next.canContinue ? '<button class="wide' + (next.canSave ? '' : ' main') + '" data-act="next-game">Đánh tiếp game ' + (n + 1) + '</button>' : '') +
      '<button class="wide" data-act="reopen">Quay lại sửa game ' + n + '</button>';
  }

  function signHTML(d) {
    return h1('Người thắng ký') + matchHeadHTML(d) + resultHTML(d) + '<p>Thắng: <strong>' + esc(winnerNames(d)) + '</strong></p>' +
      '<canvas id="ref-sign" width="600" height="220" role="img" aria-label="Ô ký tên bằng ngón tay"></canvas><button class="wide" data-act="clear-sign">Ký lại</button>' +
      '<p class="meta">Nếu VĐV đã rời sân thì để trống cũng được.</p><button class="main wide" data-act="submit">Lưu và gửi điểm</button><button class="wide" data-act="back-end">Quay lại</button>';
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
    'rename': function() { saved.name = ''; },
    'court': function(e) { court = e.court; },
    'reload': function() { refresh(); },
    'retry': function(e) { saved.sheets.find(function(s) { return s.id === e.id; }).state = 'queued'; sendSheets(); },
    'match': function(e) {
      saved.draft = { match: matchList().find(function(m) { return m.id === e.id; }), code: code, id: randomId(), target: 11, byTwo: true, step: 'setup', games: [], current: null, history: [] };
      keepAwake();
    },
    'cancel': function(e, d) { if (!(d.games.length || (d.current && d.current.a + d.current.b)) || confirm('Bỏ trận này? Điểm đang chấm sẽ mất.')) saved.draft = null; },
    'target': function(e, d) { d.target = Number(e.target); },
    'by-two': function(e, d) { d.byTwo = !d.byTwo; },
    'setup-done': function(e, d) { newGame(d); },
    'first': function(e, d) { d.current['first_' + e.side] = Number(e.index); },
    'place-done': function(e, d) { d.step = 'score'; },
    'point': function(e, d) {
      var by = Number(e.by), g = d.current;
      if (by > 0 ? refGameWinner(g.a, g.b, d.target, d.byTwo) : !g[e.side]) return;
      change(d, function(c) { c[e.side] += by; });
    },
    'tick': function(e, d) { change(d, function(c) { var n = Number(e.n); c[e.field] = c[e.field] === n ? n - 1 : n; }); },
    'undo': function(e, d) { if (d.history.length) { d.current = JSON.parse(d.history.pop()); say(d.current.a + ' – ' + d.current.b); } },
    'game-done': function(e, d) {
      if (!refGameWinner(d.current.a, d.current.b, d.target, d.byTwo)) return;
      d.games.push(d.current);
      d.step = 'end';
    },
    'reopen': function(e, d) { d.current = d.games.pop(); d.step = 'score'; },
    'next-game': function(e, d) { newGame(d); },
    'to-sign': function(e, d) { d.step = 'sign'; },
    'back-end': function(e, d) { d.step = 'end'; },
    'clear-sign': function() {},
    'submit': function(e, d) {
      var next = refNextStep(d.games, d.target, d.byTwo);
      if (!confirm('Trận này đánh ' + d.games.length + ' game. ' + winnerNames(d) + ' thắng ' + (d.games.length === 1 ? refGamesText(d.games) : Math.max(next.wins.a, next.wins.b) + '–' + Math.min(next.wins.a, next.wins.b) + ' (' + refGamesText(d.games) + ')') + '. Lưu?')) return;
      var picture = signed ? document.getElementById('ref-sign').toDataURL('image/png') : null;
      var sheet = {
        code: d.code, match_id: d.match.id, team_a_id: d.match.team_a_id, team_b_id: d.match.team_b_id, target: d.target, win_by_two: d.byTwo, games: d.games,
        referee: saved.name, signature: picture && picture.length <= 60000 ? picture : null, status: 'new', created_at: new Date().toISOString()
      };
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
    document.getElementById('ref-list').innerHTML = listHTML(matchList().filter(function(m) { return !m.done && !isReported(m.id); }));
  });
  app.addEventListener('keydown', function(e) { if (e.key === 'Enter' && e.target.id === 'ref-name') app.querySelector('[data-act="name"]').click(); });

  // The screen must not go dark between two points.
  function keepAwake() { if (navigator.wakeLock && saved.draft) navigator.wakeLock.request('screen').catch(function() {}); }

  async function refresh() {
    await loadBoard();
    if (screen !== 'name' && screen !== 'sign') render();
    await sendSheets();
  }

  async function start() {
    await loadBoard();
    render();
    keepAwake();
    sendSheets();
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
