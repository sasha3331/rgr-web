/*
 * common.js — спільне для всіх сторінок:
 * завантаження даних (fetch + async/await), перемикач теми, мобільне меню,
 * підсвічування поточної сторінки, спливаюче вікно контактів, рендер рядка пісні.
 */
(function () {
  'use strict';

  /* ---------- Дані компанії (заміни на реальні) ---------- */
  var CONTACT = {
    name: 'Мій саундтрек',
    email: 'hello@example.com',
    phone: '+380 (00) 000-00-00',
    address: 'Львів, вул. Прикладна, 1',
    hours: 'Пн–Пт, 10:00–18:00'
  };

  /* ---------- Аналітика (Google Analytics 4) ----------
   * Впиши ідентифікатор вимірювання з Google Analytics (вигляду 'G-XXXXXXXXXX').
   * Поки рядок порожній, аналітика не завантажується. На localhost вона не вмикається ніколи. */
  var GA_ID = '';
  if (GA_ID && /^G-[A-Z0-9]+$/.test(GA_ID) && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && location.protocol !== 'file:') {
    var ga = document.createElement('script');
    ga.async = true;
    ga.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(ga);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', GA_ID, { anonymize_ip: true });
  }

  /* ---------- Утиліти ---------- */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- Завантаження каталогу ---------- */
  var dataPromise = null;
  function loadData() {
    if (!dataPromise) {
      dataPromise = (async function () {
        var res = await fetch('data/songs.json');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var data = await res.json();
        if (!data || !Array.isArray(data.songs) || !data.songs.length) throw new Error('Порожній каталог');
        return data;
      })();
      dataPromise.catch(function () { dataPromise = null; });   // дозволяє повторну спробу
    }
    return dataPromise;
  }

  /* Завантаження будь-якого JSON-файлу сайту (з кешем на час сторінки) */
  var jsonCache = {};
  function loadJSON(url) {
    if (!jsonCache[url]) {
      jsonCache[url] = fetch(url).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status + ' для ' + url);
        return res.json();
      });
      jsonCache[url].catch(function () { delete jsonCache[url]; });
    }
    return jsonCache[url];
  }

  /* Повідомлення про помилку завантаження з кнопкою «Спробувати ще раз» */
  function showLoadError(container, err, retry) {
    var fileHint = location.protocol === 'file:'
      ? ' Сторінку відкрито як файл, а браузер блокує fetch для file://. Запусти локальний сервер (наприклад, Live Server у VS Code або <code>npx serve</code>).'
      : '';
    container.innerHTML =
      '<div class="card border-red-300 dark:border-red-800" role="alert">' +
      '<p class="font-bold">Не вдалося завантажити каталог пісень.</p>' +
      '<p class="text-sm text-slate-600 dark:text-slate-400">Причина: ' + esc(err && err.message || 'невідома') + '.' + fileHint + '</p>' +
      '<button type="button" class="btn btn-primary self-start" data-retry>Спробувати ще раз</button></div>';
    container.querySelector('[data-retry]').addEventListener('click', retry);
  }

  /* ---------- Тема (світла/темна), збереження в localStorage ---------- */
  function storedTheme() { try { return localStorage.getItem('theme'); } catch (e) { return null; } }
  function applyTheme(t) {
    document.documentElement.classList.toggle('dark', t === 'dark');
    document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(t === 'dark'));
      b.setAttribute('aria-label', t === 'dark' ? 'Увімкнути світлу тему' : 'Увімкнути темну тему');
      b.title = b.getAttribute('aria-label');
    });
  }
  function currentTheme() { return document.documentElement.classList.contains('dark') ? 'dark' : 'light'; }
  applyTheme(currentTheme());
  document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
    b.addEventListener('click', function () {
      var t = currentTheme() === 'dark' ? 'light' : 'dark';
      applyTheme(t);
      try { localStorage.setItem('theme', t); } catch (e) { /* приватний режим — тема просто не збережеться */ }
    });
  });
  // Якщо користувач не обирав тему вручну — стежимо за системною
  if (window.matchMedia && !storedTheme()) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function (e) {
      if (!storedTheme()) applyTheme(e.matches ? 'dark' : 'light');
    });
  }

  /* ---------- Мобільне меню ---------- */
  var menuBtn = document.getElementById('menu-btn'), menu = document.getElementById('main-nav');
  if (menuBtn && menu) {
    menuBtn.addEventListener('click', function () {
      var open = menu.classList.toggle('hidden') === false;
      menuBtn.setAttribute('aria-expanded', String(open));
    });
  }

  /* ---------- Поточна сторінка в меню ---------- */
  var page = document.body.getAttribute('data-page');
  document.querySelectorAll('[data-nav]').forEach(function (a) {
    if (a.getAttribute('data-nav') === page) a.setAttribute('aria-current', 'page');
  });

  /* ---------- Спливаюче вікно контактів ---------- */
  var modal = document.getElementById('contacts-modal'), lastFocus = null;
  if (modal) {
    modal.querySelector('[data-c-name]').textContent = CONTACT.name;
    modal.querySelector('[data-c-list]').innerHTML = [
      ['Email', CONTACT.email], ['Телефон', CONTACT.phone], ['Адреса', CONTACT.address], ['Години роботи', CONTACT.hours]
    ].map(function (r) {
      return '<div><dt class="text-sm text-slate-500 dark:text-slate-400">' + esc(r[0]) + '</dt><dd class="font-bold break-words">' + esc(r[1]) + '</dd></div>';
    }).join('');

    var openModal = function () {
      lastFocus = document.activeElement;
      modal.classList.remove('hidden'); modal.classList.add('flex');
      document.body.classList.add('overflow-hidden');
      modal.querySelector('[data-c-status]').textContent = '';
      modal.querySelector('[data-c-close]').focus();
    };
    var closeModal = function () {
      modal.classList.add('hidden'); modal.classList.remove('flex');
      document.body.classList.remove('overflow-hidden');
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    };
    document.querySelectorAll('[data-contacts]').forEach(function (b) { b.addEventListener('click', openModal); });
    modal.querySelectorAll('[data-c-close]').forEach(function (b) { b.addEventListener('click', closeModal); });
    modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });
    modal.querySelector('[data-c-copy]').addEventListener('click', function () {
      var st = modal.querySelector('[data-c-status]');
      var fail = function () { st.textContent = 'Не вдалося скопіювати. Виділи адресу вручну.'; };
      try { navigator.clipboard.writeText(CONTACT.email).then(function () { st.textContent = 'Email скопійовано.'; }, fail); }
      catch (e) { fail(); }
    });
    document.addEventListener('keydown', function (e) {
      if (modal.classList.contains('hidden')) return;
      if (e.key === 'Escape') { closeModal(); return; }
      if (e.key === 'Tab') {   // фокус не виходить за межі вікна
        var f = modal.querySelectorAll('button, a[href]'), first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
  }

  /* ---------- Рядок пісні у списку результатів ---------- */
  function chip(text, strong) {
    return '<span class="chip' + (strong ? ' chip-strong' : '') + '">' + esc(text) + '</span>';
  }
  function songRow(rank, song, percent, label, reasons, extraLink) {
    var q = encodeURIComponent(song.title + ' ' + song.artist);
    return '<li class="card grid grid-cols-[2rem_minmax(0,1fr)_auto] gap-x-4 gap-y-2 items-start">' +
      '<span class="font-display text-2xl font-extrabold text-brand dark:text-brand-light">' + rank + '</span>' +
      '<div><p class="font-bold break-words">' + esc(song.title) + '</p><p class="text-sm text-slate-500 dark:text-slate-400">' + esc(song.artist) + '</p></div>' +
      '<p class="text-right font-display text-xl font-extrabold tabular-nums">' + percent + '%<span class="block text-xs font-normal text-slate-500 dark:text-slate-400">' + esc(label) + '</span></p>' +
      '<div class="col-start-2 col-span-2 flex flex-wrap gap-1.5">' + reasons.join('') + '</div>' +
      '<div class="col-start-2 col-span-2 flex flex-wrap gap-x-4 gap-y-1 text-sm font-bold">' +
      '<a class="link" href="https://music.youtube.com/search?q=' + q + '" target="_blank" rel="noopener">YouTube Music</a>' +
      '<a class="link" href="https://open.spotify.com/search/' + q + '" target="_blank" rel="noopener">Spotify</a>' +
      (extraLink || '') + '</div></li>';
  }

  /* ---------- Смужка-індикатор ознаки (0–1) ---------- */
  function bar(label, v) {
    var p = Math.round(v * 100);
    return '<div><div class="flex justify-between text-sm text-slate-500 dark:text-slate-400"><span>' + label + '</span><span>' + p + '%</span></div>' +
      '<div class="mt-1 h-2 rounded bg-slate-200 dark:bg-slate-800 overflow-hidden"><div class="h-full rounded bg-brand dark:bg-brand-light" style="width:' + p + '%"></div></div></div>';
  }

  window.App = { CONTACT: CONTACT, esc: esc, loadData: loadData, loadJSON: loadJSON, showLoadError: showLoadError, chip: chip, songRow: songRow, bar: bar };
})();
