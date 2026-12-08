/*
 * lib/deezer.js — пошук схожих пісень через відкритий API Deezer (без ключа).
 * Виконується на сервері (функція Vercel api/similar.js або локальний server.js),
 * бо Deezer не надсилає CORS-заголовків і браузер блокує прямі запити.
 *
 * Алгоритм:
 *   1. /search?q=…            — знаходимо пісню (перший результат)
 *   2. /artist/{id}/related   — схожі виконавці
 *   3. /artist/{id}/top       — популярні треки кожного схожого виконавця
 *   Якщо схожих виконавців немає — /artist/{id}/radio (добірка Deezer для виконавця).
 * Схожість, отже, рахується на рівні виконавців, а не окремого треку.
 */
'use strict';

const API = process.env.DEEZER_API || 'https://api.deezer.com';
const TIMEOUT_MS = 8000;

class DeezerError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

/* Один запит до Deezer з тайм-аутом і перевіркою помилок.
 * Deezer повідомляє про помилки полем "error" навіть зі статусом 200. */
async function call(fetchImpl, path) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(API + path, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new DeezerError('Deezer відповів зі статусом ' + res.status, 502);
    const json = await res.json();
    if (json && json.error) throw new DeezerError('Помилка Deezer: ' + (json.error.message || json.error.type || 'невідома'), 502);
    return json;
  } catch (e) {
    if (e instanceof DeezerError) throw e;
    if (e && e.name === 'AbortError') throw new DeezerError('Deezer не відповів вчасно', 504);
    throw new DeezerError('Не вдалося зʼєднатися з Deezer', 502);
  } finally {
    clearTimeout(timer);
  }
}

