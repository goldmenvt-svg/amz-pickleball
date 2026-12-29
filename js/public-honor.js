// Winners on so-do.html: athletes tap their name, may add their own photo, then share or save the picture.
// The photo is only drawn on this phone; it is never uploaded.

/* global window, document, navigator, Image, File, URL, setTimeout, clearTimeout, HonorCard */

(function() {
  var info = null, state = null, blob = null, url = '', turn = 0, timer = 0;
  function el(id) { return document.getElementById(id); }
  function esc(text) { return String(text).replace(/[&<>"']/g, function(c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function pressed(id, value) { el(id).querySelectorAll('button').forEach(function(b) { b.setAttribute('aria-pressed', String(b.dataset.value === String(value))); }); }

  // key: the event's id, so a tap finds its team again after the page has refreshed itself.
  function html(honor, key) {
    if (!honor) return '';
    return '<section class="honors"><h2>Vinh danh</h2><p>Bấm tên của bạn để lấy ảnh đăng Facebook, Zalo.</p><div class="podium">' + honor.teams.map(function(team, t) {
      return '<article class="honor rank-' + Number(team.rank) + '"><h3>' + HonorCard.rankName(team, honor.joint) + '</h3>' + team.names.map(function(name, i) {
        return '<button type="button" data-honor="' + esc(key + '/' + t + '/' + i) + '">' + esc(name) + '</button>';
      }).join('') + '<p>' + esc(team.fact) + '</p></article>';
    }).join('') + '</div></section>';
  }

  function current() { return state.info.teams[state.team]; }
  function person() { return state.person < 0 ? current().names.join(' - ') : current().names[state.person]; }

  function draw() {
    var now = ++turn, team = current(), slogan = HonorCard.sloganFor(team, state.slogan), rank = HonorCard.rankName(team, state.info.joint);
    el('card-note').textContent = 'Đang làm ảnh…';
    HonorCard.card(Object.assign({}, state.info, { team: team, person: state.person, slogan: slogan, story: state.story, photo: state.photo && { img: state.photo, zoom: el('card-zoom').value / 100, x: el('card-x').value / 100, y: el('card-y').value / 100 } })).then(function(made) {
      if (now !== turn) return;
      if (url) URL.revokeObjectURL(url);
      blob = made;
      url = el('card-picture').src = URL.createObjectURL(made);
      el('card-picture').alt = rank + ', ' + person() + ', ' + state.info.event + '. ' + slogan;
      el('card-note').textContent = '';
      el('card-save').disabled = el('card-share').disabled = false;
    }).catch(function() { if (now === turn) el('card-note').textContent = 'Chưa làm được ảnh. Hãy kiểm tra mạng rồi thử lại.'; });
  }
  function soon() { clearTimeout(timer); timer = setTimeout(draw, 120); }
  function file() { return new File([blob], HonorCard.fileName(HonorCard.rankName(current(), state.info.joint) + ' ' + person()), { type: 'image/jpeg' }); }

  function open(key) {
    var part = key.split('/'), honor = info.honors[part[0]];
    state = { key: key, info: HonorCard.info(honor, info.name, info.date), team: Number(part[1]), person: Number(part[2]), slogan: 0, story: false, photo: null };
    var names = current().names;
    el('card-who').hidden = names.length < 2;
    el('card-who').innerHTML = names.map(function(name, i) { return '<button type="button" data-value="' + i + '">' + esc(name) + '</button>'; }).join('') + '<button type="button" data-value="-1">Cả đội</button>';
    pressed('card-who', state.person);
    pressed('card-size', 'post');
    el('card-adjust').hidden = true;
    el('card-picture').removeAttribute('src');
    el('card-save').disabled = el('card-share').disabled = true;
    var test = new File(['x'], 'x.jpg', { type: 'image/jpeg' });
    el('card-share').hidden = !(navigator.canShare && navigator.canShare({ files: [test] }));
    el('card-dialog').showModal();
    draw();
  }

  // Phone photos are far larger than the picture needs; a small copy keeps the sliders quick.
  function readPhoto(chosen) {
    var img = new Image(), from = URL.createObjectURL(chosen);
    img.src = from;
    return img.decode().then(function() {
      var k = Math.min(1, 1400 / Math.min(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c;
    }).finally(function() { URL.revokeObjectURL(from); });
  }

  el('card-photo').addEventListener('change', function() {
    var chosen = this.files[0], mine = state;
    this.value = '';
    if (!chosen) return;
    readPhoto(chosen).then(function(photo) {
      if (mine !== state) return;
      state.photo = photo;
      el('card-zoom').value = 100; el('card-x').value = 50; el('card-y').value = 30;
      el('card-adjust').hidden = false;
      draw();
    }).catch(function() { el('card-note').textContent = 'Không mở được ảnh này. Hãy chọn ảnh JPG hoặc PNG.'; });
  });
  ['card-zoom', 'card-x', 'card-y'].forEach(function(id) { el(id).addEventListener('input', soon); });

  el('card-dialog').addEventListener('click', function(e) {
    var button = e.target.closest('button');
    if (e.target === this) { this.close(); return; }
    if (!button) return;
    if (button.parentNode.id === 'card-who') { state.person = Number(button.dataset.value); pressed('card-who', state.person); draw(); }
    else if (button.parentNode.id === 'card-size') { state.story = button.dataset.value === 'story'; pressed('card-size', button.dataset.value); draw(); }
    else if (button.id === 'card-slogan') { state.slogan++; draw(); }
    else if (button.id === 'card-plain') { state.photo = null; el('card-adjust').hidden = true; el('card-photo').focus(); draw(); }
    else if (button.id === 'card-save') HonorCard.save(blob, file().name);
    else if (button.id === 'card-share') navigator.share({ files: [file()] }).catch(function(err) { if (err.name !== 'AbortError') el('card-note').textContent = 'Không mở được mục chia sẻ. Hãy bấm "Tải ảnh" rồi đăng từ thư viện ảnh.'; });
    else if (button.id === 'card-close') this.close();
  });
  el('card-dialog').addEventListener('close', function() {
    turn++;
    var back = Array.from(document.querySelectorAll('[data-honor]')).find(function(b) { return b.dataset.honor === state.key; });
    if (back) back.focus();
  });
  el('view').addEventListener('click', function(e) {
    var button = e.target.closest('[data-honor]');
    if (button) open(button.dataset.honor);
  });

  window.PublicHonor = { html: html, use: function(data) { info = data; } };
})();
