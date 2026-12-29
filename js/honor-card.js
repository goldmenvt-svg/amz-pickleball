// Draws the congratulation images of a finished event on a canvas. Shared by admin.html and so-do.html.
// The medals are ready-made pictures; names, slogans and results are written here so Vietnamese is always right.

/* global window, document, Image, setTimeout, URL */

(function() {
  var METALS = {
    1: { word: 'VÔ ĐỊCH', src: 'vang', size: 250, top: 0, ball: [512, 495, 214], base: '#000c2c', edge: '#4a2a00', event: '#ffd95e', slogan: '#ffe9a3', glow: 'rgba(180,120,20,0.3)',
      stops: ['#fffbe0', '#ffe27a', '#f2b51d', '#8f5a00', '#e9a814', '#fff3b0'] },
    2: { word: 'Á QUÂN', src: 'bac', size: 236, top: -50, ball: [511, 451, 182], base: '#00124f', edge: '#0a2a66', event: '#7fe3ff', slogan: '#d9f4ff', glow: 'rgba(20,110,255,0.55)',
      stops: ['#ffffff', '#f3f9ff', '#c4d6ea', '#6d86a6', '#dbe8f6', '#ffffff'] },
    3: { word: 'HẠNG BA', src: 'dong', size: 180, top: -50, ball: [510, 446, 195], base: '#160003', edge: '#2c0c02', event: '#ffb987', slogan: '#ffd9c0', glow: 'rgba(150,60,20,0.28)',
      stops: ['#fff0e2', '#f3b98e', '#d0804c', '#6e3212', '#c97a48', '#ffdcc2'] }
  };
  var SLOGANS = {
    1: ['Hai tay vợt, một ngôi vương!', 'Đúng người đồng đội, chạm đỉnh vinh quang!', 'Cùng nhau ra sân, cùng nhau đăng quang!'],
    2: ['Cháy hết mình đến điểm cuối cùng!', 'Một bước nữa là đỉnh, hẹn mùa sau!', 'Chiến đấu đẹp, tự hào từng điểm!'],
    3: ['Bền bỉ từng điểm, tự hào bước lên bục!', 'Lên bục hôm nay, bứt phá ngày mai!', 'Không bỏ cuộc, có tên trên bục!']
  };
  var SOLO = { 1: ['Một tay vợt, một ngôi vương!', 'Bản lĩnh đến điểm cuối, chạm đỉnh vinh quang!'] };
  var TITLE = '900 extra-condensed $px Archivo', loaded = {};

  function slogans(team) { return team.rank === 1 && team.names.length === 1 ? SOLO[1] : SLOGANS[team.rank]; }
  // Teams of one rank should not all get the same line.
  function sloganFor(team, turn) {
    var list = slogans(team), sum = turn || 0;
    team.names.join('').split('').forEach(function(ch) { sum += ch.charCodeAt(0); });
    return list[sum % list.length];
  }
  function rankName(team, joint) { return team.rank === 1 ? 'Vô địch' : team.rank === 2 ? 'Á quân' : joint ? 'Đồng hạng ba' : 'Hạng ba'; }

  function picture(src) {
    var img = new Image();
    img.src = src;
    return img.decode().then(function() { return img; });
  }
  function fonts() {
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62,900&family=Be+Vietnam+Pro:ital,wght@0,600;0,700;0,800;1,700&display=swap';
    var css = new Promise(function(resolve) { link.onload = link.onerror = resolve; });
    document.head.appendChild(link);
    var letters = 'VÔ ĐỊCH Á QUÂN ĐỒNG HẠNG BA Nguyễn Trần Thị Đặng Hữu ẶẴỐỬỸ ặẵốửỹđơư 0123456789–|';
    var all = css.then(function() {
      return Promise.all([TITLE, '600 $px "Be Vietnam Pro"', '700 $px "Be Vietnam Pro"', '800 $px "Be Vietnam Pro"', 'italic 700 $px "Be Vietnam Pro"'].map(function(font) {
        return document.fonts.load(font.replace('$', 40), letters);
      }));
    }).catch(function() {});
    return Promise.race([all, new Promise(function(resolve) { setTimeout(resolve, 6000); })]);
  }
  function once(name, start) {
    if (!loaded[name]) {
      loaded[name] = start();
      loaded[name].catch(function() { delete loaded[name]; });
    }
    return loaded[name];
  }
  function assets(teams) {
    var art = {};
    function get(key, src) { return once(src, function() { return picture(src); }).then(function(img) { art[key] = img; }); }
    return Promise.all([once('fonts', fonts), get('logo', '/logo.webp')].concat(teams.map(function(t) { return get(t.rank, '/images/vinh-danh/' + METALS[t.rank].src + '.webp'); })))
      .then(function() { return art; });
  }

  function metal(c, y, h, m) {
    var g = c.createLinearGradient(0, y, 0, y + h);
    [0, 0.28, 0.5, 0.56, 0.74, 1].forEach(function(p, i) { g.addColorStop(p, m.stops[i]); });
    return g;
  }
  function fit(c, text, font, size, max) {
    do { c.font = font.replace('$', size); size -= 2; } while (c.measureText(text).width > max && size > 18);
    return size + 2;
  }
  function title(c, text, x, y, size, max, m) {
    c.textAlign = 'center';
    c.lineJoin = 'round';
    size = fit(c, text, TITLE, size, max);
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.75)'; c.shadowBlur = 34; c.shadowOffsetY = 16;
    c.fillStyle = m.edge;
    c.fillText(text, x, y + 8);
    c.restore();
    c.strokeStyle = m.edge;
    c.lineWidth = 6;
    for (var i = 12; i > 0; i--) c.strokeText(text, x, y + i);
    c.lineWidth = 9;
    c.strokeText(text, x, y);
    c.strokeStyle = m.stops[0];
    c.lineWidth = 4;
    c.strokeText(text, x, y);
    c.fillStyle = metal(c, y - size * 0.76, size * 0.8, m);
    c.fillText(text, x, y);
  }
  function line(c, text, x, y, size, weight, color, max, align) {
    c.textAlign = align || 'center';
    fit(c, text, weight + ' $px "Be Vietnam Pro"', size, max);
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 14; c.shadowOffsetY = 3;
    c.fillStyle = color;
    c.fillText(text, x, y);
    c.restore();
  }
  function rule(c, x, y, w, m) {
    [-1, 1].forEach(function(side) {
      var g = c.createLinearGradient(x, 0, x + side * w, 0);
      g.addColorStop(0, m.stops[1]);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(side > 0 ? x + 16 : x - w, y - 1.5, w - 16, 3);
    });
    c.fillStyle = m.stops[1];
    c.save(); c.translate(x, y); c.rotate(Math.PI / 4); c.fillRect(-6, -6, 12, 12); c.restore();
  }
  function disc(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, 7); }
  function logoAt(c, img, x, y, size) {
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 18;
    c.fillStyle = '#fff'; disc(c, x, y, size / 2 + 3); c.fill();
    c.restore();
    c.save(); disc(c, x, y, size / 2); c.clip(); c.drawImage(img, x - size / 2, y - size / 2, size, size); c.restore();
  }
  function flipped(c, img, axis, w, h) { c.save(); c.translate(0, axis); c.scale(1, -1); c.drawImage(img, 0, 0, w, h); c.restore(); }

  // The athlete's own photo takes the place of the ball, under the crown.
  function portrait(c, m, rank, top, k, photo) {
    var x = m.ball[0] * k, y = m.ball[1] * k + top, r = m.ball[2] * k, img = photo.img;
    c.save();
    if (rank === 1) {
      c.beginPath();
      c.moveTo(0, 2000); c.lineTo(0, top + 330 * k); c.lineTo(366 * k, top + 326 * k);
      c.quadraticCurveTo(510 * k, top + 240 * k, 656 * k, top + 326 * k);
      c.lineTo(1080, top + 330 * k); c.lineTo(1080, 2000);
      c.clip();
    }
    c.fillStyle = metal(c, y - r, 2 * r, m); disc(c, x, y, r + 3); c.fill();
    disc(c, x, y, r - 13); c.clip();
    c.fillStyle = '#c9d9ea'; c.fillRect(x - r, y - r, 2 * r, 2 * r);
    var scale = 2 * r / Math.min(img.width, img.height) * photo.zoom, w = img.width * scale, h = img.height * scale;
    c.drawImage(img, x - r - (w - 2 * r) * photo.x, y - r - (h - 2 * r) * photo.y, w, h);
    c.restore();
  }

  function footer(d) { return [d.tournament, d.date, 'amzpickleball.vn'].filter(Boolean).join('  |  '); }

  // d: { team, joint, event, tournament, date, slogan, person (index or -1), photo, story }
  function card(canvas, d, art) {
    var W = 1080, H = d.story ? 1920 : 1350, tall = d.story, team = d.team, m = METALS[team.rank], x = W / 2, img = art[team.rank];
    canvas.width = W; canvas.height = H;
    var c = canvas.getContext('2d'), k = W / img.width, h = img.height * k, top = tall ? 130 : m.top, g;
    c.fillStyle = m.base; c.fillRect(0, 0, W, H);
    c.drawImage(img, 0, top, W, h);
    if (tall) {
      flipped(c, img, top, W, h);
      g = c.createLinearGradient(0, 0, 0, top + 60);
      g.addColorStop(0, m.base); g.addColorStop(0.56, m.base); g.addColorStop(1, m.base + '00');
      c.fillStyle = g; c.fillRect(0, 0, W, top + 60);
    }
    var y = tall ? 1010 : 812;
    c.save();
    c.globalAlpha = 0.94;
    g = c.createLinearGradient(0, y - 60, 0, y + 60);
    g.addColorStop(0, m.base + '00'); g.addColorStop(1, m.base);
    c.fillStyle = g; c.fillRect(0, y - 60, W, H);
    c.restore();
    g = c.createRadialGradient(x, y + 250, 30, x, y + 250, 560);
    g.addColorStop(0, m.glow); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0, y - 40, W, H);
    if (d.photo) portrait(c, m, team.rank, top, k, d.photo);
    if (tall) logoAt(c, art.logo, x, H - 300, 140); else logoAt(c, art.logo, 84, 84, 108);

    title(c, d.joint ? 'ĐỒNG HẠNG BA' : m.word, x, y, m.size, W - 90, m);
    y += tall ? 116 : 104;
    line(c, d.event, x, y, 44, 700, m.event, W - 140);
    var names = team.names, me = names.length === 1 ? 0 : d.person;
    if (me >= 0) {
      y += names.length > 1 ? 104 : 124;
      line(c, names[me], x, y, 88, 800, '#fff', W - 100);
      if (names.length > 1) line(c, 'cùng ' + names[1 - me], x, y += 64, 40, 600, '#fff', W - 140); else y += 40;
    } else names.forEach(function(name, i) { line(c, name, x, y += i ? 82 : 88, 76, 800, '#fff', W - 100); });
    rule(c, x, y += tall ? 60 : 36, 330, m);
    line(c, d.slogan, x, y += tall ? 72 : 58, 42, 'italic 700', m.slogan, W - 120);
    line(c, team.fact, x, y += tall ? 62 : 46, 30, 600, '#fff', W - 140);
    line(c, footer(d), x, tall ? H - 180 : H - 32, 28, 600, '#fff', W - 90);
  }

  // One poster for the whole event. d: { teams, joint, event, tournament, date }
  function board(canvas, d, art) {
    var W = 1080, H = 1350, x = W / 2, m = METALS[1], first = d.teams[0], g;
    canvas.width = W; canvas.height = H;
    var c = canvas.getContext('2d');
    g = c.createRadialGradient(x, 300, 40, x, 300, 760);
    g.addColorStop(0, '#3a2c10'); g.addColorStop(0.45, '#06163c'); g.addColorStop(1, m.base);
    c.fillStyle = g; c.fillRect(0, 0, W, H);

    var sky = document.createElement('canvas');
    sky.width = W; sky.height = 300;
    var s = sky.getContext('2d');
    s.drawImage(art[1], 0, 0, 1024, 284, 0, 0, W, 300);
    s.globalCompositeOperation = 'destination-in';
    g = s.createLinearGradient(0, 40, 0, 290); g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)');
    s.fillStyle = g; s.fillRect(0, 0, W, 300);
    s.globalCompositeOperation = 'destination-out';
    g = s.createRadialGradient(x, 150, 180, x, 150, 360); g.addColorStop(0, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)');
    s.fillStyle = g; s.fillRect(0, 0, W, 300);
    c.save();
    c.globalCompositeOperation = 'lighten';
    c.globalAlpha = 0.55; c.drawImage(sky, 0, 0);
    c.globalAlpha = 1; c.drawImage(art[1], (W - 635) / 2, 0, 635, 952);
    c.restore();

    logoAt(c, art.logo, 84, 84, 108);
    title(c, m.word, x, 600, 170, 800, m);
    line(c, d.event, x, 672, 38, 700, m.event, 900);
    first.names.forEach(function(name, i) { line(c, name, x, (first.names.length > 1 ? 746 : 780) + i * 70, 62, 800, '#fff', 980); });
    line(c, sloganFor(first), x, 870, 34, 'italic 700', m.slogan, 900);
    d.teams.slice(1, 4).forEach(function(team, i) {
      var r = METALS[team.rank], y = 906 + i * 130, silver = team.rank === 2, b = r.ball;
      g = c.createLinearGradient(50, 0, W - 50, 0);
      g.addColorStop(0, silver ? '#1d62d8' : '#6b2a10'); g.addColorStop(1, silver ? '#062a80' : '#2a0c06');
      c.fillStyle = g; c.beginPath(); c.roundRect(50, y, W - 100, 116, 24); c.fill();
      c.strokeStyle = r.stops[silver ? 0 : 2]; c.lineWidth = silver ? 3.5 : 2; c.stroke();
      c.save(); disc(c, 120, y + 58, 45); c.clip(); c.drawImage(art[team.rank], b[0] - b[2], b[1] - b[2], 2 * b[2], 2 * b[2], 75, y + 13, 90, 90); c.restore();
      c.textAlign = 'left';
      var label = rankName(team, d.joint).toUpperCase();
      fit(c, label, TITLE, silver ? 58 : 46, 225);
      c.fillStyle = silver ? metal(c, y + 30, 56, r) : r.stops[1];
      c.fillText(label, 186, y + 76);
      line(c, team.names.join(' - '), 432, y + 71, 35, 700, '#fff', 568, 'left');
    });
    line(c, footer(d), x, H - 26, 27, 600, '#fff', W - 90);
  }

  // Resolves to a JPEG blob: phones open and share it everywhere.
  function render(draw, d) {
    return assets(d.team ? [d.team] : d.teams).then(function(art) {
      var canvas = document.createElement('canvas');
      draw(canvas, d, art);
      return new Promise(function(resolve, reject) { canvas.toBlob(function(blob) { if (blob) resolve(blob); else reject(new Error('no image')); }, 'image/jpeg', 0.92); });
    });
  }

  // One finished event as published: { event, joint, teams: [{ rank, names, fact }] } plus the tournament's name and date.
  function info(honor, tournament, date) { return { event: honor.event, joint: honor.joint, teams: honor.teams, tournament: tournament, date: date }; }

  function save(blob, name) {
    var a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function() { URL.revokeObjectURL(url); }, 60000);
  }
  function fileName(text) { return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.jpg'; }

  window.HonorCard = {
    info: info, rankName: rankName, sloganFor: sloganFor, save: save, fileName: fileName,
    board: function(d) { return render(board, d); },
    card: function(d) { return render(card, Object.assign({ person: -1, photo: null, story: false }, d, { joint: d.joint && d.team.rank === 3, slogan: d.slogan || sloganFor(d.team) })); }
  };
})();