/* Залишаємо лише безпечні https-адреси Deezer (посилання й обкладинки) */
function safeUrl(u, hostPattern) {
  if (typeof u !== 'string' || !/^https:\/\//.test(u)) return null;
  try { return hostPattern.test(new URL(u).hostname) ? u : null; } catch (e) { return null; }
}
const DEEZER_HOST = /(^|\.)deezer\.com$/;
const CDN_HOST = /(^|\.)(dzcdn\.net|deezer\.com)$/;

/* Перетворює трек Deezer на компактний об'єкт для сайту */
function toTrack(t) {
  if (!t || !t.id || !t.title || !t.artist) return null;
  return {
    id: t.id,
    title: String(t.title),
    artist: String(t.artist.name || ''),
    artistId: t.artist.id,
    album: t.album ? String(t.album.title || '') : '',
    cover: t.album ? safeUrl(t.album.cover_small, CDN_HOST) : null,
    coverLarge: t.album ? safeUrl(t.album.cover_medium, CDN_HOST) : null,
    coverBig: t.album ? safeUrl(t.album.cover_big, CDN_HOST) : null,
    link: safeUrl(t.link, DEEZER_HOST)
  };
}

/*
 * Головна функція. query — назва пісні (можна з виконавцем).
 * Повертає { seed, tracks, related } або кидає DeezerError (404 — не знайдено).
 */
function checkText(v, what) {
  const t = String(v || '').trim();
  if (t.length > 100) throw new DeezerError(what + ' задовгий (більше 100 символів)', 400);
  return t;
}

/*
 * Пошук кандидатів: до 8 різних пісень за назвою і (необов'язково) виконавцем.
 * Вибір конкретної пісні робить сторінка: якщо кандидатів кілька, вона питає користувача.
 */
async function searchTracks(input, fetchImpl) {
  input = typeof input === 'object' && input ? input : { q: input };
  const q = checkText(input.q, 'Запит'), artist = checkText(input.artist, 'Виконавець');
  if (!q) throw new DeezerError('Порожній запит', 400);
  const found = await call(fetchImpl || fetch, '/search?limit=25&q=' + encodeURIComponent(artist ? q + ' ' + artist : q));
  const seen = new Set(), tracks = [];
  for (const raw of (found && found.data) || []) {
    const t = toTrack(raw);
    if (!t) continue;
    const key = t.title.toLowerCase() + '|' + t.artist.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tracks.push(t);
    if (tracks.length >= 8) break;
  }
  if (!tracks.length) throw new DeezerError('Пісню «' + q + '»' + (artist ? ' виконавця ' + artist : '') + ' не знайдено в Deezer', 404);
  return { tracks };
}

/*
 * Головна функція. input — назва пісні (рядок) або { q, artist } чи { id } (id треку Deezer,
 * коли користувач уже вибрав конкретну пісню зі списку).
 */
async function findSimilar(input, fetchImpl, opts) {
  opts = opts || {};
  const limit = opts.limit || 10;
  fetchImpl = fetchImpl || fetch;
  input = typeof input === 'object' && input ? input : { q: input };
  let seed;
  if (input.id !== undefined && input.id !== null && input.id !== '') {
    if (!/^\d{1,15}$/.test(String(input.id))) throw new DeezerError('Некоректний ідентифікатор пісні', 400);
    seed = toTrack(await call(fetchImpl, '/track/' + input.id));
    if (!seed) throw new DeezerError('Пісню не знайдено в Deezer', 404);
  } else {
    const q = checkText(input.q, 'Запит'), artist = checkText(input.artist, 'Виконавець');
    if (!q) throw new DeezerError('Порожній запит', 400);
    const found = await call(fetchImpl, '/search?limit=5&q=' + encodeURIComponent(artist ? q + ' ' + artist : q));
    seed = toTrack(found && found.data && found.data[0]);
    if (!seed) throw new DeezerError('Пісню «' + q + '» не знайдено в Deezer', 404);
  }

  const rel = await call(fetchImpl, '/artist/' + seed.artistId + '/related?limit=8');
  const artists = (rel.data || []).filter(a => a && a.id && a.id !== seed.artistId).slice(0, 8);

  let candidates = [];
  if (artists.length) {
    // Паралельно беремо по 2 популярні треки кожного схожого виконавця
    const tops = await Promise.all(artists.map(a =>
      call(fetchImpl, '/artist/' + a.id + '/top?limit=2').then(r => r.data || [], () => [])));
    // Чергуємо: спершу перший трек кожного виконавця, потім другі — щоб список був різноманітним
    for (let i = 0; i < 2; i++) tops.forEach(list => { if (list[i]) candidates.push(list[i]); });
  } else {
    const radio = await call(fetchImpl, '/artist/' + seed.artistId + '/radio?limit=25');
    candidates = radio.data || [];
  }

  const seen = new Set([seed.id]);
  const tracks = [];
  for (const raw of candidates) {
    const t = toTrack(raw);
    if (!t || seen.has(t.id) || t.artistId === seed.artistId) continue;
    seen.add(t.id);
    tracks.push(t);
    if (tracks.length >= limit) break;
  }
  if (!tracks.length) throw new DeezerError('Deezer не знайшов схожих пісень для «' + seed.title + '»', 404);

  return {
    source: 'deezer',
    basis: artists.length ? 'related' : 'radio',
    seed,
    related: artists.map(a => String(a.name || '')).filter(Boolean),
    tracks
  };
}

/*
 * Обкладинка для пісні (для карток «Добірки тижня»): один запит /search.
 * Повертає { title, artist, album, cover, link } або кидає DeezerError.
 */
async function findCover(query, fetchImpl) {
  const q = String(query || '').trim();
  if (!q) throw new DeezerError('Порожній запит', 400);
  if (q.length > 100) throw new DeezerError('Запит задовгий (більше 100 символів)', 400);
  const found = await call(fetchImpl || fetch, '/search?limit=1&q=' + encodeURIComponent(q));
  const t = toTrack(found && found.data && found.data[0]);
  const cover = t && (t.coverBig || t.coverLarge);
  if (!cover) throw new DeezerError('Обкладинку для «' + q + '» не знайдено', 404);
  return { title: t.title, artist: t.artist, album: t.album, cover, link: t.link };
}


/* ===================== Тест: добірка наживо з жанрових чартів Deezer ===================== */

/* Жанри сайту → жанри Deezer. Назви шукаємо в /genre (ідентифікатори Deezer можуть змінитися),
 * а запасні ідентифікатори використовуємо, якщо назву не знайдено. */
const GENRES = {
  pop:        { name: 'Поп',               match: /^pop$/i,                 fallback: [132] },
  rock:       { name: 'Рок',               match: /^rock$/i,                fallback: [152] },
  hiphop:     { name: 'Хіп-хоп',           match: /rap|hip.?hop/i,          fallback: [116] },
  electronic: { name: 'Електроніка',       match: /^electro|^dance$/i,      fallback: [106, 113] },
  indie:      { name: 'Інді',              match: /alternative|indie/i,     fallback: [85] },
  rnb:        { name: 'R&B і соул',        match: /r&b|soul/i,              fallback: [165] },
  jazz:       { name: 'Джаз',              match: /^jazz$/i,                fallback: [129] },
  classical:  { name: 'Класика й амбієнт', match: /classical/i,             fallback: [98] },
  folk:       { name: 'Фолк',              match: /^folk/i,                 fallback: [466] },
  metal:      { name: 'Метал',             match: /^metal$/i,               fallback: [464] }
};
const DAY = 24 * 60 * 60 * 1000;
const cache = new Map();   // простий кеш у пам'яті сервера: ключ → { value, until }

async function cached(key, ttl, load) {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await load();
  cache.set(key, { value, until: Date.now() + ttl });
  return value;
}

/* Ідентифікатори жанрів Deezer для жанру сайту */
async function genreIds(key, fetchImpl) {
  const g = GENRES[key];
  const list = await cached('genres', DAY, () => call(fetchImpl, '/genre').then(r => r.data || [])).catch(() => []);
  const ids = list.filter(x => x && x.id && g.match.test(String(x.name || ''))).map(x => x.id);
  return ids.length ? ids.slice(0, 2) : g.fallback;
}

/* Темп 0–1 з тесту → цільовий BPM (70–170) */
function targetBpm(tempo) { return Math.round(70 + tempo * 100); }

/* Наскільки BPM треку близький до цільового (0–1). Враховуємо, що BPM часто
 * визначається вдвічі більшим або меншим (подвійний / половинний темп). */
function tempoMatch(bpm, target) {
  if (!bpm || bpm <= 0) return null;
  const d = Math.min(Math.abs(bpm - target), Math.abs(bpm * 2 - target), Math.abs(bpm / 2 - target));
  return Math.max(0, 1 - d / 45);
}

/* Перевірка параметрів запиту /api/quiz */
function parseQuizParams(p) {
  const genres = String(p.genres || '').split(',').map(x => x.trim()).filter(Boolean);
  if (!genres.length) throw new DeezerError('Не вказано жодного жанру', 400);
  if (genres.length > 3) throw new DeezerError('Можна вказати не більше 3 жанрів', 400);
  const bad = genres.filter(g => !GENRES[g]);
  if (bad.length) throw new DeezerError('Невідомий жанр: ' + bad.join(', '), 400);
  let tempo = null;
  if (p.tempo !== undefined && p.tempo !== null && p.tempo !== '') {
    tempo = Number(p.tempo);
    if (!Number.isFinite(tempo) || tempo < 0 || tempo > 1) throw new DeezerError('Темп має бути числом від 0 до 1', 400);
  }
  return { genres: Array.from(new Set(genres)), tempo };
}

/*
 * Добірка для тесту.
 *   1. Для кожного жанру — /chart/{id}/tracks (до 50 популярних треків).
 *   2. Попередній відбір: чергуємо жанри, не більше 2 треків одного виконавця.
 *   3. Для ~24 кандидатів — /track/{id}, щоб дізнатися BPM (запити пачками по 8).
 *   4. Оцінка: близькість темпу (якщо BPM відомий) + позиція в чарті.
 */
async function recommendForQuiz(params, fetchImpl, opts) {
  opts = opts || {};
  fetchImpl = fetchImpl || fetch;
  const { genres, tempo } = parseQuizParams(params);
  const limit = opts.limit || 8;
  const target = tempo === null ? null : targetBpm(tempo);

  // 1. Чарти за жанрами (збій одного жанру не ламає решту)
  const lists = await Promise.all(genres.map(async key => {
    const ids = await genreIds(key, fetchImpl);
    const charts = await Promise.all(ids.map(id =>
      cached('chart:' + id, DAY / 4, () => call(fetchImpl, '/chart/' + id + '/tracks?limit=50').then(r => r.data || []))
        .catch(() => [])));
    // кілька жанрів Deezer одного жанру сайту зливаємо почергово
    const merged = [];
    for (let i = 0; i < 50; i++) charts.forEach(c => { if (c[i]) merged.push(c[i]); });
    return merged.map((raw, pos) => ({ raw, key, pos }));
  }));
  if (lists.every(l => !l.length)) throw new DeezerError('Deezer не повернув чартів для вибраних жанрів', 502);

  // 2. Попередній відбір кандидатів
  const seen = new Set(), perArtist = {}, pool = [];
  const maxLen = Math.max.apply(null, lists.map(l => l.length));
  for (let i = 0; i < maxLen && pool.length < 24; i++) {
    for (const list of lists) {
      const c = list[i];
      if (!c) continue;
      const t = toTrack(c.raw);
      if (!t || seen.has(t.id) || (perArtist[t.artistId] || 0) >= 2) continue;
      seen.add(t.id);
      perArtist[t.artistId] = (perArtist[t.artistId] || 0) + 1;
      pool.push({ track: t, key: c.key, pos: c.pos });
      if (pool.length >= 24) break;
    }
  }

  // 3. BPM для кандидатів (лише якщо користувач вказав темп)
  if (target !== null) {
    for (let i = 0; i < pool.length; i += 8) {
      await Promise.all(pool.slice(i, i + 8).map(async c => {
        const info = await cached('track:' + c.track.id, DAY * 7, () => call(fetchImpl, '/track/' + c.track.id)).catch(() => null);
        c.track.bpm = info && Number(info.bpm) > 0 ? Math.round(Number(info.bpm)) : null;
      }));
    }
  }

  // 4. Оцінка і фінальний відбір
  pool.forEach(c => {
    const popularity = 1 - Math.min(c.pos, 50) / 50;           // 1 — перше місце в чарті
    const tm = target === null ? null : tempoMatch(c.track.bpm, target);
    c.tempoMatch = tm;
    c.score = (tm === null ? 0.45 : tm) * 0.65 + popularity * 0.35;
  });
  pool.sort((a, b) => b.score - a.score);
  const result = [], perGenre = {};
  const cap = Math.max(2, Math.ceil(limit / genres.length) + 1);
  for (const c of pool) {
    if ((perGenre[c.key] || 0) >= cap) continue;
    perGenre[c.key] = (perGenre[c.key] || 0) + 1;
    result.push(c);
    if (result.length >= limit) break;
  }

  return {
    source: 'deezer',
    genres: genres.map(k => ({ key: k, name: GENRES[k].name })),
    targetBpm: target,
    tracks: result.map(c => Object.assign({}, c.track, {
      genre: c.key,
      genreName: GENRES[c.key].name,
      chartPosition: c.pos + 1,
      tempoMatch: c.tempoMatch === null || c.tempoMatch === undefined ? null : Math.round(c.tempoMatch * 100) / 100,
      percent: Math.max(1, Math.min(99, Math.round(c.score * 100)))
    }))
  };
}

/* Обробник HTTP-запиту, спільний для Vercel і локального сервера */
async function handle(input, fetchImpl, fn) {
  try {
    const data = await (fn || findSimilar)(input, fetchImpl);
    return { status: 200, body: data };
  } catch (e) {
    const status = e instanceof DeezerError ? e.status : 500;
    return { status, body: { error: e instanceof DeezerError ? e.message : 'Внутрішня помилка сервера' } };
  }
}

const handleCover = (query, fetchImpl) => handle(query, fetchImpl, findCover);
const handleSearch = (params, fetchImpl) => handle(params, fetchImpl, searchTracks);
const handleQuiz = (params, fetchImpl) => handle(params, fetchImpl, recommendForQuiz);
const clearCache = () => cache.clear();

module.exports = { findSimilar, searchTracks, handleSearch, findCover, recommendForQuiz, handle, handleCover, handleQuiz, toTrack, tempoMatch, targetBpm, parseQuizParams, clearCache, GENRES, DeezerError };
