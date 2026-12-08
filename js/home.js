/*
 * home.js — головна сторінка: карусель «Добірки тижня».
 * Карусель — бібліотека Swiper, підключена через CDN (jsDelivr).
 * Обкладинку для кожної добірки (альбом першої пісні) підвантажуємо з Deezer
 * через /api/cover; поки її немає або якщо вона не знайшлася, видно кольорову заглушку.
 */
(function () {
  'use strict';
  var esc = App.esc;
  var wrap = document.getElementById('playlists');

  function renderSlides(data) {
    var byId = {};
    data.songs.forEach(function (s) { byId[s.id] = s; });
    return data.playlists.map(function (p, i) {
      var songs = p.songs.map(function (id) { return byId[id]; }).filter(Boolean);
      return '<div class="swiper-slide !h-auto"><article class="card h-full gap-3">' +
        '<div class="relative -mx-1 -mt-1 flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br ' + GRADIENTS[i % GRADIENTS.length] + '" data-cover="' + esc(songs[0].title + ' ' + songs[0].artist) + '">' +
        '<svg class="h-16 w-16 text-white/70" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>' +
        '<h3 class="font-display text-xl font-extrabold">' + esc(p.title) + '</h3>' +
        '<p class="text-sm text-slate-600 dark:text-slate-400">' + esc(p.desc) + '</p>' +
        '<ol class="flex flex-col gap-1.5 text-sm">' + songs.map(function (s, i) {
          return '<li class="flex gap-2"><span class="w-4 shrink-0 font-bold text-brand dark:text-brand-light">' + (i + 1) + '</span>' +
            '<span class="min-w-0"><span class="font-bold">' + esc(s.title) + '</span> <span class="text-slate-500 dark:text-slate-400">— ' + esc(s.artist) + '</span></span></li>';
        }).join('') + '</ol>' +
        '<a class="link mt-auto text-sm font-bold" href="similar.html?song=' + encodeURIComponent(songs[0].title) + '">Схожі на «' + esc(songs[0].title) + '» →</a>' +
        '</article></div>';
    }).join('');
  }

  var GRADIENTS = ['from-amber-400 to-rose-500', 'from-sky-500 to-indigo-600', 'from-yellow-300 to-sky-500',
    'from-indigo-700 to-slate-900', 'from-orange-300 to-amber-700', 'from-red-500 to-fuchsia-700'];

  /* Підвантажує обкладинки паралельно; помилка однієї не впливає на інші */
  function loadCovers() {
    wrap.querySelectorAll('[data-cover]').forEach(function (box) {
      var q = box.getAttribute('data-cover');
      fetch('/api/cover?q=' + encodeURIComponent(q))
        .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
        .then(function (d) {
          if (!d || !/^https:\/\//.test(d.cover)) return;
          var alt = 'Обкладинка альбому' + (d.album ? ' «' + d.album + '»' : '') + ' — ' + d.artist;
          var big = new Image();
          big.onload = function () {
            // Квадратна обкладинка на всю ширину картки
            box.innerHTML = '<img src="' + esc(d.cover) + '" alt="' + esc(alt) + '" width="500" height="500" class="absolute inset-0 h-full w-full object-cover">';
          };
          big.src = d.cover;
        })
        .catch(function () { /* немає сервера чи Deezer — лишається заглушка */ });
    });
  }

  async function init() {
    try {
      var data = await App.loadData();

      wrap.querySelector('.swiper-wrapper').innerHTML = renderSlides(data);
      if (location.protocol !== 'file:') loadCovers();
      if (typeof Swiper === 'function') {
        new Swiper('#playlists', {
          slidesPerView: 1.1,
          spaceBetween: 12,
          keyboard: { enabled: true },
          a11y: { prevSlideMessage: 'Попередня добірка', nextSlideMessage: 'Наступна добірка' },
          pagination: { el: '.swiper-pagination', clickable: true },
          navigation: { nextEl: '[data-next-slide]', prevEl: '[data-prev-slide]' },
          breakpoints: { 640: { slidesPerView: 2 }, 1024: { slidesPerView: 3 } }
        });
      } else {
        // Якщо CDN недоступний — добірки показуються звичайною сіткою
        wrap.querySelector('.swiper-wrapper').className = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3';
        document.querySelectorAll('[data-next-slide],[data-prev-slide]').forEach(function (b) { b.hidden = true; });
      }
    } catch (e) {
      App.showLoadError(wrap, e, function () { location.reload(); });
    }
  }
  init();
})();
