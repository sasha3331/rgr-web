/*
 * similar.js — пошук схожих пісень за назвою та (необов'язково) виконавцем.
 * 1) /api/search знаходить пісні в Deezer. Якщо під запит підходить кілька різних пісень,
 *    сторінка показує список і питає, яку саме шукали (Recommend.chooseCandidates).
 * 2) /api/similar?id=… повертає треки схожих виконавців для вибраної пісні.
 * 3) Якщо пісня є в нашому каталозі — ще й порівняння за енергією, настроєм, звучанням і темпом.
 * Якщо Deezer недоступний, лишається пошук у каталозі.
 * Підтримує посилання виду similar.html?song=Назва&artist=Виконавець.
 */
(function () {
  'use strict';
  var esc = App.esc, chip = App.chip;
  var form = document.getElementById('search-form');
  var input = document.getElementById('song-input'), artistInput = document.getElementById('artist-input');
  var deezerOut = document.getElementById('deezer-out'), out = document.getElementById('sim-out');
  var err = document.getElementById('song-error');
  var DATA = null, pending = null, choices = [];

  function pickButton(s) {
    return '<button type="button" class="pill" data-sim="' + esc(s.title) + '" data-artist="' + esc(s.artist) + '">' + esc(s.title) + ' — ' + esc(s.artist) + '</button>';
  }

  function setError(msg) {
    err.textContent = msg || '';
    input.setAttribute('aria-invalid', msg ? 'true' : 'false');
  }

  function loading(text) {
    deezerOut.innerHTML = '<p class="card text-slate-500 dark:text-slate-400" role="status">' + esc(text) + '</p>';
  }

  /* ---------- Запити до серверних функцій ---------- */
  async function api(path, params, signal) {
    var qs = Object.keys(params).filter(function (k) { return params[k]; })
      .map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
    var res = await fetch(path + '?' + qs, { signal: signal });
    var body = null;
    try { body = await res.json(); } catch (e) { /* не JSON — наприклад, сторінка 404 статичного сервера */ }
    if (!res.ok) {
      var e2 = new Error(body && body.error ? body.error : 'Сервер відповів зі статусом ' + res.status);
      e2.status = res.status; e2.noApi = !body;
      throw e2;
    }
    return body;
  }

  function newRequest() {
    if (pending) pending.abort();             // скасовуємо попередній запит, якщо користувач шукає знову
    pending = new AbortController();
    return pending.signal;
  }

  function cover(t, size) {
    return t.cover
      ? '<img src="' + esc(t.cover) + '" alt="" width="' + size + '" height="' + size + '" loading="lazy" class="shrink-0 rounded-lg object-cover" style="width:' + size + 'px;height:' + size + 'px">'
      : '<span class="shrink-0 rounded-lg bg-slate-200 dark:bg-slate-800" style="width:' + size + 'px;height:' + size + 'px"></span>';
  }

  function deezerRow(t, i) {
    var q = encodeURIComponent(t.title + ' ' + t.artist);
    return '<li class="card grid grid-cols-[2rem_3.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-2">' +
      '<span class="font-display text-2xl font-extrabold text-brand dark:text-brand-light">' + (i + 1) + '</span>' + cover(t, 56) +
      '<div class="min-w-0"><p class="font-bold break-words">' + esc(t.title) + '</p><p class="text-sm text-slate-500 dark:text-slate-400">' + esc(t.artist) + (t.album ? ' · ' + esc(t.album) : '') + '</p></div>' +
      '<div class="col-start-3 flex flex-wrap gap-x-4 gap-y-1 text-sm font-bold">' +
      (t.link ? '<a class="link" href="' + esc(t.link) + '" target="_blank" rel="noopener">Deezer</a>' : '') +
      '<a class="link" href="https://music.youtube.com/search?q=' + q + '" target="_blank" rel="noopener">YouTube Music</a>' +
      '<a class="link" href="https://open.spotify.com/search/' + q + '" target="_blank" rel="noopener">Spotify</a>' +
      '<button type="button" class="link" data-track-id="' + esc(t.id) + '" data-sim="' + esc(t.title) + '" data-artist="' + esc(t.artist) + '">Схожі на цю</button></div></li>';
  }

  function renderDeezer(d) {
    var s = d.seed;
    deezerOut.innerHTML = '<section class="card gap-4"><p class="eyebrow">Знайдено в Deezer</p>' +
      '<div class="flex items-center gap-4">' +
      (s.coverLarge ? '<img src="' + esc(s.coverLarge) + '" alt="Обкладинка альбому ' + esc(s.album) + '" width="96" height="96" class="h-24 w-24 shrink-0 rounded-xl object-cover">' : '') +
      '<div class="min-w-0"><h2 class="font-display text-2xl sm:text-3xl font-extrabold break-words">' + esc(s.title) + '</h2>' +
      '<p class="text-slate-600 dark:text-slate-400">' + esc(s.artist) + (s.album ? ' · ' + esc(s.album) : '') + '</p>' +
      (s.link ? '<a class="link text-sm" href="' + esc(s.link) + '" target="_blank" rel="noopener">Відкрити в Deezer</a>' : '') + '</div></div></section>' +
      '<ol class="flex flex-col gap-2.5">' + d.tracks.map(deezerRow).join('') + '</ol>' +
      '<p class="text-xs text-slate-500 dark:text-slate-400">Дані та обкладинки: <a class="link" href="https://www.deezer.com" target="_blank" rel="noopener">Deezer</a>.</p>';
  }

  function renderDeezerError(e) {
    var msg;
    if (location.protocol === 'file:' || e.noApi) msg = 'Пошук у Deezer працює лише через сервер сайту (npm start або опублікована версія). Нижче — результати з нашого каталогу.';
    else if (e.status === 404) msg = esc(e.message) + '. Перевір назву або додай виконавця, наприклад «Shum Go_A».';
    else msg = 'Deezer зараз недоступний (' + esc(e.message) + '). Нижче — результати з нашого каталогу.';
    deezerOut.innerHTML = '<p class="card border-amber-300 text-sm dark:border-amber-700" role="status">' + msg + '</p>';
  }

  /* ---------- Наш каталог ---------- */
  function renderLocal(q, artist, deezerOk) {
    if (!DATA) { out.innerHTML = ''; return; }
    var found = Recommend.search(DATA.songs, q), a = Recommend.norm(artist);
    if (a) found = found.filter(function (x) { var n = Recommend.norm(x.song.artist); return n.indexOf(a) > -1 || a.indexOf(n) > -1; });
    if (!found.length) {
      out.innerHTML = deezerOk ? '' :
        '<section class="card gap-3"><h2 class="font-display text-2xl font-extrabold">Не знайшов «' + esc(q) + '» у каталозі</h2>' +
        '<p class="text-slate-600 dark:text-slate-400">У нашому каталозі ' + DATA.songs.length + ' треків. Найближчі варіанти:</p>' +
        '<div class="flex flex-wrap gap-2">' + Recommend.closestTitles(DATA.songs, q, 5).map(pickButton).join('') + '</div></section>';
      return;
    }
    var seed = found[0].song, list = Recommend.similar(DATA.songs, seed, deezerOk ? 5 : 8);
    var html = '<section class="card gap-4"><p class="eyebrow">' + (deezerOk ? 'Також у нашому каталозі' : 'З нашого каталогу') + '</p>' +
      '<h2 class="font-display text-2xl sm:text-3xl font-extrabold break-words">' + esc(seed.title) + ' — ' + esc(seed.artist) + '</h2>' +
      '<div class="flex flex-wrap gap-1.5">' + seed.genres.map(function (g) { return chip(DATA.genres[g], true); }).join('') + chip(DATA.langs[seed.lang]) + '</div>' +
      '<div class="grid gap-3 sm:grid-cols-2 sm:gap-x-6">' +
      App.bar('Енергія', seed.energy) + App.bar('Настрій', seed.mood) + App.bar('Живе звучання', seed.acoustic) + App.bar('Темп', seed.tempo) + '</div>';
    var others = found.slice(1, 4).filter(function (x) { return x.score >= 2; });
    if (others.length) html += '<div class="flex flex-wrap items-center gap-2 text-sm text-slate-500 dark:text-slate-400"><span>Може, ти мав на увазі:</span>' + others.map(function (x) { return pickButton(x.song); }).join('') + '</div>';
    html += '</section><ol class="flex flex-col gap-2.5">';
    list.forEach(function (r, i) {
      var s = r.song, why = [];
      r.sharedGenres.forEach(function (g) { why.push(chip(DATA.genres[g], true)); });
      if (r.diff.energy < .15) why.push(chip('схожа енергія'));
      if (r.diff.mood < .15) why.push(chip('схожий настрій'));
      if (r.diff.acoustic < .15) why.push(chip('схоже звучання'));
      if (r.diff.tempo < .12) why.push(chip('схожий темп'));
      if (s.lang === seed.lang) why.push(chip(DATA.langs[s.lang]));
      html += App.songRow(i + 1, s, r.percent, 'схожість', why.slice(0, 4),
        '<button type="button" class="link" data-sim="' + esc(s.title) + '" data-artist="' + esc(s.artist) + '">Схожі на цю</button>');
    });
    out.innerHTML = html + '</ol>';
  }

  /* ---------- Уточнення: яку саме пісню шукали ---------- */
  function renderChoice(options, reason, title, artist) {
    choices = options;
    var head = reason === 'artist'
      ? 'Не знайшов «' + esc(title) + '» у виконанні ' + esc(artist) + '. Може, одна з цих?'
      : reason === 'many'
        ? 'Знайшов кілька пісень «' + esc(title) + '». Яку саме ти шукав?'
        : 'Уточни, яку пісню ти шукав';
    deezerOut.innerHTML = '<section class="card gap-4" aria-labelledby="choice-title">' +
      '<h2 id="choice-title" class="font-display text-2xl font-extrabold" tabindex="-1">' + head + '</h2>' +
      '<ul class="grid gap-2.5 sm:grid-cols-2">' + options.map(function (t, i) {
        return '<li><button type="button" class="option w-full !flex-row items-center gap-3" data-choose="' + i + '">' + cover(t, 48) +
          '<span class="min-w-0"><span class="block font-bold break-words">' + esc(t.title) + '</span>' +
          '<span class="block text-sm text-slate-500 dark:text-slate-400">' + esc(t.artist) + (t.album ? ' · ' + esc(t.album) : '') + '</span></span></button></li>';
      }).join('') + '</ul>' +
      '<p class="text-sm text-slate-500 dark:text-slate-400">Немає потрібної? Додай або зміни виконавця в полі вище.</p></section>';
    out.innerHTML = '';
    var h = document.getElementById('choice-title');
    if (h) h.focus({ preventScroll: true });
  }

  /* ---------- Схожі для конкретної пісні ---------- */
  /* Поля форми тут не змінюються: що ввела людина, те й лишається (порожній «Виконавець» — теж) */
  async function loadSimilar(t) {
    updateUrl(input.value.trim() || t.title, artistInput.value.trim(), t.id);
    loading('Шукаю пісні, схожі на «' + t.title + '»…');
    out.innerHTML = '';
    var signal = newRequest(), ok = false;
    try {
      renderDeezer(await api('/api/similar', { id: t.id }, signal));
      ok = true;
    } catch (e) {
      if (e.name === 'AbortError') return;
      renderDeezerError(e);
    }
    renderLocal(t.title, t.artist, ok);
  }

  /* ---------- Пошук за формою ---------- */
  async function run(title, artist) {
    var q = String(title || '').trim(), a = String(artist || '').trim();
    if (!q) { setError('Введи назву пісні.'); deezerOut.innerHTML = ''; out.innerHTML = ''; input.focus(); return; }
    if (q.length > 100 || a.length > 100) { setError('Назва або виконавець задовгі: не більше 100 символів.'); return; }
    setError('');
    updateUrl(q, artistInput.value.trim());
    loading('Шукаю «' + q + '»' + (a ? ' — ' + a : '') + ' у Deezer…');
    out.innerHTML = '';
    var signal = newRequest(), found;
    try {
      found = await api('/api/search', { q: q, artist: a }, signal);
    } catch (e) {
      if (e.name === 'AbortError') return;
      renderDeezerError(e);
      renderLocal(q, a, false);
      return;
    }
    var choice = Recommend.chooseCandidates(found.tracks, q, a);
    if (choice.pick) loadSimilar(choice.pick);
    else renderChoice(choice.options, choice.reason, q, a);
  }

  /* В адресі: назва, виконавець (лише якщо його ввели) і id вибраної пісні, щоб після оновлення сторінки
     показати ту саму пісню без повторного уточнення */
  function updateUrl(title, artist, id) {
    try { history.replaceState(null, '', '?song=' + encodeURIComponent(title) + (artist ? '&artist=' + encodeURIComponent(artist) : '') + (id ? '&id=' + encodeURIComponent(id) : '')); }
    catch (e) { /* file:// у деяких браузерах */ }
  }

  async function init() {
    form.addEventListener('submit', function (e) { e.preventDefault(); run(input.value, artistInput.value); });
    input.addEventListener('input', function () { if (input.value.trim()) setError(''); });
    document.addEventListener('click', function (e) {
      var c = e.target.closest('[data-choose]');
      if (c) { loadSimilar(choices[+c.getAttribute('data-choose')]); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      var b = e.target.closest('[data-sim]');
      if (!b) return;
      window.scrollTo({ top: 0, behavior: 'smooth' });
      var id = b.getAttribute('data-track-id');
      // Нова пісня: у полі назви — її назва, поле виконавця очищуємо (його ніхто не вводив).
      // Виконавця все одно передаємо в пошук, щоб не перепитувати, яку саме пісню мали на увазі.
      input.value = b.getAttribute('data-sim'); artistInput.value = '';
      if (id) loadSimilar({ id: id, title: b.getAttribute('data-sim'), artist: b.getAttribute('data-artist') || '' });
      else run(input.value, b.getAttribute('data-artist') || '');
    });
    try {
      DATA = await App.loadData();
      document.getElementById('titles').innerHTML = DATA.songs.map(function (s) { return '<option value="' + esc(s.title) + '"></option>'; }).join('');
      var artists = {};
      DATA.songs.forEach(function (s) { artists[s.artist] = true; });
      document.getElementById('artists').innerHTML = Object.keys(artists).sort().map(function (a) { return '<option value="' + esc(a) + '"></option>'; }).join('');
      document.getElementById('all-list').innerHTML = DATA.songs
        .slice().sort(function (a, b) { return a.title.localeCompare(b.title, 'uk'); })
        .map(function (s) { return '<button type="button" class="pill" data-sim="' + esc(s.title) + '" data-artist="' + esc(s.artist) + '">' + esc(s.title) + '</button>'; }).join('');
    } catch (e) {
      // Каталог не завантажився — пошук через Deezer усе одно спробуємо
      document.getElementById('all-list').textContent = 'Каталог не завантажився.';
    }
    var params = new URLSearchParams(location.search);
    input.value = params.get('song') || 'Blinding Lights';
    artistInput.value = params.get('artist') || '';
    var startId = params.get('id');
    if (startId && /^\d{1,15}$/.test(startId)) loadSimilar({ id: startId, title: input.value, artist: artistInput.value });
    else run(input.value, artistInput.value);
  }
  init();
})();
