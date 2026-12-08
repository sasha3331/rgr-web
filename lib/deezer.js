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
  // exclude — id треків, уже показаних цій людині в попередніх проходженнях (до 60)
  const exclude = String(p.exclude || '').split(',').map(x => x.trim()).filter(Boolean);
  if (exclude.length > 60 || exclude.some(x => !/^\d{1,15}$/.test(x))) throw new DeezerError('Некоректний список exclude', 400);
  // seed — число для випадкового вибору (однаковий seed дає однаковий результат; зручно для тестів)
  let seed = null;
  if (p.seed !== undefined && p.seed !== null && p.seed !== '') {
    if (!/^\d{1,10}$/.test(String(p.seed))) throw new DeezerError('Некоректний seed', 400);
    seed = Number(p.seed);
  }
  // langs — бажані мови пісень з тесту: ua, en, other, inst (необов'язково)
  const langs = String(p.langs || '').split(',').map(x => x.trim()).filter(Boolean);
  if (langs.some(l => !['ua', 'en', 'other', 'inst'].includes(l))) throw new DeezerError('Некоректний список мов', 400);
  return { genres: Array.from(new Set(genres)), tempo, exclude: exclude.map(Number), seed, langs: Array.from(new Set(langs)) };
}

/* Простий генератор псевдовипадкових чисел (mulberry32): однаковий seed — однакова послідовність */
function makeRng(seed) {
  if (seed === null || seed === undefined) return Math.random;
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Зважене перемішування: популярніші треки частіше опиняються попереду, але не завжди */
function weightedShuffle(items, weight, rng) {
  return items
    .map(it => ({ it, key: Math.pow(rng(), 1 / Math.max(weight(it), 0.05)) }))
    .sort((a, b) => b.key - a.key)
    .map(x => x.it);
}

/*
 * Добірка з чартів жанрів.
 *   1. Для кожного жанру — /chart/{id}/tracks (до 50 популярних треків).
 *   2. Попередній відбір: чергуємо жанри, не більше 2 треків одного виконавця.
 *   3. Для ~24 кандидатів — /track/{id}, щоб дізнатися BPM (запити пачками по 8).
 *   4. Оцінка: близькість темпу (якщо BPM відомий) + позиція в чарті.
 */
async function chartPicks(q, fetchImpl, limit) {
  const { genres, target, excluded, rng } = q;

  // 1. Чарти за жанрами (збій одного жанру не ламає решту)
  let lists = await Promise.all(genres.map(async key => {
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

  // 2. Попередній відбір кандидатів. Щоб повторні проходження давали інші пісні:
  //    - треки, які людина вже бачила (exclude), відкидаємо;
  //    - чарт кожного жанру зважено перемішуємо (популярніші частіше, але не завжди першими).
  const shuffled = lists.map(l => weightedShuffle(l.filter(c => c.raw && !excluded.has(c.raw.id)), c => 1 - Math.min(c.pos, 50) / 60, rng));
  if (shuffled.every(l => !l.length)) shuffled.splice(0, shuffled.length, ...lists);   // усе вже бачено — починаємо спочатку
  lists = shuffled;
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
  if (target !== null) await fillBpm(pool, fetchImpl);

  // 4. Оцінка і фінальний відбір
  pool.forEach(c => {
    const popularity = 1 - Math.min(c.pos, 50) / 50;           // 1 — перше місце в чарті
    const tm = target === null ? null : tempoMatch(c.track.bpm, target);
    c.tempoMatch = tm;
    c.score = (tm === null ? 0.45 : tm) * 0.65 + popularity * 0.35;
    c.rank = c.score + (rng() - 0.5) * 0.12;                   // трохи випадковості в порядку
  });
  pool.sort((a, b) => b.rank - a.rank);
  const result = [], perGenre = {};
  const cap = Math.max(2, Math.ceil(limit / genres.length) + 1);
  for (const c of pool) {
    if ((perGenre[c.key] || 0) >= cap) continue;
    perGenre[c.key] = (perGenre[c.key] || 0) + 1;
    result.push(c);
    if (result.length >= limit) break;
  }

  return result.map(c => Object.assign({}, c.track, {
    genre: c.key,
    genreName: GENRES[c.key].name,
    chartPosition: c.pos + 1,
    tempoMatch: c.tempoMatch === null || c.tempoMatch === undefined ? null : Math.round(c.tempoMatch * 100) / 100,
    percent: Math.max(1, Math.min(99, Math.round(c.score * 100)))
  }));
}

/* BPM для кандидатів пачками по 8 (щоб не перевищити ліміт запитів Deezer) */
async function fillBpm(pool, fetchImpl) {
  for (let i = 0; i < pool.length; i += 8) {
    await Promise.all(pool.slice(i, i + 8).map(async c => {
      const info = await cached('track:' + c.track.id, DAY * 7, () => call(fetchImpl, '/track/' + c.track.id)).catch(() => null);
      c.track.bpm = info && Number(info.bpm) > 0 ? Math.round(Number(info.bpm)) : null;
    }));
  }
}

/* ---------- Українські пісні ----------
 * Deezer не повідомляє мову пісні, а чарти жанрів переважно англомовні. Тому для української
 * беремо популярні треки українських виконавців (список нижче, з орієнтовними жанрами)
 * і схожих на них виконавців із Deezer. Виконавців, що відповідають жанрам із тесту, беремо першими. */
const UA_ARTISTS = [
  ['Океан Ельзи', ['rock']], ['Скрябін', ['rock', 'electronic']], ['Антитіла', ['rock', 'pop']], ['The Hardkiss', ['rock', 'indie']],
  ['Бумбокс', ['rock', 'hiphop']], ['KAZKA', ['pop', 'electronic']], ['Go_A', ['electronic', 'folk']], ['ONUKA', ['electronic', 'indie']],
  ['TVORCHI', ['electronic', 'pop']], ['Jerry Heil', ['pop']], ['Тіна Кароль', ['pop']], ['MONATIK', ['pop', 'rnb']],
  ['Христина Соловій', ['pop', 'folk']], ['Jamala', ['pop', 'jazz', 'rnb']], ['YAKTAK', ['pop', 'indie']], ['Wellboy', ['pop']],
  ['Артем Пивоваров', ['pop', 'electronic']], ['alyona alyona', ['hiphop']], ['Kalush Orchestra', ['hiphop', 'folk']],
  ['Klavdia Petrivna', ['pop', 'hiphop']], ['DakhaBrakha', ['folk']], ['Один в каное', ['indie', 'folk']]
];

/* id виконавця Deezer за назвою (кешується на тиждень); null — якщо не знайдено */
async function artistId(name, fetchImpl) {
  return cached('artist:' + name, DAY * 7, async () => {
    const r = await call(fetchImpl, '/search/artist?limit=3&q=' + encodeURIComponent(name));
    const want = name.toLowerCase().replace(/[^a-zа-яіїєґ0-9]/g, '');
    const hit = (r.data || []).find(a => String(a.name || '').toLowerCase().replace(/[^a-zа-яіїєґ0-9]/g, '') === want) || (r.data || [])[0];
    return hit ? hit.id : null;
  }).catch(() => null);
}

async function ukrainianPicks(q, fetchImpl, limit) {
  const { genres, target, excluded, rng } = q;
  // виконавці з потрібними жанрами — першими, решта — після них; усередині груп — випадково
  const match = UA_ARTISTS.filter(a => a[1].some(g => genres.includes(g)));
  const rest = UA_ARTISTS.filter(a => !match.includes(a));
  const order = weightedShuffle(match, () => 1, rng).concat(weightedShuffle(rest, () => 1, rng));
  const seeds = order.slice(0, Math.max(5, Math.min(7, match.length + 2)));
  const ids = (await Promise.all(seeds.map(a => artistId(a[0], fetchImpl)))).filter(Boolean);
  if (!ids.length) return [];
  // схожі виконавці для першого з вибраних — додають різноманіття (Deezer зазвичай повертає інших українських)
  const rel = await cached('related:' + ids[0], DAY, () => call(fetchImpl, '/artist/' + ids[0] + '/related?limit=6').then(r => r.data || [])).catch(() => []);
  const artistIds = Array.from(new Set(ids.concat(weightedShuffle(rel.map(a => a.id).filter(Boolean), () => 1, rng).slice(0, 3))));
  const tops = await Promise.all(artistIds.map(id =>
    cached('top:' + id, DAY, () => call(fetchImpl, '/artist/' + id + '/top?limit=6').then(r => r.data || [])).catch(() => [])));
  const pool = [], seen = new Set();
  tops.forEach(list => {
    weightedShuffle(list.map((raw, pos) => ({ raw, pos })), c => 1 - c.pos / 8, rng).slice(0, 2).forEach(c => {
      const t = toTrack(c.raw);
      if (!t || seen.has(t.id) || excluded.has(t.id)) return;
      seen.add(t.id);
      pool.push({ track: t, pos: c.pos });
    });
  });
  if (target !== null) await fillBpm(pool, fetchImpl);
  pool.forEach(c => {
    const tm = target === null ? null : tempoMatch(c.track.bpm, target);
    c.tempoMatch = tm;
    c.score = (tm === null ? 0.45 : tm) * 0.65 + (1 - c.pos / 6) * 0.35;
    c.rank = c.score + (rng() - 0.5) * 0.12;
  });
  pool.sort((a, b) => b.rank - a.rank);
  return pool.slice(0, limit).map(c => Object.assign({}, c.track, {
    genre: 'ua', genreName: 'Українська', chartPosition: null,
    tempoMatch: c.tempoMatch === null || c.tempoMatch === undefined ? null : Math.round(c.tempoMatch * 100) / 100,
    percent: Math.max(1, Math.min(99, Math.round(c.score * 100)))
  }));
}

/*
 * Добірка для тесту: чарти жанрів (chartPicks) і, якщо вибрано українську мову, українські виконавці
 * (ukrainianPicks). Лише українська — уся добірка українська; українська разом з іншими — навпіл.
 */
async function recommendForQuiz(params, fetchImpl, opts) {
  opts = opts || {};
  fetchImpl = fetchImpl || fetch;
  const p = parseQuizParams(params);
  const limit = opts.limit || 8;
  const q = { genres: p.genres, target: p.tempo === null ? null : targetBpm(p.tempo), excluded: new Set(p.exclude), rng: makeRng(p.seed) };
  const wantUa = p.langs.includes('ua');
  const nUa = !wantUa ? 0 : (p.langs.length === 1 ? limit : Math.ceil(limit / 2));

  let ua = nUa ? await ukrainianPicks(q, fetchImpl, nUa) : [];
  let chart = [];
  if (ua.length < limit) {
    try { chart = await chartPicks(q, fetchImpl, limit); }
    catch (e) { if (!ua.length) throw e; }          // без чартів, але з українськими — віддаємо що є
  }
  // Чергуємо: українська, чарт, українська… — без повторів
  const tracks = [], used = new Set();
  const add = t => { if (t && !used.has(t.id) && tracks.length < limit) { used.add(t.id); tracks.push(t); } };
  const max = Math.max(ua.length, chart.length);
  for (let i = 0; i < max; i++) { add(ua[i]); if (ua.length < nUa || nUa < limit) add(chart[i]); }
  chart.forEach(add);
  if (!tracks.length) throw new DeezerError('Deezer не повернув пісень для вибраних жанрів', 502);

  return {
    source: 'deezer',
    genres: p.genres.map(k => ({ key: k, name: GENRES[k].name })),
    langs: p.langs,
    targetBpm: q.target,
    tracks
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
