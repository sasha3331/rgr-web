/*
 * recommend.js — чиста логіка підбору пісень (без роботи з DOM).
 * Працює і в браузері (глобальний об'єкт Recommend), і в Node.js (для тестів).
 *
 * Кожна пісня має 4 ознаки в діапазоні 0–1:
 *   energy (енергія), mood (настрій), acoustic (живе звучання), tempo (темп).
 * Схожість рахується як 1 − середньоквадратична відстань між ознаками
 * плюс бонуси за спільні жанри та мову.
 */
(function (root) {
  'use strict';

  var DIMS = ['energy', 'mood', 'acoustic', 'tempo'];

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

  /* Нормалізація рядка для пошуку: нижній регістр, без діакритики й розділових знаків */
  function norm(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9а-яіїєґ' ]/g, ' ')
      .replace(/'/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* Відстань Левенштейна: скільки правок треба, щоб з a отримати b */
  function lev(a, b) {
    var m = a.length, n = b.length, prev = [], cur, i, j;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) {
      cur = [i];
      for (j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }

  /* Пошук пісень за назвою (або «назва виконавець»), з урахуванням опечаток */
  function search(songs, query) {
    var q = norm(query), res = [];
    if (!q) return res;
    songs.forEach(function (s) {
      var t = norm(s.title), full = t + ' ' + norm(s.artist), score = 0;
      if (t === q || full === q) score = 4;
      else if (t.indexOf(q) === 0) score = 3;
      else if (t.indexOf(q) > -1 || full.indexOf(q) > -1) score = 2;
      else if (q.length > 3 && lev(t, q) <= Math.max(2, Math.floor(q.length / 5))) score = 1;
      if (score) res.push({ song: s, score: score });
    });
    res.sort(function (a, b) { return b.score - a.score || a.song.title.localeCompare(b.song.title); });
    return res;
  }

  /* П'ять найближчих назв — підказка, коли нічого не знайдено */
  function closestTitles(songs, query, n) {
    var q = norm(query);
    return songs
      .map(function (s) { return { song: s, d: lev(norm(s.title), q) }; })
      .sort(function (a, b) { return a.d - b.d; })
      .slice(0, n || 5)
      .map(function (x) { return x.song; });
  }

  /* Пісні, найближчі до заданої */
  function similar(songs, seed, n) {
    return songs
      .filter(function (s) { return s.id !== seed.id; })
      .map(function (s) {
        var d = 0, diff = {};
        DIMS.forEach(function (k) { var x = s[k] - seed[k]; d += x * x; diff[k] = Math.abs(x); });
        var shared = s.genres.filter(function (g) { return seed.genres.indexOf(g) > -1; });
        var score = 1 - Math.sqrt(d / DIMS.length)
          + Math.min(0.28, 0.14 * shared.length)
          + (s.lang === seed.lang ? 0.06 : 0);
        return { song: s, score: score, percent: clamp(Math.round(score / 1.34 * 100), 1, 99), sharedGenres: shared, diff: diff };
      })
      .sort(function (a, b) { return b.score - a.score; })
      .slice(0, n || 8);
  }

  /*
   * Профіль смаку з відповідей тесту.
   * answers — масив вибраних варіантів; кожен варіант може мати:
   *   fx: {energy, mood, acoustic, tempo} — бажані значення ознак
   *   genres: [...] і genreWeight — вага жанрів у цьому питанні
   *   langs: [...] — бажані мови
   */
  function buildProfile(answers) {
    var sum = {}, cnt = {}, genres = {}, langs = {};
    DIMS.forEach(function (k) { sum[k] = 0; cnt[k] = 0; });
    answers.forEach(function (o) {
      if (o.fx) Object.keys(o.fx).forEach(function (k) { sum[k] += o.fx[k]; cnt[k]++; });
      if (o.genres) o.genres.forEach(function (g) { genres[g] = (genres[g] || 0) + (o.genreWeight || 0); });
      if (o.langs) o.langs.forEach(function (l) { langs[l] = true; });
    });
    var target = {};
    DIMS.forEach(function (k) { target[k] = cnt[k] ? sum[k] / cnt[k] : null; });
    return { target: target, genres: genres, langs: langs, hasLang: Object.keys(langs).length > 0 };
  }

  /* Добірка за профілем: не більше maxPerGenre пісень одного основного жанру */
  function recommend(songs, profile, n, maxPerGenre) {
    n = n || 8; maxPerGenre = maxPerGenre || 3;
    var scored = songs.map(function (s) {
      var d = 0, w = 0, diff = {};
      DIMS.forEach(function (k) {
        if (profile.target[k] === null) return;
        var x = s[k] - profile.target[k]; d += x * x; w++; diff[k] = Math.abs(x);
      });
      var base = w ? 1 - Math.sqrt(d / w) : 0.5;
      var gBonus = 0, matched = [];
      s.genres.forEach(function (g) { if (profile.genres[g]) { gBonus += 0.14 * profile.genres[g]; matched.push(g); } });
      gBonus = Math.min(gBonus, 0.28);
      var lBonus = profile.hasLang ? (profile.langs[s.lang] ? 0.12 : -0.15) : 0;
      return { song: s, score: base + gBonus + lBonus, matchedGenres: matched, diff: diff };
    });
    var pick = [], perGenre = {};
    while (pick.length < n) {
      var best = -1, bestScore = -Infinity;
      for (var i = 0; i < scored.length; i++) {
        var g = scored[i].song.genres[0], used = perGenre[g] || 0;
        if (used >= maxPerGenre) continue;
        var adj = scored[i].score - 0.06 * used;
        if (adj > bestScore) { bestScore = adj; best = i; }
      }
      if (best < 0) break;
      var r = scored.splice(best, 1)[0];
      r.percent = clamp(Math.round(r.score / 1.25 * 100), 1, 99);
      perGenre[r.song.genres[0]] = (perGenre[r.song.genres[0]] || 0) + 1;
      pick.push(r);
    }
    return pick;
  }

  /* Назва без уточнень у дужках і після дефіса: «Song (Remastered 2011)», «Song - Live» → «song» */
  function baseTitle(t) {
    return norm(String(t || '').replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '').replace(/\s+-\s+.*$/, ''));
  }

  /*
   * Вибір пісні серед результатів пошуку (tracks: [{title, artist, ...}]).
   * Повертає { pick: трек } — якщо пісня одна однозначна,
   * або { options: [треки], reason } — якщо треба спитати користувача.
   */
  function chooseCandidates(tracks, title, artist) {
    var q = baseTitle(title), a = norm(artist), seen = {}, list = [];
    (tracks || []).forEach(function (t) {
      var key = baseTitle(t.title) + '|' + norm(t.artist);
      if (!seen[key]) { seen[key] = true; list.push(t); }
    });
    if (!list.length) return { options: [], reason: 'none' };
    var titleMatch = function (t) { return baseTitle(t.title) === q; };
    if (a) {
      var byArtist = list.filter(function (t) { var n = norm(t.artist); return n.indexOf(a) > -1 || (n && a.indexOf(n) > -1); });
      if (!byArtist.length) return { options: list.slice(0, 6), reason: 'artist' };
      var exact = byArtist.filter(titleMatch);
      if (exact.length === 1) return { pick: exact[0] };
      if (byArtist.length === 1) return { pick: byArtist[0] };
      return { options: (exact.length ? exact : byArtist).slice(0, 6), reason: 'many' };
    }
    var same = list.filter(titleMatch);
    if (same.length === 1) return { pick: same[0] };
    if (same.length > 1) return { options: same.slice(0, 6), reason: 'many' };
    if (list.length === 1) return { pick: list[0] };
    return { options: list.slice(0, 6), reason: 'unclear' };
  }

  var api = { DIMS: DIMS, baseTitle: baseTitle, chooseCandidates: chooseCandidates, clamp: clamp, norm: norm, lev: lev, search: search, closestTitles: closestTitles, similar: similar, buildProfile: buildProfile, recommend: recommend };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Recommend = api;
})(this);
