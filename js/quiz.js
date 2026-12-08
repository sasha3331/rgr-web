/*
 * quiz.js — тест музичних уподобань (6 питань) і добірка за профілем.
 * Стан інтерфейсу: state.step (номер питання) і state.answers (вибрані варіанти).
 * Питання: щоразу 20 випадкових із банку (~120 питань) без повторів у межах тесту;
 * спершу ті, яких людина ще не бачила (список пройдених зберігається в localStorage).
 *
 * Добірка береться наживо з жанрових чартів Deezer (/api/quiz): відповіді визначають
 * до 3 жанрів і темп, сервер добирає популярні треки з потрібним BPM.
 * Якщо Deezer недоступний — добірка з власного каталогу (js/recommend.js).
 */
(function () {
  'use strict';
  var esc = App.esc, chip = App.chip;

  /* Питання. fx — бажані ознаки, genres/genreWeight — жанри, langs — мови */
  /* Питання тесту: щоразу 20 випадкових із банку data/questions.json (див. js/quizbank.js) */
  var QUESTIONS = [], BANK = null, SEEN_KEY = 'quizSeen';

  var stage = document.getElementById('stage'), prog = document.getElementById('prog');
  var DATA = null, state = { step: 0, answers: {} };

  function drawProgress() {
    var done = Math.min(state.step, QUESTIONS.length), pct = Math.round(done / QUESTIONS.length * 100);
    prog.innerHTML = '<span class="block h-full rounded-full bg-brand transition-[width] duration-300 dark:bg-brand-light" style="width:' + pct + '%"></span>';
    prog.setAttribute('aria-valuemax', String(QUESTIONS.length));
    prog.setAttribute('aria-valuenow', String(done));
  }

  /* Новий набір питань: 20 випадкових, спершу небачені */
  function newQuiz() {
    var seen = [];
    try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch (e) { seen = []; }
    QUESTIONS = QuizBank.pick(BANK, Array.isArray(seen) ? seen : []);
    state = { step: 0, answers: {} };
  }

  /* Після завершення тесту позначаємо його питання як побачені */
  function rememberSeen() {
    try {
      var seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
      localStorage.setItem(SEEN_KEY, JSON.stringify(QuizBank.remember(Array.isArray(seen) ? seen : [], QUESTIONS, BANK.questions.length)));
    } catch (e) { /* приватний режим — питання все одно випадкові */ }
  }

  function showQuestion() {
    var q = QUESTIONS[state.step], sel = state.answers[q.id] || [];
    drawProgress();
    var html = '<section class="card gap-5"><p class="text-sm text-slate-500 dark:text-slate-400">Питання ' + (state.step + 1) + ' з ' + QUESTIONS.length + '</p>' +
      '<h2 class="font-display text-2xl sm:text-3xl font-extrabold text-balance" id="q-title" tabindex="-1">' + esc(q.text) + '</h2>' +
      (q.hint ? '<p class="text-sm text-slate-500 dark:text-slate-400 -mt-3">' + esc(q.hint) + '</p>' : '') +
      '<div class="grid gap-2.5 sm:grid-cols-2" role="group" aria-labelledby="q-title">';
    q.options.forEach(function (o, i) {
      html += '<button type="button" class="option" data-i="' + i + '" aria-pressed="' + (sel.indexOf(i) > -1) + '"><span class="font-bold">' + esc(o.label) + '</span>' +
        (o.sub ? '<span class="text-sm text-slate-500 dark:text-slate-400">' + esc(o.sub) + '</span>' : '') + '</button>';
    });
    html += '</div>';
    if (q.type === 'multi') html += '<p class="text-sm text-slate-500 dark:text-slate-400" data-count aria-live="polite">Вибрано: ' + sel.length + ' з ' + q.max + '</p>';
    html += '<div class="flex flex-wrap justify-between gap-3"><button type="button" class="btn" data-back' + (state.step === 0 ? ' disabled' : '') + '>Назад</button>';
    if (q.type === 'multi') html += '<button type="button" class="btn btn-primary" data-next>' + (state.step === QUESTIONS.length - 1 ? 'Показати добірку' : 'Далі') + '</button>';
    html += '</div></section>';
    stage.innerHTML = html;

    stage.querySelectorAll('.option').forEach(function (b) {
      b.addEventListener('click', function () {
        var i = +b.getAttribute('data-i'), cur = (state.answers[q.id] || []).slice();
        if (q.type === 'single') { state.answers[q.id] = [i]; next(); return; }
        var pos = cur.indexOf(i);
        if (pos > -1) cur.splice(pos, 1);
        else if (cur.length < q.max) cur.push(i);
        else { stage.querySelector('[data-count]').textContent = 'Можна вибрати не більше ' + q.max + '. Зніми один із варіантів.'; return; }
        state.answers[q.id] = cur;
        stage.querySelectorAll('.option').forEach(function (x) { x.setAttribute('aria-pressed', String(cur.indexOf(+x.getAttribute('data-i')) > -1)); });
        stage.querySelector('[data-count]').textContent = 'Вибрано: ' + cur.length + ' з ' + q.max;
      });
    });
    stage.querySelector('[data-back]').addEventListener('click', function () { if (state.step > 0) { state.step--; showQuestion(); focusTitle(); } });
    var nx = stage.querySelector('[data-next]');
    if (nx) nx.addEventListener('click', next);
  }

  function focusTitle() { var t = document.getElementById('q-title'); if (t) t.focus({ preventScroll: true }); }

  function next() {
    state.step++;
    if (state.step >= QUESTIONS.length) showResult(); else { showQuestion(); focusTitle(); }
  }

  function word(x, lo, mid, hi) { return x < .35 ? lo : (x < .65 ? mid : hi); }

  /* Жанри для Deezer: явний вибір у питанні 5 важить найбільше, далі «ідеальний вечір»,
   * а відповідь про звучання трохи підштовхує до живих або електронних жанрів */
  function pickGenres(profile) {
    var w = {};
    Object.keys(profile.genres).forEach(function (g) { w[g] = profile.genres[g]; });
    var ac = profile.target.acoustic;
    if (ac !== null && ac >= .7) ['folk', 'jazz', 'indie'].forEach(function (g) { w[g] = (w[g] || 0) + .2; });
    if (ac !== null && ac <= .3) ['electronic', 'hiphop'].forEach(function (g) { w[g] = (w[g] || 0) + .2; });
    var keys = Object.keys(w).filter(function (g) { return w[g] > 0; }).sort(function (a, b) { return w[b] - w[a]; });
    return (keys.length ? keys : ['pop', 'rock', 'electronic']).slice(0, 3);
  }

  /* Треки, які вже показували в попередніх проходженнях: сервер їх пропускає, щоб добірка щоразу була новою */
  var SHOWN_KEY = 'quizShownTracks';
  function shownTracks() {
    try { var v = JSON.parse(localStorage.getItem(SHOWN_KEY) || '[]'); return Array.isArray(v) ? v.filter(function (x) { return /^\d{1,15}$/.test(String(x)); }) : []; }
    catch (e) { return []; }
  }
  function rememberTracks(ids) {
    try { localStorage.setItem(SHOWN_KEY, JSON.stringify(shownTracks().concat(ids).slice(-60))); } catch (e) { /* приватний режим */ }
  }

  async function fetchQuiz(genres, tempo, langs) {
    var seed = Math.floor(Math.random() * 1e9);
    var url = '/api/quiz?genres=' + encodeURIComponent(genres.join(',')) + (tempo === null ? '' : '&tempo=' + tempo.toFixed(2)) +
      '&seed=' + seed + (langs.length ? '&langs=' + langs.join(',') : '') + (shownTracks().length ? '&exclude=' + shownTracks().join(',') : '');
    var res = await fetch(url);
    var body = null;
    try { body = await res.json(); } catch (e) { /* не JSON — серверних функцій немає */ }
    if (!res.ok) { var err = new Error(body && body.error ? body.error : 'Сервер відповів зі статусом ' + res.status); err.noApi = !body; throw err; }
    return body;
  }

  function deezerRow(t, i, target) {
    var q = encodeURIComponent(t.title + ' ' + t.artist), why = [chip(t.genreName, true)];
    if (t.bpm && t.tempoMatch !== null && t.tempoMatch >= .7) why.push(chip('≈' + t.bpm + ' BPM — твій темп'));
    else if (t.bpm) why.push(chip('≈' + t.bpm + ' BPM'));
    if (t.chartPosition && t.chartPosition <= 10) why.push(chip('топ-10 чарту'));
    var img = t.cover
      ? '<img src="' + esc(t.cover) + '" alt="" width="56" height="56" loading="lazy" class="h-14 w-14 rounded-lg object-cover">'
      : '<span class="h-14 w-14 rounded-lg bg-slate-200 dark:bg-slate-800"></span>';
    return '<li class="card grid grid-cols-[2rem_3.5rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2">' +
      '<span class="font-display text-2xl font-extrabold text-brand dark:text-brand-light">' + (i + 1) + '</span>' + img +
      '<div class="min-w-0"><p class="font-bold break-words">' + esc(t.title) + '</p><p class="text-sm text-slate-500 dark:text-slate-400">' + esc(t.artist) + '</p></div>' +
      '<p class="text-right font-display text-xl font-extrabold tabular-nums">' + t.percent + '%<span class="block text-xs font-normal text-slate-500 dark:text-slate-400">збіг</span></p>' +
      '<div class="col-start-3 col-span-2 flex flex-wrap gap-1.5">' + why.join('') + '</div>' +
      '<div class="col-start-3 col-span-2 flex flex-wrap gap-x-4 gap-y-1 text-sm font-bold">' +
      (t.link ? '<a class="link" href="' + esc(t.link) + '" target="_blank" rel="noopener">Deezer</a>' : '') +
      '<a class="link" href="https://music.youtube.com/search?q=' + q + '" target="_blank" rel="noopener">YouTube Music</a>' +
      '<a class="link" href="https://open.spotify.com/search/' + q + '" target="_blank" rel="noopener">Spotify</a>' +
      '<a class="link" href="similar.html?song=' + encodeURIComponent(t.title + ' ' + t.artist) + '">Схожі пісні</a></div></li>';
  }

  function localRows(list, profile) {
    return list.map(function (r, i) {
      var s = r.song, why = [];
      r.matchedGenres.forEach(function (g) { why.push(chip(DATA.genres[g], true)); });
      if (r.diff.energy < .2) why.push(chip('енергія збігається'));
      if (r.diff.mood < .2) why.push(chip('схожий настрій'));
      if (r.diff.acoustic < .2) why.push(chip('схоже звучання'));
      if (r.diff.tempo < .15) why.push(chip('твій темп'));
      if (profile.hasLang && profile.langs[s.lang]) why.push(chip(DATA.langs[s.lang]));
      return App.songRow(i + 1, s, r.percent, 'збіг', why.slice(0, 4),
        '<a class="link" href="similar.html?song=' + encodeURIComponent(s.title) + '">Схожі пісні</a>');
    }).join('');
  }

  async function showResult() {
    drawProgress();
    rememberSeen();
    var picked = [];
    QUESTIONS.forEach(function (q) { (state.answers[q.id] || []).forEach(function (i) { picked.push(Object.assign({ genreWeight: q.genreWeight || 0 }, q.options[i])); }); });
    var profile = Recommend.buildProfile(picked), t = profile.target;

    var parts = [];
    if (t.energy !== null) parts.push('енергія ' + word(t.energy, 'низька', 'помірна', 'висока'));
    if (t.mood !== null) parts.push('настрій ' + word(t.mood, 'меланхолійний', 'нейтральний', 'світлий'));
    if (t.acoustic !== null) parts.push(word(t.acoustic, 'переважно електронне звучання', 'змішане звучання', 'переважно живі інструменти'));
    if (t.tempo !== null) parts.push('темп ' + word(t.tempo, 'повільний', 'середній', 'швидкий'));
    var title = parts.join(', ');
    title = title.charAt(0).toUpperCase() + title.slice(1);
    var bars = [['Енергія', t.energy], ['Настрій', t.mood], ['Живе звучання', t.acoustic], ['Темп', t.tempo]]
      .filter(function (d) { return d[1] !== null; })
      .map(function (d) { return App.bar(d[0], d[1]); }).join('');
    var genres = pickGenres(profile);

    stage.innerHTML = '<section class="card gap-4"><p class="eyebrow">Твій профіль</p>' +
      '<h2 class="font-display text-2xl sm:text-3xl font-extrabold text-balance" id="q-title" tabindex="-1">' + esc(title) + '</h2>' +
      '<div class="grid gap-3 sm:grid-cols-2 sm:gap-x-6">' + bars + '</div>' +
      '<div class="flex flex-wrap items-center gap-1.5 text-sm text-slate-600 dark:text-slate-400"><span>Жанри для добірки:</span>' +
      genres.map(function (g) { return chip(DATA.genres[g], true); }).join('') + '</div></section>' +
      '<div data-results class="flex flex-col gap-4"><p class="card text-slate-500 dark:text-slate-400" role="status">Збираю добірку з чартів Deezer…</p></div>' +
      '<div class="flex flex-wrap gap-2.5"><button type="button" class="btn btn-primary" data-copy disabled>Скопіювати список</button>' +
      '<button type="button" class="btn" data-again>Пройти ще раз з новими питаннями</button></div><div data-out aria-live="polite"></div>';
    focusTitle();
    stage.querySelector('[data-again]').addEventListener('click', function () { newQuiz(); showQuestion(); focusTitle(); window.scrollTo(0, 0); });

    var box = stage.querySelector('[data-results]'), lines = [];
    try {
      var d = await fetchQuiz(genres, t.tempo, Object.keys(profile.langs));
      var html = '<ol class="flex flex-col gap-2.5">' +
        d.tracks.map(function (tr, i) { return deezerRow(tr, i, d.targetBpm); }).join('') + '</ol>' +
        '<p class="text-xs text-slate-500 dark:text-slate-400">Дані та обкладинки: <a class="link" href="https://www.deezer.com" target="_blank" rel="noopener">Deezer</a>.</p>';
      lines = d.tracks.map(function (tr) { return tr.title + ' — ' + tr.artist; });
      rememberTracks(d.tracks.map(function (tr) { return tr.id; }));
      // Українську сервер уже врахував. «Інші мови» і «без слів» у Deezer не визначити — додаємо пісні з каталогу
      var langs = Object.keys(profile.langs);
      if (profile.hasLang && langs.some(function (l) { return l === 'other' || l === 'inst'; })) {
        var extra = Recommend.recommend(DATA.songs, profile, 3, 2);
        html += '<h3 class="mt-2 font-display text-xl font-extrabold">Також із нашого каталогу, з урахуванням мови</h3><ol class="flex flex-col gap-2.5">' + localRows(extra, profile) + '</ol>';
        lines = lines.concat(extra.map(function (r) { return r.song.title + ' — ' + r.song.artist; }));
      }
      box.innerHTML = html;
    } catch (e) {
      var list = Recommend.recommend(DATA.songs, profile, 8, 3);
      var why = (location.protocol === 'file:' || e.noApi)
        ? 'Добірка з Deezer працює лише через сервер сайту (npm start або опублікована версія).'
        : 'Не вдалося отримати добірку з Deezer (' + esc(e.message) + ').';
      box.innerHTML = '<p class="card border-amber-300 text-sm dark:border-amber-700" role="status">' + why + ' Нижче — добірка з нашого каталогу.</p>' +
        '<ol class="flex flex-col gap-2.5">' + localRows(list, profile) + '</ol>';
      lines = list.map(function (r) { return r.song.title + ' — ' + r.song.artist; });
    }

    var text = lines.map(function (l, i) { return (i + 1) + '. ' + l; }).join('\n');
    var copyBtn = stage.querySelector('[data-copy]');
    copyBtn.disabled = false;
    copyBtn.addEventListener('click', function () {
      var out = stage.querySelector('[data-out]');
      var fallback = function () {
        out.innerHTML = '<label class="text-sm" for="copy-area">Скопіюй список вручну:</label><textarea id="copy-area" class="field mt-1 min-h-32" readonly></textarea>';
        var ta = out.querySelector('textarea'); ta.value = text; ta.focus(); ta.select();
      };
      try { navigator.clipboard.writeText(text).then(function () { out.innerHTML = '<p class="text-sm">Список скопійовано.</p>'; }, fallback); }
      catch (e) { fallback(); }
    });
  }

  async function init() {
    stage.innerHTML = '<p class="card text-slate-500 dark:text-slate-400">Завантажую каталог…</p>';
    try {
      var both = await Promise.all([App.loadData(), App.loadJSON('data/questions.json')]);
      DATA = both[0]; BANK = both[1];
      // Варіанти для питань «обери жанри» беремо зі списку жанрів каталогу
      var genreOptions = Object.keys(DATA.genres).map(function (k) { return { label: DATA.genres[k], genres: [k] }; });
      BANK.questions.forEach(function (q) { if (q.options === 'genres') q.options = genreOptions; });
      newQuiz();
      showQuestion();
    } catch (err) {
      App.showLoadError(stage, err, init);
    }
  }
  init();
})();
