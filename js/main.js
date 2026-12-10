    document.querySelectorAll('link[data-async-css]').forEach(function(l) { l.media = 'all'; });

    function escapeHTML(str) {
      var d = document.createElement('div');
      d.textContent = str == null ? '' : String(str);
      return d.innerHTML;
    }
    var PHONE_RE = /(03|05|07|08|09)\d{8}/;
    function validPhone(p) { return PHONE_RE.test(String(p).replace(/\s/g, '')); }

    function isOpenEventStatus(status) {
      var s = String(status || '').trim().toLowerCase();
      return s === 'mở đăng ký' || s === 'open';
    }
    function isUpcomingEventStatus(status) {
      var s = String(status || '').trim().toLowerCase();
      return isOpenEventStatus(status) || s === 'sắp mở' || s === 'upcoming';
    }
    function displayEventStatus(status) {
      if (isOpenEventStatus(status)) return 'Mở đăng ký';
      var s = String(status || '').trim();
      if (s.toLowerCase() === 'upcoming') return 'Sắp mở';
      return s || 'Sắp diễn ra';
    }

    var prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    function trapTab(e, container) {
      if (e.key !== 'Tab' || !container) return;
      var items = Array.prototype.filter.call(container.querySelectorAll(FOCUSABLE), function(el) {
        return el.offsetParent !== null || el.classList.contains('visually-hidden');
      });
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    function setPageInert(on, keep) {
      Array.prototype.forEach.call(document.body.children, function(el) {
        if (el.tagName === 'SCRIPT' || el.id === 'regOverlay' || el === keep) return;
        if (on) el.setAttribute('inert', ''); else el.removeAttribute('inert');
      });
    }

    function fetchWithTimeout(url, ms) {
      var ctrl = new AbortController();
      var timer = setTimeout(function() { ctrl.abort(); }, ms || 5000);
      return fetch(url, { signal: ctrl.signal }).finally(function() { clearTimeout(timer); });
    }

    function shareEvent(btn) {
      var title = btn.dataset.title || 'AMZ Pickleball';
      var dateStr = btn.dataset.date ? ' (' + btn.dataset.date + ')' : '';
      var text = title + dateStr + ' | AMZ Pickle Ball Club';
      var url = 'https://amzpickleball.vn/#events';
      if (navigator.share) {
        navigator.share({ title: title, text: text, url: url }).catch(function() {});
      } else {
        var fbUrl = 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url) + '&quote=' + encodeURIComponent(text);
        window.open(fbUrl, '_blank', 'width=600,height=400');
      }
    }

    // ═══ NAVIGATION & SCROLL REVEAL ═══
    const nav = document.getElementById('nav');
    const backToTop = document.getElementById('backToTop');
    if (backToTop) {
      backToTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    }

    const hamburger = document.getElementById('hamburger');
    const mobileMenu = document.getElementById('mobileMenu');
    function setMobileMenu(open, returnFocus) {
      hamburger.classList.toggle('open', open);
      mobileMenu.classList.toggle('open', open);
      hamburger.setAttribute('aria-expanded', open ? 'true' : 'false');
      hamburger.setAttribute('aria-label', open ? 'Đóng menu' : 'Mở menu');
      document.body.style.overflow = open ? 'hidden' : '';
      document.querySelectorAll('main, footer').forEach(el => {
        if (open) el.setAttribute('inert', ''); else el.removeAttribute('inert');
      });
      if (open) {
        const firstLink = mobileMenu.querySelector('.mobile-link');
        if (firstLink) firstLink.focus();
      } else if (returnFocus) {
        hamburger.focus();
      }
    }
    hamburger.addEventListener('click', () => setMobileMenu(!mobileMenu.classList.contains('open'), true));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && mobileMenu.classList.contains('open')) setMobileMenu(false, true);
    });
    document.querySelectorAll('.mobile-link, .mobile-menu .btn').forEach(link => {
      link.addEventListener('click', () => setMobileMenu(false, false));
    });

    document.querySelectorAll('.nav-links > .nav-item').forEach(item => {
      const trigger = item.querySelector(':scope > a');
      if (!trigger || !item.querySelector('.nav-dropdown')) return;
      trigger.addEventListener('click', (e) => {
        if (!item.classList.contains('open')) {
          e.preventDefault();
          document.querySelectorAll('.nav-item.open').forEach(o => { if (o !== item) o.classList.remove('open'); });
          item.classList.add('open');
        }
      });
    });
    document.addEventListener('click', (e) => {
      document.querySelectorAll('.nav-item.open').forEach(item => {
        if (!item.contains(e.target)) item.classList.remove('open');
      });
    });

    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });

    document.querySelectorAll('.reveal, .reveal-left, .reveal-right').forEach(el => {
      observer.observe(el);
    });

    // Scoreboard count-up for [data-count] stats (runs once, skipped for reduced motion)
    if (!prefersReducedMotion) {
      const countObs = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          countObs.unobserve(entry.target);
          const el = entry.target;
          const target = parseInt(el.dataset.count, 10);
          if (!target) return;
          const start = performance.now();
          const step = (now) => {
            const t = Math.min(1, (now - start) / 900);
            el.textContent = Math.round(target * (1 - Math.pow(1 - t, 3)));
            if (t < 1) requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        });
      }, { threshold: 0.6 });
      document.querySelectorAll('[data-count]').forEach(el => countObs.observe(el));
    }

    const sections = document.querySelectorAll('section[id]');
    const navLinks = document.querySelectorAll('.nav-links a');
    let scrollTicking = false;
    window.addEventListener('scroll', () => {
      if (!scrollTicking) {
        requestAnimationFrame(() => {
          var sy = window.scrollY;
          nav.classList.toggle('scrolled', sy > 20);
          if (backToTop) backToTop.classList.toggle('visible', sy > 400);
          let current = '';
          sections.forEach(s => {
            if (sy >= s.offsetTop - 140) current = s.id;
          });
          navLinks.forEach(a => {
            a.classList.toggle('active', a.getAttribute('href').replace('#', '') === current);
          });
          scrollTicking = false;
        });
        scrollTicking = true;
      }
    }, { passive: true });

    // ─── SMART BOOKING WIZARD ───
    (function () {
      var bd = { type: '', date: '', time: '', players: '', name: '', phone: '', email: '', notes: '' };
      var step = 1;
      var DAYS = ['CN','T.2','T.3','T.4','T.5','T.6','T.7'];
      var MONTHS = ['Th1','Th2','Th3','Th4','Th5','Th6','Th7','Th8','Th9','Th10','Th11','Th12'];
      var SVC_LABEL = {
        'dat-san': 'Thuê sân',
        'dang-ky-hoc': 'Tập luyện nhóm',
        'coaching': 'Coaching 1-on-1',
        'dang-ky-giai': 'Thi đấu giải',
        'membership': 'Social Club',
        'khac': 'Tư vấn khác'
      };

      function normalizeTimeStr(t) {
        if (!t) return '';
        var s = String(t).trim();
        return s.indexOf(':') === -1 ? (s.padStart(2, '0') + ':00') : s;
      }

      function nextHourStr(t) {
        var norm = normalizeTimeStr(t);
        if (!norm) return '';
        var parts = norm.split(':');
        var h = (parseInt(parts[0], 10) + 1) % 24;
        var m = parts[1] || '00';
        return String(h).padStart(2, '0') + ':' + m;
      }

      function goTo(n, dir) {
        var prev = document.getElementById('bw-panel-' + step);
        var next = document.getElementById('bw-panel-' + n);
        if (!next) return;
        if (prev) prev.classList.remove('active', 'bw-back');
        next.classList.remove('bw-back');
        if (dir === 'back') next.classList.add('bw-back');
        next.classList.add('active');
        step = n;
        updateStepper();
        var wiz = document.getElementById('bookingWizard');
        if (wiz) { var r = wiz.getBoundingClientRect(); if (r.top < 80) wiz.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      }

      function updateStepper() {
        document.querySelectorAll('.bw-step').forEach(function(el) {
          var s = parseInt(el.dataset.step, 10);
          el.classList.remove('active', 'done');
          if (s === step) el.classList.add('active');
          else if (s < step) el.classList.add('done');
          el.querySelector('.bw-step-dot').textContent = s < step ? '✓' : String(s);
        });
      }

      document.querySelectorAll('.bw-service-card').forEach(function(card) {
        card.addEventListener('click', function() {
          bd.type = this.dataset.service;
          if (bd.type === 'dang-ky-giai') {
            bd.type = '';
            var ev = document.getElementById('events');
            if (ev) ev.scrollIntoView({ behavior: 'smooth' });
            showToast('Chọn giải đấu bên dưới để đăng ký');
            return;
          }
          document.querySelectorAll('.bw-service-card').forEach(function(c) { c.classList.remove('selected'); });
          this.classList.add('selected');
          setTimeout(function() { goTo(bd.type === 'dat-san' ? 2 : 3); }, 180);
        });
      });

      function buildDates() {
        var strip = document.getElementById('bwDateStrip');
        if (!strip) return;
        strip.innerHTML = '';
        var now = new Date();
        for (var i = 0; i < 14; i++) {
          var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
          var dow = d.getDay();
          var isWE = dow === 0 || dow === 6;
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'bw-date-btn' + (isWE ? ' weekend' : '');
          btn.dataset.date = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
          btn.innerHTML = '<span class="bw-date-day">' + (i === 0 ? 'Hôm nay' : DAYS[dow]) + '</span>' +
                          '<span class="bw-date-num">' + d.getDate() + '</span>' +
                          '<span class="bw-date-mon">' + MONTHS[d.getMonth()] + '</span>';
          btn.addEventListener('click', function() {
            document.querySelectorAll('.bw-date-btn').forEach(function(b) { b.classList.remove('selected'); });
            this.classList.add('selected');
            bd.date = this.dataset.date;
            refreshSlots();
          });
          strip.appendChild(btn);
        }
      }

      function refreshSlots() {
        var now = new Date();
        var today = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0');
        document.querySelectorAll('.bw-slot-btn').forEach(function(btn) {
          if (btn.id === 'bwCustomTimeBtn') return;
          btn.classList.remove('disabled');
          if (bd.date === today && parseInt(btn.dataset.time, 10) <= now.getHours()) {
            btn.classList.add('disabled');
            if (btn.classList.contains('selected')) { btn.classList.remove('selected'); bd.time = ''; }
          }
        });
      }

      document.querySelectorAll('.bw-slot-btn').forEach(function(btn) {
        btn.addEventListener('click', function() {
          if (this.classList.contains('disabled')) return;
          var isCustom = this.id === 'bwCustomTimeBtn';
          document.querySelectorAll('.bw-slot-btn').forEach(function(b) { b.classList.remove('selected'); });
          this.classList.add('selected');
          var wrap = document.getElementById('bwCustomTimeWrap');
          if (isCustom) {
            wrap.style.display = '';
            bd.time = normalizeTimeStr(document.getElementById('bwCustomTimeInput').value || '');
          } else {
            wrap.style.display = 'none';
            bd.time = normalizeTimeStr(this.dataset.time);
          }
        });
      });

      document.getElementById('bwCustomTimeInput').addEventListener('change', function() {
        bd.time = normalizeTimeStr(this.value);
      });

      document.querySelectorAll('.bw-players-btn').forEach(function(btn) {
        btn.addEventListener('click', function() {
          document.querySelectorAll('.bw-players-btn').forEach(function(b) { b.classList.remove('selected'); });
          this.classList.add('selected');
          bd.players = this.dataset.players;
        });
      });

      var bwBack2 = document.getElementById('bwBack2');
      var bwNext2 = document.getElementById('bwNext2');
      bwBack2 && bwBack2.addEventListener('click', function() { goTo(1, 'back'); });
      bwNext2 && bwNext2.addEventListener('click', function() {
        var hint = document.getElementById('bwTimeError');
        if (!bd.date || !bd.time) { if (hint) hint.classList.add('show'); return; }
        if (hint) hint.classList.remove('show');
        goTo(3);
      });

      var bwBack3 = document.getElementById('bwBack3');
      var bwNext3 = document.getElementById('bwNext3');
      bwBack3 && bwBack3.addEventListener('click', function() { goTo(bd.type === 'dat-san' ? 2 : 1, 'back'); });
      bwNext3 && bwNext3.addEventListener('click', function() {
        if (!validateStep3()) return;
        bd.name  = document.getElementById('bw-name').value.trim();
        bd.phone = document.getElementById('bw-phone').value.trim();
        bd.email = document.getElementById('bw-email').value.trim();
        bd.notes = document.getElementById('bw-notes').value.trim();
        buildSummary();
        goTo(4);
      });

      function validateStep3() {
        var name  = document.getElementById('bw-name').value.trim();
        var phone = document.getElementById('bw-phone').value.replace(/\s/g,'');
        var email = document.getElementById('bw-email').value.trim();
        var ok = true;
        function setErr(id, errId, bad) {
          var el = document.getElementById(id), er = document.getElementById(errId);
          if (!el || !er) return;
          el.classList.toggle('is-error', bad); er.classList.toggle('show', bad);
        }
        if (name.length < 2)    { setErr('bw-name','bw-err-name',true);  ok=false; } else setErr('bw-name','bw-err-name',false);
        if (!validPhone(phone)) { setErr('bw-phone','bw-err-phone',true); ok=false; } else setErr('bw-phone','bw-err-phone',false);
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setErr('bw-email','bw-err-email',true); ok=false; } else setErr('bw-email','bw-err-email',false);
        if (!ok) { var first = document.querySelector('#bw-panel-3 .is-error'); if (first) first.scrollIntoView({ behavior:'smooth', block:'center' }); }
        return ok;
      }

      ['bw-name','bw-phone','bw-email'].forEach(function(id) {
        var el = document.getElementById(id);
        if (el) el.addEventListener('blur', validateStep3);
      });

      function buildSummary() {
        var c = document.getElementById('bwSummary');
        if (!c) return;
        var rows = [];
        rows.push({ k: 'Dịch vụ', v: SVC_LABEL[bd.type] || bd.type, s: 1 });
        if (bd.type === 'dat-san') {
          if (bd.date) {
            var d = new Date(bd.date + 'T12:00:00');
            rows.push({ k: 'Ngày', v: DAYS[d.getDay()] + ', ' + d.getDate() + '/' + (d.getMonth()+1) + '/' + d.getFullYear(), s: 2 });
          }
          if (bd.time) {
            var startStr = normalizeTimeStr(bd.time);
            rows.push({ k: 'Khung giờ', v: startStr + ' - ' + nextHourStr(startStr), s: 2 });
          }
          if (bd.players) rows.push({ k: 'Số người', v: bd.players + ' người', s: 2 });
        }
        rows.push({ k: 'Họ tên', v: bd.name, s: 3 });
        rows.push({ k: 'Điện thoại', v: bd.phone, s: 3 });
        if (bd.email) rows.push({ k: 'Email', v: bd.email, s: 3 });
        if (bd.notes) rows.push({ k: 'Ghi chú', v: bd.notes, s: 3 });
        c.innerHTML = rows.map(function(r) {
          return '<div class="bw-summary-row">' +
            '<span class="bw-summary-key">' + escapeHTML(r.k) + '</span>' +
            '<span class="bw-summary-val">' + escapeHTML(r.v) + '</span>' +
            '<button type="button" class="bw-summary-edit" data-s="' + r.s + '">Sửa</button>' +
          '</div>';
        }).join('');
        c.querySelectorAll('.bw-summary-edit').forEach(function(btn) {
          btn.addEventListener('click', function() { goTo(parseInt(this.dataset.s, 10), 'back'); });
        });
      }

      var bwBack4 = document.getElementById('bwBack4');
      var bwSubmit = document.getElementById('bwSubmit');
      bwBack4 && bwBack4.addEventListener('click', function() { goTo(3, 'back'); });

      var _bwLastSubmit = 0;
      bwSubmit && bwSubmit.addEventListener('click', async function() {
        var now = Date.now();
        if (now - _bwLastSubmit < 30000) {
          var secs = Math.ceil((30000 - (now - _bwLastSubmit)) / 1000);
          var errEl2 = document.getElementById('bwFormError');
          if (errEl2) { errEl2.hidden = false; errEl2.textContent = 'Vui lòng chờ ' + secs + ' giây trước khi gửi lại.'; }
          return;
        }
        this.disabled = true; this.textContent = 'Đang gửi...';
        var errEl = document.getElementById('bwFormError');
        if (errEl) errEl.hidden = true;
        var fd = new FormData();
        fd.append('_subject', 'Đặt chỗ mới - AMZ Pickleball');
        fd.append('type', SVC_LABEL[bd.type] || bd.type);
        fd.append('name', bd.name); fd.append('phone', bd.phone);
        if (bd.email) fd.append('email', bd.email);
        if (bd.date)  fd.append('booking_date', bd.date);
        if (bd.time)  fd.append('booking_time', normalizeTimeStr(bd.time));
        if (bd.players) fd.append('players_count', bd.players);
        if (bd.notes) fd.append('message', bd.notes);
        try {
          var res = await fetch('https://formspree.io/f/xeebjkrz', { method:'POST', body:fd, headers:{Accept:'application/json'} });
          if (!res.ok) throw new Error('server');
        } catch(e) {
          this.disabled = false; this.textContent = 'Xác Nhận Đặt Lịch';
          if (errEl) { errEl.hidden = false; errEl.textContent = 'Gửi không thành công. Vui lòng thử lại hoặc gọi 0914 859 927.'; } return;
        }
        _bwLastSubmit = Date.now();
        var wiz = document.getElementById('bookingWizard');
        var suc = document.getElementById('bookingSuccess');
        var snEl = document.getElementById('successName');
        if (wiz) wiz.hidden = true;
        if (snEl) snEl.textContent = bd.name.split(' ').pop();
        if (bd.type === 'dat-san' && bd.date && bd.time) {
          var zBtn = document.getElementById('successZaloBtn');
          if (zBtn) zBtn.title = 'Nhắn Zalo về đặt sân ' + bd.date + ' ' + normalizeTimeStr(bd.time);
        }
        if (suc) { suc.hidden = false; suc.scrollIntoView({ behavior:'smooth', block:'center' }); }
      });

      var bwReset = document.getElementById('bwReset');
      bwReset && bwReset.addEventListener('click', function() {
        bd = { type:'', date:'', time:'', players:'', name:'', phone:'', email:'', notes:'' };
        document.querySelectorAll('.bw-service-card,.bw-date-btn,.bw-slot-btn,.bw-players-btn').forEach(function(el) { el.classList.remove('selected'); });
        ['bw-name','bw-phone','bw-email','bw-notes'].forEach(function(id) {
          var el = document.getElementById(id); if (el) { el.value=''; el.classList.remove('is-error'); }
        });
        document.querySelectorAll('.field-error').forEach(function(el) { el.classList.remove('show'); });
        var wiz = document.getElementById('bookingWizard'); var suc = document.getElementById('bookingSuccess');
        if (suc) suc.hidden = true; if (wiz) wiz.hidden = false;
        step = 1; goTo(1);
        if (wiz) wiz.scrollIntoView({ behavior:'smooth', block:'start' });
      });

      function showToast(msg) {
        var t = document.getElementById('bwToast');
        if (!t) { t = document.createElement('div'); t.id='bwToast'; t.className='redirect-toast'; document.body.appendChild(t); }
        t.textContent = msg; t.classList.add('show');
        setTimeout(function() { t.classList.remove('show'); }, 3000);
      }

      buildDates();
    })();

    // ─── EVENT REGISTRATION ───
    (function() {
      var overlay = document.getElementById('regOverlay');
      var form = document.getElementById('regForm');
      var formWrap = document.getElementById('regFormWrap');
      var successWrap = document.getElementById('regSuccessWrap');
      var catSelect = document.getElementById('reg-category');
      var partnerWrap = document.getElementById('regPartnerWrap');
      if (!overlay || !form) return;

      function syncPartner() {
        partnerWrap.style.display = catSelect.value.startsWith('Đôi') ? 'block' : 'none';
      }
      catSelect.addEventListener('change', syncPartner);

      var DEFAULT_CATEGORIES = Array.prototype.map.call(catSelect.options, function(o) { return { id: '', name: o.value }; });
      var FIRESTORE_DOCS_URL = 'https://firestore.googleapis.com/v1/projects/amz-pickleball/databases/(default)/documents';
      var FIRESTORE_QUERY_URL = FIRESTORE_DOCS_URL + ':runQuery';
      var catRequest = 0;
      var currentTournamentId = '';

      function setCategories(names, placeholder) {
        catSelect.innerHTML = '';
        if (placeholder) {
          var p = document.createElement('option');
          p.value = ''; p.textContent = placeholder;
          catSelect.appendChild(p);
        }
        names.forEach(function(n) {
          var o = document.createElement('option');
          o.value = n.name; o.textContent = n.name;
          o.dataset.eventId = n.id;
          catSelect.appendChild(o);
        });
        catSelect.disabled = !names.length;
        document.getElementById('regSubmitBtn').disabled = !names.length;
        syncPartner();
      }

      async function fetchOpenCategories(tournamentId) {
        var ctrl = new AbortController();
        var timer = setTimeout(function() { ctrl.abort(); }, 6000);
        try {
          var res = await fetch(FIRESTORE_QUERY_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ctrl.signal,
            body: JSON.stringify({ structuredQuery: {
              from: [{ collectionId: 'events' }],
              where: { compositeFilter: { op: 'AND', filters: [
                { fieldFilter: { field: { fieldPath: 'tournament_id' }, op: 'EQUAL', value: { stringValue: tournamentId } } },
                { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'open' } } }
              ] } }
            } })
          });
          if (!res.ok) throw new Error('Firestore HTTP ' + res.status);
          var rows = await res.json();
          return rows
            .filter(function(r) { return r.document && r.document.fields && r.document.fields.name; })
            .map(function(r) {
              return { id: r.document.name.split('/').pop(), name: String(r.document.fields.name.stringValue || '').trim() };
            })
            .filter(function(c) { return c.name; })
            .sort(function(a, b) { return a.name.localeCompare(b.name, 'vi'); });
        } finally {
          clearTimeout(timer);
        }
      }

      async function loadCategories(tournamentId) {
        var reqId = ++catRequest;
        currentTournamentId = tournamentId;
        if (!tournamentId) { setCategories(DEFAULT_CATEGORIES); return; }
        setCategories([], 'Đang tải nội dung…');
        var names;
        try {
          names = await fetchOpenCategories(tournamentId);
        } catch (e) {
          names = null;
        }
        if (reqId !== catRequest) return;
        if (names === null) setCategories(DEFAULT_CATEGORIES);
        else if (!names.length) setCategories([], 'Giải chưa mở nội dung nào');
        else setCategories(names);
      }

      async function saveWebRegistration(data) {
        var fields = {};
        Object.keys(data).forEach(function(k) {
          if (data[k] != null && data[k] !== '') fields[k] = { stringValue: String(data[k]) };
        });
        var ctrl = new AbortController();
        var timer = setTimeout(function() { ctrl.abort(); }, 8000);
        try {
          var res = await fetch(FIRESTORE_DOCS_URL + '/web_registrations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ctrl.signal,
            body: JSON.stringify({ fields: fields })
          });
          if (!res.ok) throw new Error('Firestore HTTP ' + res.status);
        } finally {
          clearTimeout(timer);
        }
      }

      window.openRegModal = function(btn) {
        var item = btn.closest('.event-card') || btn.closest('.event-item') || btn;
        var name = item.dataset.eventName || 'Giải đấu AMZ Pickleball';
        document.getElementById('regTitle').textContent = 'Đăng ký tham gia';
        document.getElementById('regSubtitle').textContent = name;
        document.getElementById('reg-event-name').value = name;
        formWrap.style.display = 'block';
        successWrap.style.display = 'none';
        form.reset();
        partnerWrap.style.display = 'none';
        loadCategories(item.dataset.eventId || btn.dataset.eventId || '');
        document.getElementById('photoPreview').style.display = 'none';
        document.getElementById('photoPlaceholder').style.display = 'block';
        document.getElementById('photoError').style.display = 'none';
        document.getElementById('reg-photo').value = '';
        document.getElementById('partnerPhotoPreview').style.display = 'none';
        document.getElementById('partnerPhotoPlaceholder').style.display = 'block';
        document.getElementById('partnerPhotoError').style.display = 'none';
        document.getElementById('reg-partner-photo').value = '';
        playerPhoto = null;
        partnerPhoto = null;
        regReturnFocus = btn instanceof HTMLElement ? btn : document.activeElement;
        overlay.classList.add('open');
        document.body.style.overflow = 'hidden';
        setPageInert(true);
        document.getElementById('reg-name').focus();
      };

      window.closeRegModal = function() {
        if (!overlay.classList.contains('open')) return;
        overlay.classList.remove('open');
        document.body.style.overflow = '';
        setPageInert(false);
        if (regReturnFocus && document.contains(regReturnFocus)) regReturnFocus.focus();
      };

      var regReturnFocus = null;
      overlay.addEventListener('click', function(e) { if (e.target === overlay) closeRegModal(); });
      overlay.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') { e.preventDefault(); closeRegModal(); return; }
        trapTab(e, overlay.querySelector('.reg-modal'));
      });

      var playerPhoto = null;
      var photoInput = document.getElementById('reg-photo');
      var photoArea = document.getElementById('photoUploadArea');
      var photoPreview = document.getElementById('photoPreview');
      var photoPlaceholder = document.getElementById('photoPlaceholder');
      var photoPreviewImg = document.getElementById('photoPreviewImg');

      photoArea.addEventListener('dragover', function(e) { e.preventDefault(); });
      photoArea.addEventListener('drop', function(e) { e.preventDefault(); if (e.dataTransfer.files[0]) processPhoto(e.dataTransfer.files[0]); });
      photoInput.addEventListener('change', function() { if (this.files[0]) processPhoto(this.files[0]); });

      function processPhoto(file) {
        if (!file.type.startsWith('image/')) return;
        var reader = new FileReader();
        reader.onload = function(e) {
          var img = new Image();
          img.onload = function() {
            var canvas = document.createElement('canvas');
            var size = 200;
            canvas.width = size; canvas.height = size;
            var ctx = canvas.getContext('2d');
            var min = Math.min(img.width, img.height);
            var sx = (img.width - min) / 2, sy = (img.height - min) / 2;
            ctx.drawImage(img, sx, sy, min, min, 0, 0, size, size);
            playerPhoto = canvas.toDataURL('image/jpeg', 0.7);
            photoPreviewImg.src = playerPhoto;
            photoPreview.style.display = 'block';
            photoPlaceholder.style.display = 'none';
            document.getElementById('photoError').style.display = 'none';
          };
          img.src = e.target.result;
        };
        reader.readAsDataURL(file);
      }

      var partnerPhoto = null;
      var partnerPhotoInput = document.getElementById('reg-partner-photo');
      var partnerPhotoArea = document.getElementById('partnerPhotoArea');
      partnerPhotoInput.addEventListener('change', function() {
        if (this.files[0]) {
          processPhotoGeneric(this.files[0], function(data) {
            partnerPhoto = data;
            document.getElementById('partnerPhotoImg').src = data;
            document.getElementById('partnerPhotoPreview').style.display = 'block';
            document.getElementById('partnerPhotoPlaceholder').style.display = 'none';
            document.getElementById('partnerPhotoError').style.display = 'none';
          });
        }
      });

      function processPhotoGeneric(file, cb) {
        if (!file.type.startsWith('image/')) return;
        var reader = new FileReader();
        reader.onload = function(e) {
          var img = new Image();
          img.onload = function() {
            var canvas = document.createElement('canvas');
            canvas.width = 200; canvas.height = 200;
            var ctx = canvas.getContext('2d');
            var min = Math.min(img.width, img.height);
            ctx.drawImage(img, (img.width - min) / 2, (img.height - min) / 2, min, min, 0, 0, 200, 200);
            cb(canvas.toDataURL('image/jpeg', 0.7));
          };
          img.src = e.target.result;
        };
        reader.readAsDataURL(file);
      }

      function genId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
      function levelToNum(v) { if (v === '5.0+') return 5.0; var parts = v.split('-'); return parseFloat(parts[0]) || 3.0; }

      form.addEventListener('submit', async function(e) {
        e.preventDefault();
        var name = document.getElementById('reg-name').value.trim();
        var phone = document.getElementById('reg-phone').value.trim();
        var email = document.getElementById('reg-email').value.trim();
        var level = document.getElementById('reg-level').value;
        var category = document.getElementById('reg-category').value;
        var partner = document.getElementById('reg-partner').value.trim();
        var regNote = document.getElementById('reg-note').value.trim();
        var eventName = document.getElementById('reg-event-name').value;

        if (!name || !phone || !level) return;
        if (!playerPhoto) { document.getElementById('photoError').style.display = 'block'; return; }
        var isDoubles = category.startsWith('Đôi');
        if (isDoubles && !partner) { document.getElementById('reg-partner').focus(); return; }
        if (isDoubles && !partnerPhoto) { document.getElementById('partnerPhotoError').style.display = 'block'; return; }

        var submitBtn = document.getElementById('regSubmitBtn');
        submitBtn.disabled = true;
        submitBtn.textContent = 'Đang gửi...';

        var regErrEl = document.getElementById('regSubmitError');
        if (regErrEl) regErrEl.hidden = true;
        try {
          var regRes = await fetch('https://formspree.io/f/xeebjkrz', {
            method: 'POST', body: new FormData(form),
            headers: { Accept: 'application/json' }
          });
          if (!regRes.ok) throw new Error('Formspree HTTP ' + regRes.status);
        } catch(err) {
          console.error('Formspree submit error:', err);
          submitBtn.disabled = false;
          submitBtn.textContent = 'Gửi Đăng Ký';
          if (regErrEl) {
            regErrEl.textContent = 'Gửi đăng ký không thành công. Vui lòng thử lại hoặc gọi 0914 859 927.';
            regErrEl.hidden = false;
          }
          return;
        }

        var selectedOpt = catSelect.options[catSelect.selectedIndex];
        var selectedEventId = selectedOpt ? (selectedOpt.dataset.eventId || '') : '';
        if (selectedEventId) {
          try {
            await saveWebRegistration({
              tournament_id: currentTournamentId,
              tournament_name: eventName,
              event_id: selectedEventId,
              event_name: category,
              player_name: name.slice(0, 99),
              player_phone: phone.replace(/\s/g, '').slice(0, 19),
              player_email: email.slice(0, 150),
              level: level,
              partner_name: isDoubles ? partner.slice(0, 99) : '',
              note: regNote.slice(0, 1000),
              player_photo: playerPhoto || '',
              partner_photo: isDoubles ? (partnerPhoto || '') : '',
              status: 'pending',
              source: 'homepage',
              created_at: new Date().toISOString()
            });
          } catch (err) {
            console.error('Web registration save error:', err);
          }
        }

        try {
          var db = JSON.parse(localStorage.getItem('amz_admin')) || { players: [], tournaments: [], registrations: [], history: [] };
          var player = db.players.find(function(p) { return p.phone.replace(/\s/g,'') === phone.replace(/\s/g,''); });
          if (!player) {
            player = { id: genId(), name: name, phone: phone, email: email, level: levelToNum(level), tier: level, note: '', photo: playerPhoto, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
            db.players.push(player);
          } else if (playerPhoto) {
            player.photo = playerPhoto;
          }

          var tournament = db.tournaments.find(function(t) { return t.name === eventName; });
          if (!tournament) {
            var item = document.querySelector('[data-event-name="' + eventName.replace(/"/g, '\\"') + '"]');
            tournament = { id: genId(), name: eventName, date: item ? item.dataset.eventDate : '', type: item ? item.dataset.eventType : 'Nội bộ', levels: level, status: 'Mở đăng ký', maxTeams: 0, prize: '', note: '' };
            db.tournaments.push(tournament);
          }

          var code = 'AMZ-' + genId().slice(0,4).toUpperCase();
          var reg = {
            id: genId(), code: code, playerId: player.id, tournamentId: tournament.id,
            level: levelToNum(level), category: category,
            partnerId: null, partnerName: partner || null, partnerPhoto: partnerPhoto || null,
            note: regNote || null,
            status: 'Chờ duyệt', result: null, newLevel: null,
            date: new Date().toISOString()
          };
          db.registrations.push(reg);
          localStorage.setItem('amz_admin', JSON.stringify(db));

          document.getElementById('regCode').textContent = code;
          var detailRow = function(label, value, border) {
            return '<div class="reg-detail-row"' + (border === false ? ' style="border:none"' : '') + '><span>' + label + '</span><strong>' + escapeHTML(value) + '</strong></div>';
          };
          document.getElementById('regDetails').innerHTML =
            detailRow('Giải đấu', eventName) +
            detailRow('Họ tên', name) +
            detailRow('Trình độ', level) +
            detailRow('Hạng', category, !!partner) +
            (partner ? detailRow('Đồng đội', partner, false) : '');

          updateRegCounts();
        } catch(err) {
          console.error('Local registration save error:', err);
        }

        formWrap.style.display = 'none';
        successWrap.style.display = 'block';
        document.getElementById('regSuccessTitle').focus();
        submitBtn.disabled = false;
        submitBtn.textContent = 'Gửi Đăng Ký';
      });
    })();

    // ─── DYNAMIC EVENTS ───
    (function() {
      var grid = document.getElementById('eventsGrid');
      if (!grid) return;
      var fullMonths = ['Tháng 1','Tháng 2','Tháng 3','Tháng 4','Tháng 5','Tháng 6','Tháng 7','Tháng 8','Tháng 9','Tháng 10','Tháng 11','Tháng 12'];

      async function loadEvents() {
        var events = [];
        try {
          var res = await fetchWithTimeout('data/events.json', 5000);
          var data = await res.json();
          events = data.events || [];
        } catch(e) {
          var db = JSON.parse(localStorage.getItem('amz_admin')) || { tournaments: [] };
          events = db.tournaments || [];
        }
        renderEvents(events);
      }

      function renderEvents(tournaments) {
        tournaments = tournaments.filter(function(t) {
          var s = String(t.status || '').toLowerCase();
          return s !== 'đã kết thúc' && s !== 'closed' && s !== 'ended';
        });
        tournaments.sort(function(a, b) { return (a.date || '').localeCompare(b.date || ''); });

        if (!tournaments.length) {
          grid.innerHTML = '<div class="events-empty" style="text-align:center;padding:60px 24px;grid-column:1/-1;background:var(--bg);border:1px solid var(--border);border-radius:var(--r-lg);">' +
            '<p style="color:var(--text);font-size:18px;font-weight:700;margin-bottom:10px;">Lịch giải đấu mới đang được cập nhật</p>' +
            '<p style="color:var(--muted);font-size:14px;line-height:1.7;max-width:460px;margin:0 auto 24px;">Theo dõi Fanpage hoặc liên hệ trực tiếp với AMZ để nhận thông tin các giải giao lưu sắp tới.</p>' +
            '<a href="#lien-he" class="btn btn-primary">Liên hệ tư vấn</a></div>';
          return;
        }

        var html = '';
        tournaments.forEach(function(t, i) {
          var d = t.date ? new Date(t.date + 'T00:00:00') : null;
          var dateStr = d ? d.getDate() + ' ' + fullMonths[d.getMonth()] + ', ' + d.getFullYear() : '';
          var isOpen = isOpenEventStatus(t.status);
          var badgeClass = isOpen ? 'badge-open' : 'badge-soon';
          var badgeText = displayEventStatus(t.status);
          var delay = i > 0 ? ' reveal-delay-' + Math.min(i, 3) : '';
          var img = t.image || 'images/su-kien/giai-amz-cup-lan-1.jpg';

          html += '<article class="event-card reveal' + delay + '" data-event-name="' + (t.name || '').replace(/"/g, '&quot;') + '" data-event-id="' + escapeHTML(t.id || '') + '" data-event-type="' + escapeHTML(t.type || '') + '" data-event-date="' + (t.date || '') + '" data-max-slots="' + (t.maxTeams || 0) + '">' +
            '<div class="event-card-img">' +
            '<img src="' + escapeHTML(img) + '" alt="' + escapeHTML(t.name || 'Giải đấu AMZ') + '" loading="lazy">' +
            '<span class="event-card-badge ' + badgeClass + '">' + escapeHTML(badgeText) + '</span>' +
            '</div>' +
            '<div class="event-card-body">' +
            '<div class="event-card-date"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>' + escapeHTML(dateStr) + '</div>' +
            '<h4>' + escapeHTML(t.name) + '</h4>' +
            '<div class="event-card-level">Hạng mục: ' + escapeHTML(t.levels || 'Mọi trình độ') + '</div>' +
            '<p>' + escapeHTML(t.note || t.description || t.type || 'Tại sân AMZ Pickleball - 179 Thống Nhất, P. Vũng Tàu') + '</p>' +
            '<div class="event-card-footer">' +
            (isOpen ? '<button type="button" class="btn btn-primary" style="font-size:12px;padding:9px 18px;" data-action="open-reg">Đăng Ký Ngay</button>' :
             '<button type="button" class="btn btn-outline" style="font-size:12px;padding:9px 18px;" disabled>' + escapeHTML(badgeText) + '</button>') +
            '<button type="button" class="btn-share-event" data-action="share-event" data-title="' + (t.name || '').replace(/"/g, '&quot;') + '" data-date="' + (t.date || '') + '" aria-label="Chia sẻ giải đấu">' +
            '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>' +
            'Chia sẻ</button>' +
            '</div></div></article>';
        });
        grid.innerHTML = html;
        updateRegCounts();

        var obs = new IntersectionObserver(function(entries) {
          entries.forEach(function(e) { if (e.isIntersecting) { e.target.classList.add('visible'); obs.unobserve(e.target); } });
        }, { threshold: 0.1 });
        grid.querySelectorAll('.reveal:not(.visible)').forEach(function(el) { obs.observe(el); });
      }

      window.renderEvents = loadEvents;
      loadEvents();
    })();

    // ─── DYNAMIC PRICING (SYNCED WITH data/pricing.json) ───
    (function() {
      var grid = document.getElementById('pricingGrid');
      if (!grid) return;
      var notesEl     = document.getElementById('pricingNotes');
      var ctaGroupEl  = document.getElementById('pricingCtaGroup');
      var faqCostEl   = document.getElementById('faqCostAnswer');
      var faqSocialEl = document.getElementById('faqSocialAnswer');
      var trainPriceEl = document.getElementById('trainingCoachingPrice');
      var trainPeriodEl = document.getElementById('trainingCoachingPeriod');
      var trainDescEl = document.getElementById('trainingCoachingDesc');

      function formatVNDShort(vnd) {
        if (typeof vnd !== 'number') return '';
        return Math.round(vnd / 1000) + 'k';
      }
      function formatVNDFull(vnd) {
        if (typeof vnd !== 'number') return '';
        return vnd.toLocaleString('vi-VN') + 'đ';
      }
      function formatHour(t) {
        if (!t) return '';
        var parts = String(t).split(':');
        var h = parseInt(parts[0], 10);
        var m = parseInt(parts[1], 10) || 0;
        return m === 0 ? (h + 'h') : (h + 'h' + (m < 10 ? '0' : '') + m);
      }
      function formatHourRange(start, end) {
        return formatHour(start) + ' - ' + formatHour(end);
      }

      function renderPricing(p) {
        var cp = p.courtPricing || {};
        var weekday = cp.weekday;
        var weekdayEvening = cp.weekdayEvening;
        var weekend = cp.weekend;
        var weekendEvening = cp.weekendEvening;
        var social  = p.socialPlan;
        var walkIn  = p.walkInPass;
        var coaching = p.coaching;
        var phoneDisplay = (p.cta && (p.cta.phoneDisplay || p.cta.phone)) || '0914 859 927';
        var telHref = 'tel:' + ((p.cta && p.cta.phone) || '0914859927').replace(/\s/g, '');

        // Sync Training section with coaching & beginnerNote from pricing.json
        if (coaching && coaching.visible !== false) {
          if (trainPriceEl) trainPriceEl.textContent = formatVNDFull(coaching.pricePerSession);
          if (trainPeriodEl) trainPeriodEl.textContent = ' / ' + (coaching.period || 'buổi');
          if (trainDescEl) {
            trainDescEl.textContent = (coaching.description || '') + (p.beginnerNote ? ' ' + p.beginnerNote : '');
          }
        } else if (trainPriceEl) {
          trainPriceEl.textContent = 'Liên hệ';
        }

        var tierRows = '';
        [weekday, weekdayEvening, weekend, weekendEvening].forEach(function(tier) {
          if (!tier || tier.visible === false) return;
          tierRows += '<div class="pricing-tier-row">' +
            '<div>' +
              '<div class="pricing-tier-day">' + escapeHTML(tier.label) + '</div>' +
              '<div class="pricing-tier-hours">Khung giờ: ' + escapeHTML(tier.startTime) + ' - ' + escapeHTML(tier.endTime) + '</div>' +
            '</div>' +
            '<div class="pricing-tier-amount"><strong>' + formatVNDShort(tier.pricePerHour) + '</strong><span>/ giờ</span></div>' +
          '</div>';
        });

        var leftPanel = '';
        if (tierRows) {
          leftPanel = '<div class="pricing-court-panel reveal">' +
            '<div>' +
              '<div class="pricing-panel-head">' +
                '<div>' +
                  '<span class="label">8 Sân Tiêu Chuẩn</span>' +
                  '<h3 class="pricing-panel-title">Bảng Giá Thuê Sân Theo Giờ</h3>' +
                '</div>' +
                '<span class="pricing-tag-pill">Đặt lịch linh hoạt</span>' +
              '</div>' +
              '<div class="pricing-tier-table">' + tierRows + '</div>' +
            '</div>' +
            '<div class="pricing-cta"><a href="#lien-he" class="btn btn-primary btn-lg" style="width:100%;">Đặt Sân Theo Khung Giờ</a></div>' +
          '</div>';
        }

        var rightCards = '';
        if (social && social.visible !== false) {
          rightCards += '<div class="pricing-card reveal reveal-delay-1">' +
            '<div>' +
              '<div class="pricing-card-top">' +
                '<div class="pricing-name">Gói ' + escapeHTML(social.name) + '</div>' +
                '<div class="pricing-price"><strong>' + formatVNDShort(social.pricePerMonth) + '</strong><span>/ ' + escapeHTML(social.period) + '</span></div>' +
              '</div>' +
              (social.description ? '<p class="pricing-desc">' + escapeHTML(social.description) + '</p>' : '') +
            '</div>' +
            '<div class="pricing-cta"><a href="#lien-he" class="btn btn-outline" style="width:100%;">Đăng Ký ' + escapeHTML(social.name) + '</a></div>' +
          '</div>';
        }
        if (walkIn && walkIn.visible !== false) {
          rightCards += '<div class="pricing-card reveal reveal-delay-2">' +
            '<div>' +
              '<div class="pricing-card-top">' +
                '<div class="pricing-name">' + escapeHTML(walkIn.name) + '</div>' +
                '<div class="pricing-price"><strong>' + formatVNDShort(walkIn.pricePerVisit) + '</strong><span>/ ' + escapeHTML(walkIn.period) + '</span></div>' +
              '</div>' +
              (walkIn.description ? '<p class="pricing-desc">' + escapeHTML(walkIn.description) + '</p>' : '') +
            '</div>' +
            '<div class="pricing-cta"><a href="#lien-he" class="btn btn-outline" style="width:100%;">Đăng Ký ' + escapeHTML(walkIn.name) + '</a></div>' +
          '</div>';
        }
        if (coaching && coaching.visible !== false) {
          rightCards += '<div class="pricing-card reveal reveal-delay-3">' +
            '<div>' +
              '<div class="pricing-card-top">' +
                '<div class="pricing-name">' + escapeHTML(coaching.name) + '</div>' +
                '<div class="pricing-price"><strong>' + formatVNDShort(coaching.pricePerSession) + '</strong><span>/ ' + escapeHTML(coaching.period) + '</span></div>' +
              '</div>' +
              (coaching.description ? '<p class="pricing-desc">' + escapeHTML(coaching.description) + '</p>' : '') +
            '</div>' +
            '<div class="pricing-cta"><a href="#lien-he" class="btn btn-outline" style="width:100%;">Đăng Ký ' + escapeHTML(coaching.name) + '</a></div>' +
          '</div>';
        }

        grid.innerHTML = '<div class="pricing-layout">' +
          leftPanel +
          '<div class="pricing-side-stack">' + rightCards + '</div>' +
        '</div>';

        if (notesEl) {
          notesEl.innerHTML =
            (p.beginnerNote ? '<strong>' + escapeHTML(p.beginnerNote) + '</strong><br>' : '') +
            escapeHTML(p.priceNote || '');
        }

        if (ctaGroupEl) {
          var links = '<a href="' + telHref + '" class="btn btn-outline">Gọi ' + escapeHTML(phoneDisplay) + '</a>';
          if (p.cta && p.cta.zalo) {
            links += '<a href="' + escapeHTML(p.cta.zalo) + '" target="_blank" rel="noopener noreferrer" class="btn btn-outline">Zalo</a>';
          }
          if (p.cta && p.cta.facebook) {
            links += '<a href="' + escapeHTML(p.cta.facebook) + '" target="_blank" rel="noopener noreferrer" class="btn btn-outline">Facebook</a>';
          }
          ctaGroupEl.innerHTML = links;
        }

        if (faqCostEl) {
          var parts = [];
          if (weekday && weekday.visible !== false) {
            parts.push(weekday.label + ' (' + formatHourRange(weekday.startTime, weekday.endTime) + '): ' + formatVNDShort(weekday.pricePerHour) + '/giờ.');
          }
          if (weekdayEvening && weekdayEvening.visible !== false) {
            parts.push(weekdayEvening.label + ' (' + formatHourRange(weekdayEvening.startTime, weekdayEvening.endTime) + '): ' + formatVNDShort(weekdayEvening.pricePerHour) + '/giờ.');
          }
          if (weekend && weekend.visible !== false) {
            parts.push(weekend.label + ' (' + formatHourRange(weekend.startTime, weekend.endTime) + '): ' + formatVNDShort(weekend.pricePerHour) + '/giờ.');
          }
          if (weekendEvening && weekendEvening.visible !== false) {
            parts.push(weekendEvening.label + ' (' + formatHourRange(weekendEvening.startTime, weekendEvening.endTime) + '): ' + formatVNDShort(weekendEvening.pricePerHour) + '/giờ.');
          }
          if (walkIn && walkIn.visible !== false) {
            parts.push(walkIn.name + ': ' + formatVNDShort(walkIn.pricePerVisit) + '/' + walkIn.period + '.');
          }
          var zaloPart = (p.cta && p.cta.zalo) ? ', Zalo' : '';
          parts.push('Đặt sân qua Facebook' + zaloPart + ' hoặc gọi trực tiếp ' + phoneDisplay + '.');
          faqCostEl.textContent = parts.join(' ');
        }

        if (faqSocialEl) {
          if (social && social.visible !== false) {
            faqSocialEl.textContent =
              'Gói ' + social.name + ' (' + formatVNDShort(social.pricePerMonth) + '/' + social.period + '): ' +
              (social.description || '') + ' Gọi ' + phoneDisplay + ' để được tư vấn chi tiết.';
          } else {
            faqSocialEl.textContent = 'Gọi ' + phoneDisplay + ' để biết thông tin gói hội viên hiện tại.';
          }
        }
      }

      function renderFallback() {
        var msg = 'Vui lòng liên hệ 0914 859 927 để cập nhật bảng giá mới nhất.';
        grid.innerHTML = '<p style="text-align:center;color:var(--muted);padding:40px 0;">' + msg + '</p>';
        if (notesEl)     notesEl.textContent = msg;
        if (ctaGroupEl)  ctaGroupEl.innerHTML = '';
        if (faqCostEl)   faqCostEl.textContent = msg;
        if (faqSocialEl) faqSocialEl.textContent = msg;
        if (trainPriceEl) trainPriceEl.textContent = 'Liên hệ';
        if (trainPeriodEl) trainPeriodEl.textContent = '';
      }

      async function loadPricing() {
        try {
          var res = await fetchWithTimeout('data/pricing.json', 5000);
          var data = await res.json();
          if (!data || !data.courtPricing || !data.socialPlan || !data.walkInPass) throw new Error('invalid pricing data');
          renderPricing(data);
        } catch (e) {
          renderFallback();
        }

        var obs = new IntersectionObserver(function(entries) {
          entries.forEach(function(e) { if (e.isIntersecting) { e.target.classList.add('visible'); obs.unobserve(e.target); } });
        }, { threshold: 0.1 });
        grid.querySelectorAll('.reveal:not(.visible)').forEach(function(el) { obs.observe(el); });
      }

      loadPricing();
    })();

    // ─── REGISTRATION COUNTS & SLOTS ───
    function updateRegCounts() {
      try {
        var db = JSON.parse(localStorage.getItem('amz_admin')) || { registrations: [], tournaments: [] };
        document.querySelectorAll('.event-card[data-event-name], .event-item[data-event-name]').forEach(function(item) {
          var eName = item.dataset.eventName;
          var maxSlots = parseInt(item.dataset.maxSlots, 10) || 0;
          var tournament = db.tournaments.find(function(t) { return t.name === eName; });
          var count = tournament ? db.registrations.filter(function(r) { return r.tournamentId === tournament.id; }).length : 0;

          var info = item.querySelector('.event-info') || item.querySelector('.event-card-body');
          if (!info) return;
          var existing = info.querySelector('.reg-count');
          if (!existing) { existing = document.createElement('span'); existing.className = 'reg-count'; info.appendChild(existing); }

          if (count > 0) {
            var slotsLeft = maxSlots - count;
            var slotsText = maxSlots ? ' · <span class="slots-badge ' + (slotsLeft <= 5 ? 'slots-low' : 'slots-ok') + '">Còn ' + slotsLeft + ' chỗ</span>' : '';
            existing.innerHTML = count + ' người đã đăng ký' + slotsText;

            if (maxSlots && slotsLeft <= 0) {
              existing.innerHTML = count + ' người đã đăng ký · <span class="slots-badge slots-low">Hết chỗ</span>';
              var btn = item.querySelector('.btn-reg');
              if (btn) { btn.disabled = true; btn.textContent = 'Hết chỗ'; }
            }
          } else {
            existing.innerHTML = '';
          }
        });
      } catch(e) {}
    }
    updateRegCounts();

    // Google Maps: only load the iframe when the contact section is near
    (function() {
      var maps = document.getElementById('mapsIframe');
      if (!maps || !maps.dataset.src) return;
      function loadMap() { if (!maps.src || maps.src === 'about:blank') maps.src = maps.dataset.src; }
      if (!('IntersectionObserver' in window)) { loadMap(); return; }
      var mapObs = new IntersectionObserver(function(entries) {
        if (entries.some(function(e) { return e.isIntersecting; })) { loadMap(); mapObs.disconnect(); }
      }, { rootMargin: '400px 0px' });
      mapObs.observe(maps);
    })();

    // ═══ GALLERY & LIGHTBOX ═══
    (function() {
      const lb = document.getElementById('lightbox');
      if (!lb) return;
      const lbImg = document.getElementById('lightboxImg');
      const lbCurrent = document.getElementById('lightboxCurrent');
      const lbTotal = document.getElementById('lightboxTotal');
      const galleryImgs = Array.from(document.querySelectorAll('.court-visual img'));
      let currentIdx = 0;
      lbTotal.textContent = galleryImgs.length;

      function openLightbox(idx) {
        currentIdx = idx;
        lbImg.src = galleryImgs[idx].src;
        lbImg.alt = galleryImgs[idx].alt;
        lbCurrent.textContent = idx + 1;
        lb.classList.add('active');
        document.body.style.overflow = 'hidden';
      }
      function closeLightbox() {
        lb.classList.remove('active');
        document.body.style.overflow = '';
      }
      function navigate(dir) {
        currentIdx = (currentIdx + dir + galleryImgs.length) % galleryImgs.length;
        lbImg.src = galleryImgs[currentIdx].src;
        lbImg.alt = galleryImgs[currentIdx].alt;
        lbCurrent.textContent = currentIdx + 1;
      }

      galleryImgs.forEach((img, i) => {
        img.style.cursor = 'zoom-in';
        img.addEventListener('click', () => openLightbox(i));
      });
      lb.querySelector('.lightbox-close').addEventListener('click', closeLightbox);
      lb.querySelector('.lightbox-prev').addEventListener('click', () => navigate(-1));
      lb.querySelector('.lightbox-next').addEventListener('click', () => navigate(1));
      lb.addEventListener('click', (e) => { if (e.target === lb) closeLightbox(); });
      document.addEventListener('keydown', (e) => {
        if (!lb.classList.contains('active')) return;
        if (e.key === 'Escape') closeLightbox();
        if (e.key === 'ArrowLeft') navigate(-1);
        if (e.key === 'ArrowRight') navigate(1);
      });

      let touchStartX = 0;
      lb.addEventListener('touchstart', (e) => { touchStartX = e.touches[0].clientX; }, { passive: true });
      lb.addEventListener('touchend', (e) => {
        const diff = e.changedTouches[0].clientX - touchStartX;
        if (Math.abs(diff) > 50) navigate(diff > 0 ? -1 : 1);
      }, { passive: true });
    })();

    // Training tabs
    (function() {
      const tabs = document.querySelectorAll('.training-tabs .tab');
      const items = document.querySelectorAll('.training-item[data-level]');
      if (!tabs.length) return;
      tabs.forEach(tab => {
        tab.addEventListener('click', () => {
          tabs.forEach(t => t.classList.remove('active'));
          tab.classList.add('active');
          const filter = tab.dataset.filter;
          items.forEach(item => {
            if (filter === 'all' || item.dataset.level === filter) {
              item.classList.remove('filtered-out');
            } else {
              item.classList.add('filtered-out');
            }
          });
        });
      });
    })();

    // Newsletter form
    (function() {
      const form = document.querySelector('.newsletter-form');
      if (!form) return;
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = form.querySelector('input[type="email"]').value;
        const errorEl = form.parentElement.querySelector('.newsletter-error');
        if (errorEl) errorEl.hidden = true;
        try {
          const res = await fetch('https://formspree.io/f/xeebjkrz', {
            method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ email: email, _subject: 'Newsletter signup' })
          });
          if (!res.ok) throw new Error('Formspree HTTP ' + res.status);
          const success = form.parentElement.querySelector('.newsletter-success');
          if (success) success.style.display = 'block';
          form.style.display = 'none';
        } catch(err) {
          console.error('Newsletter signup error:', err);
          if (errorEl) errorEl.hidden = false;
        }
      });
    })();

    // ═══ SINGLE ACTIVE VIDEO PLAYER ═══
    var activeVideoPlayer = null;

    function closeActiveVideoPlayer() {
      if (!activeVideoPlayer) return;
      var entry = activeVideoPlayer;
      activeVideoPlayer = null;
      entry.stop();
    }

    function makeVideoCloseButton(onClose) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'video-embed-close';
      btn.setAttribute('aria-label', 'Đóng video');
      btn.innerHTML = '&times;';
      btn.addEventListener('click', function(e) {
        e.stopPropagation();
        onClose();
      });
      return btn;
    }

    document.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') closeActiveVideoPlayer();
    });

    // ═══ VIDEO GALLERY ═══
    (function() {
      var grid = document.getElementById('videoGrid');
      if (!grid) return;
      var loadMoreBtn = document.getElementById('videoLoadMoreBtn');

      var ALLOWED_VIDEO_PLATFORMS = { youtube: true, facebook: true, tiktok: true };
      function safeVideoId(id) { return typeof id === 'string' && /^[a-zA-Z0-9_\-]{5,100}$/.test(id) ? id : null; }
      var TIKTOK_PLACEHOLDER_THUMB = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#111"/><text x="160" y="95" font-family="Inter,sans-serif" font-size="18" font-weight="700" fill="#f0f0f0" text-anchor="middle">AMZ TikTok</text></svg>');

      var FACEBOOK_PLACEHOLDER_THUMB = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#0c1014"/><text x="160" y="160" font-family="sans-serif" font-size="13" font-weight="700" fill="#8a8a8a" text-anchor="middle">Video Facebook</text></svg>');
      function isFinalVideo(v) { return v.isFinal === true || v.badge === 'Chung kết'; }
      function facebookEmbedHref(id, sourceUrl) {
        if (typeof sourceUrl === 'string' && /^https:\/\/(www\.)?facebook\.com\//.test(sourceUrl)) return sourceUrl;
        return /^\d{6,25}$/.test(id) ? 'https://www.facebook.com/watch/?v=' + id : null;
      }

      var VIDEO_BATCH_SIZE = 6;
      var safeVideoList = [];
      var videoRenderedCount = 0;

      function videoCardHTML(v, i) {
        var delay = i > 0 ? ' reveal-delay-' + Math.min(i, 3) : '';
        var isYT = v.platform === 'youtube';
        var isTT = v.platform === 'tiktok';
        var isFB = v.platform === 'facebook';
        var thumb = v.thumbnail || '';
        if (isYT && v.platformId && !thumb.startsWith('images/')) {
          thumb = 'https://i.ytimg.com/vi/' + v.platformId + '/mqdefault.jpg';
        } else if (isTT && !thumb) {
          thumb = TIKTOK_PLACEHOLDER_THUMB;
        } else if (isFB && !thumb) {
          thumb = FACEBOOK_PLACEHOLDER_THUMB;
        }
        return '<div class="video-card reveal' + delay + '" data-platform="' + escapeHTML(v.platform) + '" data-video-id="' + escapeHTML(v.platformId || '') + '" data-source-url="' + escapeHTML(v.sourceUrl || '') + '">' +
          '<div class="video-thumb">' +
          '<img src="' + escapeHTML(thumb) + '" alt="' + escapeHTML(v.title) + '" loading="lazy">' +
          '<button type="button" class="video-play-overlay" aria-label="Phát video: ' + escapeHTML(v.title) + '"><span class="video-play-btn" aria-hidden="true"><svg viewBox="0 0 24 24"><polygon points="5,3 19,12 5,21"/></svg></span></button>' +
          (isTT ? '<span class="video-duration">TikTok ↗</span>' : (v.duration ? '<span class="video-duration">' + escapeHTML(v.duration) + '</span>' : '')) +
          '</div>' +
          '<div class="video-info">' +
          (v.badge ? '<span class="video-badge' + (isFinalVideo(v) ? ' video-badge--final' : '') + '">' + escapeHTML(v.badge) + '</span>' : '') +
          '<h4>' + escapeHTML(v.title) + '</h4>' +
          '<p>' + escapeHTML(v.description || '') + '</p>' +
          '<div class="video-meta">' +
          (v.channelTitle ? '<span class="video-channel">' + escapeHTML(v.channelTitle) + '</span>' : '') +
          (v.viewCount ? '<span class="video-views">' + Number(v.viewCount).toLocaleString('vi-VN') + ' lượt xem</span>' : '') +
          '</div></div></div>';
      }

      function embedInCard(card, thumb, src) {
        closeActiveVideoPlayer();
        var iframe = document.createElement('iframe');
        iframe.src = src;
        iframe.allow = 'autoplay; encrypted-media';
        iframe.title = 'Trình phát video';
        iframe.allowFullscreen = true;
        iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups');
        var closeBtn = makeVideoCloseButton(closeActiveVideoPlayer);
        thumb.appendChild(iframe);
        thumb.appendChild(closeBtn);
        card.classList.add('video-embed-active');
        activeVideoPlayer = {
          stop: function() {
            iframe.src = 'about:blank';
            if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
            if (closeBtn.parentNode) closeBtn.parentNode.removeChild(closeBtn);
            card.classList.remove('video-embed-active');
          }
        };
      }

      function bindVideoCardClick(card) {
        card.addEventListener('click', function() {
          if (card.classList.contains('video-embed-active')) return;
          var platform = card.dataset.platform;
          var videoId = card.dataset.videoId;
          var thumb = card.querySelector('.video-thumb');
          if (platform === 'youtube' && videoId) {
            embedInCard(card, thumb, 'https://www.youtube.com/embed/' + videoId + '?autoplay=1&rel=0');
          } else if (platform === 'facebook' && videoId) {
            var fbHref = facebookEmbedHref(videoId, card.dataset.sourceUrl);
            if (fbHref) embedInCard(card, thumb, 'https://www.facebook.com/plugins/video.php?href=' + encodeURIComponent(fbHref) + '&width=560&show_text=false&autoplay=true');
          } else if (platform === 'tiktok') {
            var sourceUrl = card.dataset.sourceUrl;
            if (sourceUrl) { closeActiveVideoPlayer(); window.open(sourceUrl, '_blank', 'noopener'); }
          }
        });
      }

      function updateVideoLoadMoreButton() {
        if (!loadMoreBtn) return;
        loadMoreBtn.style.display = videoRenderedCount >= safeVideoList.length ? 'none' : '';
      }

      function renderNextVideoBatch() {
        var nextSlice = safeVideoList.slice(videoRenderedCount, videoRenderedCount + VIDEO_BATCH_SIZE);
        if (!nextSlice.length) { updateVideoLoadMoreButton(); return; }
        var startIndex = videoRenderedCount;
        var html = nextSlice.map(function(v, idx) { return videoCardHTML(v, idx); }).join('');
        grid.insertAdjacentHTML('beforeend', html);
        var allCards = grid.querySelectorAll('.video-card');
        for (var i = startIndex; i < allCards.length; i++) { bindVideoCardClick(allCards[i]); }
        videoRenderedCount += nextSlice.length;
        initVideoReveal();
        updateVideoLoadMoreButton();
      }

      function renderVideoCards(videos) {
        safeVideoList = videos.filter(function(v) {
          return ALLOWED_VIDEO_PLATFORMS[v.platform] && safeVideoId(v.platformId || v.id);
        });
        videoRenderedCount = 0;
        grid.innerHTML = '';
        if (!safeVideoList.length) {
          grid.closest('section').style.display = 'none';
          if (loadMoreBtn) loadMoreBtn.style.display = 'none';
          return;
        }
        renderNextVideoBatch();
      }

      if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', renderNextVideoBatch);
      }

      function initVideoReveal() {
        var obs = new IntersectionObserver(function(entries) {
          entries.forEach(function(e) {
            if (e.isIntersecting) { e.target.classList.add('visible'); obs.unobserve(e.target); }
          });
        }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
        grid.querySelectorAll('.reveal:not(.visible)').forEach(function(el) { obs.observe(el); });
      }

      fetchWithTimeout('data/videos.json', 5000)
        .then(function(r) { return r.json(); })
        .then(function(data) {
          var approved = data.videos
            .filter(function(v) { return v.status === 'approved' && v.category !== 'featured'; })
            .sort(function(a, b) {
              var finalDifference = Number(isFinalVideo(b)) - Number(isFinalVideo(a));
              if (finalDifference !== 0) return finalDifference;
              var originalDifference = Number(b.isOriginalAMZ === true) - Number(a.isOriginalAMZ === true);
              if (originalDifference !== 0) return originalDifference;
              return new Date(b.approvedAt || b.addedAt) - new Date(a.approvedAt || a.addedAt);
            });
          renderVideoCards(approved);
        })
        .catch(function() {
          grid.closest('section').style.display = 'none';
        });
    })();

    // ═══ FEATURED MATCHES ═══
    (function() {
      var heroWrap = document.getElementById('featuredHero');
      var featGrid = document.getElementById('featuredGrid');
      if (!heroWrap || !featGrid) return;
      var loadMoreBtn = document.getElementById('featuredLoadMoreBtn');

      var ALLOWED_FEAT_PLATFORMS = { youtube: true, facebook: true, tiktok: true };
      function safeFeatId(id) { return typeof id === 'string' && /^[a-zA-Z0-9_\-]{5,100}$/.test(id) ? id : null; }
      var TIKTOK_PLACEHOLDER_THUMB_FEAT = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#111"/><text x="160" y="95" font-family="Inter,sans-serif" font-size="18" font-weight="700" fill="#f0f0f0" text-anchor="middle">AMZ TikTok</text></svg>');

      var FEATURED_BATCH_SIZE = 6;
      var featuredRestList = [];
      var featuredRenderedCount = 0;
      var heroThumbHTML = '';
      var currentHero = null;

      function bindHeroClick() {
        var heroEl = heroWrap.querySelector('.featured-hero');
        if (heroEl) {
          heroEl.addEventListener('click', function() {
            embedIframe(heroWrap, currentHero.platform, currentHero.platformId, currentHero.sourceUrl);
          });
        }
      }

      function embedIframe(container, platform, videoId, sourceUrl) {
        if (platform === 'youtube' && safeFeatId(videoId)) {
          closeActiveVideoPlayer();
          var wrap = document.createElement('div');
          wrap.className = 'featured-hero-embed';
          var iframe = document.createElement('iframe');
          iframe.src = 'https://www.youtube.com/embed/' + videoId + '?autoplay=1&rel=0';
          iframe.allow = 'autoplay; encrypted-media';
          iframe.title = 'Trình phát video';
          iframe.allowFullscreen = true;
          iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups');
          var closeBtn = makeVideoCloseButton(closeActiveVideoPlayer);
          wrap.appendChild(iframe);
          wrap.appendChild(closeBtn);
          container.innerHTML = '';
          container.appendChild(wrap);
          activeVideoPlayer = {
            stop: function() {
              iframe.src = 'about:blank';
              container.innerHTML = heroThumbHTML;
              bindHeroClick();
            }
          };
        } else if (platform === 'tiktok' && sourceUrl) {
          closeActiveVideoPlayer();
          window.open(sourceUrl, '_blank', 'noopener');
        }
      }

      function featuredCardHTML(v, i) {
        var delay = i > 0 ? ' reveal-delay-' + Math.min(i, 3) : '';
        var isTT = v.platform === 'tiktok';
        var t = v.thumbnail || '';
        if (v.platform === 'youtube' && v.platformId) t = 'https://i.ytimg.com/vi/' + v.platformId + '/mqdefault.jpg';
        else if (isTT && !t) t = TIKTOK_PLACEHOLDER_THUMB_FEAT;
        return '<div class="video-card reveal' + delay + '" data-platform="' + escapeHTML(v.platform) + '" data-video-id="' + escapeHTML(v.platformId || '') + '" data-source-url="' + escapeHTML(v.sourceUrl || '') + '">' +
          '<div class="video-thumb">' +
          '<img src="' + escapeHTML(t) + '" alt="' + escapeHTML(v.title) + '" loading="lazy">' +
          '<button type="button" class="video-play-overlay" aria-label="Phát video: ' + escapeHTML(v.title) + '"><span class="video-play-btn" aria-hidden="true"><svg viewBox="0 0 24 24"><polygon points="5,3 19,12 5,21"/></svg></span></button>' +
          (v.isLive ? '<span class="featured-live-badge" style="position:absolute;top:8px;left:8px;">LIVE</span>' : '') +
          (isTT ? '<span class="video-duration">TikTok ↗</span>' : (v.duration ? '<span class="video-duration">' + escapeHTML(v.duration) + '</span>' : '')) +
          '</div>' +
          '<div class="video-info">' +
          (v.badge ? '<span class="video-badge">' + escapeHTML(v.badge) + '</span>' : '') +
          '<h4>' + escapeHTML(v.title) + '</h4>' +
          '<div class="video-meta">' +
          (v.channelTitle ? '<span class="video-channel">' + escapeHTML(v.channelTitle) + '</span>' : '') +
          (v.viewCount ? '<span class="video-views">' + Number(v.viewCount).toLocaleString('vi-VN') + ' lượt xem</span>' : '') +
          '</div></div></div>';
      }

      function embedInFeaturedCard(card, thumb, src) {
        closeActiveVideoPlayer();
        var iframe = document.createElement('iframe');
        iframe.src = src;
        iframe.allow = 'autoplay; encrypted-media';
        iframe.title = 'Trình phát video';
        iframe.allowFullscreen = true;
        iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups');
        var closeBtn = makeVideoCloseButton(closeActiveVideoPlayer);
        thumb.appendChild(iframe);
        thumb.appendChild(closeBtn);
        card.classList.add('video-embed-active');
        activeVideoPlayer = {
          stop: function() {
            iframe.src = 'about:blank';
            if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
            if (closeBtn.parentNode) closeBtn.parentNode.removeChild(closeBtn);
            card.classList.remove('video-embed-active');
          }
        };
      }

      function bindFeaturedCardClick(card) {
        card.addEventListener('click', function() {
          if (card.classList.contains('video-embed-active')) return;
          var platform = card.dataset.platform;
          var videoId = card.dataset.videoId;
          var thumb = card.querySelector('.video-thumb');
          if (platform === 'youtube' && videoId) {
            embedInFeaturedCard(card, thumb, 'https://www.youtube.com/embed/' + videoId + '?autoplay=1&rel=0');
          } else if (platform === 'tiktok') {
            var sourceUrl = card.dataset.sourceUrl;
            if (sourceUrl) { closeActiveVideoPlayer(); window.open(sourceUrl, '_blank', 'noopener'); }
          }
        });
      }

      function initFeaturedReveal() {
        var obs = new IntersectionObserver(function(entries) {
          entries.forEach(function(e) {
            if (e.isIntersecting) { e.target.classList.add('visible'); obs.unobserve(e.target); }
          });
        }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
        heroWrap.closest('section').querySelectorAll('.reveal:not(.visible)').forEach(function(el) { obs.observe(el); });
      }

      function updateFeaturedLoadMoreButton() {
        if (!loadMoreBtn) return;
        loadMoreBtn.style.display = featuredRenderedCount >= featuredRestList.length ? 'none' : '';
      }

      function renderNextFeaturedBatch() {
        var nextSlice = featuredRestList.slice(featuredRenderedCount, featuredRenderedCount + FEATURED_BATCH_SIZE);
        if (!nextSlice.length) { updateFeaturedLoadMoreButton(); return; }
        var startIndex = featuredRenderedCount;
        var html = nextSlice.map(function(v, idx) { return featuredCardHTML(v, idx); }).join('');
        featGrid.insertAdjacentHTML('beforeend', html);
        var allCards = featGrid.querySelectorAll('.video-card');
        for (var i = startIndex; i < allCards.length; i++) { bindFeaturedCardClick(allCards[i]); }
        featuredRenderedCount += nextSlice.length;
        initFeaturedReveal();
        updateFeaturedLoadMoreButton();
      }

      function renderFeatured(videos) {
        var safeVids = videos.filter(function(v) {
          return ALLOWED_FEAT_PLATFORMS[v.platform] && safeFeatId(v.platformId || '');
        });
        if (!safeVids.length) {
          heroWrap.closest('section').style.display = 'none';
          if (loadMoreBtn) loadMoreBtn.style.display = 'none';
          return;
        }

        var hero = safeVids[0];
        featuredRestList = safeVids.slice(1);
        featuredRenderedCount = 0;
        featGrid.innerHTML = '';
        var thumb = hero.thumbnail || '';
        if (hero.platform === 'youtube' && hero.platformId) {
          thumb = 'https://i.ytimg.com/vi/' + hero.platformId + '/hqdefault.jpg';
        } else if (hero.platform === 'tiktok' && !thumb) {
          thumb = TIKTOK_PLACEHOLDER_THUMB_FEAT;
        }

        heroWrap.innerHTML =
          '<div class="featured-hero reveal" data-platform="' + escapeHTML(hero.platform) + '" data-video-id="' + escapeHTML(hero.platformId || '') + '">' +
          '<img src="' + escapeHTML(thumb) + '" alt="' + escapeHTML(hero.title) + '" loading="lazy">' +
          '<button type="button" class="video-play-overlay" aria-label="Phát video: ' + escapeHTML(hero.title) + '"><span class="video-play-btn" aria-hidden="true"><svg viewBox="0 0 24 24"><polygon points="5,3 19,12 5,21"/></svg></span></button>' +
          (hero.isLive ? '<span class="featured-live-badge">LIVE</span>' : '') +
          (hero.platform === 'tiktok' ? '<span class="video-duration">TikTok ↗</span>' : (hero.duration ? '<span class="video-duration">' + escapeHTML(hero.duration) + '</span>' : '')) +
          '<div class="featured-hero-info">' +
          (hero.badge ? '<span class="video-badge">' + escapeHTML(hero.badge) + '</span>' : '') +
          '<h4>' + escapeHTML(hero.title) + '</h4>' +
          '<p>' + escapeHTML(hero.channelTitle || '') + (hero.viewCount ? ' · ' + Number(hero.viewCount).toLocaleString('vi-VN') + ' lượt xem' : '') + '</p>' +
          '</div></div>';

        heroThumbHTML = heroWrap.innerHTML;
        currentHero = hero;
        bindHeroClick();
        renderNextFeaturedBatch();
      }

      if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', renderNextFeaturedBatch);
      }

      fetchWithTimeout('data/videos.json', 5000)
        .then(function(r) { return r.json(); })
        .then(function(data) {
          var featured = data.videos
            .filter(function(v) { return v.status === 'approved' && v.category === 'featured'; })
            .sort(function(a, b) { return new Date(b.approvedAt || b.addedAt) - new Date(a.approvedAt || a.addedAt); });
          renderFeatured(featured);
        })
        .catch(function() {
          heroWrap.closest('section').style.display = 'none';
        });
    })();

    // ═══ HERO EVENT (UP NEXT CARD) ═══
    (function() {
      async function loadHeroEvent() {
        var events = [];
        try {
          var res = await fetchWithTimeout('data/events.json', 5000);
          var data = await res.json();
          events = data.events || [];
        } catch(e) {
          var db = JSON.parse(localStorage.getItem('amz_admin')) || { tournaments: [] };
          events = db.tournaments || [];
        }
        var now = new Date();
        var upcoming = events
          .filter(function(e) { return new Date(e.date + 'T23:59:59+07:00') > now && isUpcomingEventStatus(e.status); })
          .sort(function(a, b) { return new Date(a.date) - new Date(b.date); });
        if (upcoming.length) {
          renderHeroEvent(upcoming[0]);
        }
      }
      function renderHeroEvent(evt) {
        var nameEl = document.getElementById('heroEventName');
        var dateEl = document.getElementById('heroEventDate');
        var countdownEl = document.getElementById('heroCountdown');
        var regBtn = document.getElementById('heroRegBtn');
        var statusBadgeEl = document.getElementById('heroEventStatusBadge');
        if (nameEl) nameEl.textContent = evt.name;
        if (statusBadgeEl) statusBadgeEl.textContent = displayEventStatus(evt.status);
        if (dateEl && evt.date) {
          var d = new Date(evt.date + 'T08:00:00+07:00');
          var opts = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
          dateEl.textContent = d.toLocaleDateString('vi-VN', opts);
        }
        if (countdownEl && evt.date) startCountdown(countdownEl, evt.date);
        var eventsLink = document.getElementById('heroEventsLink');
        if (eventsLink) eventsLink.hidden = true;
        if (regBtn) {
          regBtn.hidden = false;
          regBtn.dataset.eventName = evt.name;
          regBtn.dataset.eventId = evt.id || '';
          regBtn.dataset.eventType = evt.type || '';
          regBtn.dataset.eventDate = evt.date || '';
          regBtn.dataset.maxSlots = evt.maxTeams || 0;
          if (!isOpenEventStatus(evt.status)) {
            regBtn.textContent = displayEventStatus(evt.status);
            regBtn.disabled = true;
          } else {
            regBtn.textContent = 'Đăng Ký Giải Đấu';
            regBtn.disabled = false;
          }
        }
      }
      function makeCdUnit(label) {
        var item = document.createElement('div'); item.className = 'cd-item';
        var strong = document.createElement('strong');
        var span = document.createElement('span'); span.textContent = label;
        item.appendChild(strong); item.appendChild(span);
        return { item: item, strong: strong };
      }
      function startCountdown(el, dateStr) {
        var target = new Date(dateStr + 'T08:00:00+07:00').getTime();
        var d = makeCdUnit('Ngày'), h = makeCdUnit('Giờ'), m = makeCdUnit('Phút'), s = makeCdUnit('Giây');
        function sep() { var e = document.createElement('div'); e.className = 'cd-sep'; e.textContent = ':'; return e; }
        el.textContent = '';
        [d.item, sep(), h.item, sep(), m.item, sep(), s.item].forEach(function(n) { el.appendChild(n); });
        function update() {
          var diff = target - Date.now();
          if (diff <= 0) {
            el.textContent = '';
            var span = document.createElement('span');
            span.className = 'countdown-label';
            span.style.cssText = 'font-size:14px;color:var(--text);font-weight:700;';
            span.textContent = 'Sự kiện đang diễn ra';
            el.appendChild(span);
            return;
          }
          d.strong.textContent = Math.floor(diff / 86400000);
          h.strong.textContent = String(Math.floor((diff % 86400000) / 3600000)).padStart(2,'0');
          m.strong.textContent = String(Math.floor((diff % 3600000) / 60000)).padStart(2,'0');
          s.strong.textContent = String(Math.floor((diff % 60000) / 1000)).padStart(2,'0');
        }
        update();
        setInterval(update, 1000);
      }
      loadHeroEvent();
    })();

    // ═══ LEADERBOARD TABS ═══
    (function() {
      var tabsWrap = document.getElementById('leaderboardTabs');
      var content = document.getElementById('leaderboardContent');
      if (!tabsWrap || !content) return;
      var playersData = [];

      async function loadPlayers() {
        try {
          var res = await fetchWithTimeout('data/players.json', 5000);
          var data = await res.json();
          playersData = data.players || [];
        } catch(e) {
          playersData = [];
        }
        renderLeaderboard('Đơn nam');
      }

      function renderLeaderboard(cat) {
        var filtered = playersData.filter(function(p) {
          return p.categories && p.categories.indexOf(cat) !== -1;
        }).sort(function(a, b) { return ((b.stats && b.stats.points) || 0) - ((a.stats && a.stats.points) || 0); });

        if (!filtered.length) {
          content.innerHTML = '<div style="text-align:center;padding:48px 0;color:var(--muted);">Chưa có dữ liệu cho hạng mục này</div>';
          return;
        }

        var html = '<table class="leaderboard-table"><thead><tr>' +
          '<th style="width:60px">#</th><th>Vận động viên</th><th>Level</th><th>Giải đấu</th><th>Thắng</th><th>Điểm</th></tr></thead><tbody>';
        filtered.forEach(function(p, i) {
          var rank = i + 1;
          var rankClass = rank <= 3 ? ' lb-rank-' + rank : '';
          var initials = p.initials || p.name.split(' ').map(function(w) { return w[0]; }).join('').substring(0, 2);
          html += '<tr class="lb-row' + rankClass + '">' +
            '<td class="lb-rank">' + String(rank).padStart(2, '0') + '</td>' +
            '<td class="lb-name"><div class="lb-player"><div class="lb-avatar">' + escapeHTML(initials) + '</div><span>' + escapeHTML(p.name) + '</span></div></td>' +
            '<td class="lb-level">' + escapeHTML(p.level) + '</td>' +
            '<td>' + ((p.stats && p.stats.tournaments) || 0) + '</td>' +
            '<td>' + ((p.stats && p.stats.wins) || 0) + '</td>' +
            '<td class="lb-points">' + ((p.stats && p.stats.points) || 0) + '</td>' +
            '</tr>';
        });
        html += '</tbody></table>';
        content.innerHTML = html;
      }

      tabsWrap.addEventListener('click', function(e) {
        var tab = e.target.closest('.lb-tab');
        if (!tab) return;
        tabsWrap.querySelectorAll('.lb-tab').forEach(function(t) { t.classList.remove('active'); });
        tab.classList.add('active');
        renderLeaderboard(tab.dataset.cat);
      });

      loadPlayers();
    })();

    // ═══ NEWS / BLOG ═══
    (function() {
      var grid = document.getElementById('newsGrid');
      if (!grid) return;
      fetchWithTimeout('data/blog-posts.json', 5000)
        .then(function(r) { return r.json(); })
        .then(function(posts) {
          var published = posts.filter(function(p) { return !p.draft; }).slice(0, 3);
          if (!published.length) { grid.closest('section').style.display = 'none'; return; }
          grid.innerHTML = published.map(function(post, i) {
            var delay = i > 0 ? ' reveal-delay-' + i : '';
            var img = post.image || 'images/san/san-toan-canh.jpg';
            var safeSlug = (post.slug || '').replace(/[^a-zA-Z0-9_-]/g, '');
            return '<a href="blog/posts/' + safeSlug + '.html" class="news-card reveal' + delay + '">' +
              '<div class="news-thumb"><img src="' + escapeHTML(img) + '" alt="' + escapeHTML(post.title) + '" loading="lazy"></div>' +
              '<div class="news-body">' +
              '<span class="news-tag">' + escapeHTML(post.tag) + '</span>' +
              '<h4>' + escapeHTML(post.title) + '</h4>' +
              '<p>' + escapeHTML(post.excerpt) + '</p>' +
              '<span class="news-date">' + escapeHTML(post.date) + '</span>' +
              '</div></a>';
          }).join('');
          var obs = new IntersectionObserver(function(entries) {
            entries.forEach(function(e) {
              if (e.isIntersecting) { e.target.classList.add('visible'); obs.unobserve(e.target); }
            });
          }, { threshold: 0.1 });
          grid.querySelectorAll('.reveal').forEach(function(el) { obs.observe(el); });
        })
        .catch(function() { grid.closest('section').style.display = 'none'; });
    })();

    // FAQ accordion
    (function() {
      document.querySelectorAll('.faq-question').forEach(function(btn) {
        btn.addEventListener('click', function() {
          var item = btn.closest('.faq-item');
          var isActive = item.classList.contains('active');
          item.closest('.faq-list').querySelectorAll('.faq-item.active').forEach(function(el) {
            el.classList.remove('active');
            el.querySelector('.faq-question').setAttribute('aria-expanded', 'false');
          });
          if (!isActive) {
            item.classList.add('active');
            btn.setAttribute('aria-expanded', 'true');
          }
        });
      });
    })();

    document.addEventListener('click', function(e) {
      var el = e.target.closest('[data-action]');
      if (!el) return;
      var action = el.getAttribute('data-action');
      if (action === 'open-reg' && typeof window.openRegModal === 'function') window.openRegModal(el);
      else if (action === 'close-reg' && typeof window.closeRegModal === 'function') window.closeRegModal();
      else if (action === 'share-event') shareEvent(el);
    });

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function() {
        navigator.serviceWorker.register('/sw.js').catch(function() {});
      });
    }
