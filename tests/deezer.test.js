// Автотести серверної логіки пошуку через Deezer. Мережа не використовується:
// замість fetch передається підставна функція з заготовленими відповідями.
const test = require('node:test');
const assert = require('node:assert/strict');
const { findSimilar, handle, toTrack } = require('../lib/deezer.js');

const track = (id, title, artistId, artist) => ({
  id, title, link: 'https://www.deezer.com/track/' + id,
  artist: { id: artistId, name: artist },
  album: { title: 'Album ' + id, cover_small: 'https://e-cdns-images.dzcdn.net/images/cover/' + id + '/56x56.jpg', cover_medium: 'https://e-cdns-images.dzcdn.net/images/cover/' + id + '/250x250.jpg' }
});

// Підставний Deezer: шлях → відповідь
function fakeFetch(routes, calls) {
  return async (url) => {
    const path = url.replace(/^https:\/\/api\.deezer\.com/, '');
    if (calls) calls.push(path);
    const key = Object.keys(routes).find(k => path.startsWith(k));
    if (!key) return { ok: true, json: async () => ({ error: { type: 'DataException', message: 'no data' } }) };
    const v = routes[key];
    if (v instanceof Error) throw v;
    return { ok: true, json: async () => v };
  };
}

const routes = {
  '/search': { data: [track(1, 'Shum', 10, 'Go_A')] },
  '/artist/10/related': { data: [{ id: 20, name: 'ONUKA' }, { id: 30, name: 'DakhaBrakha' }, { id: 10, name: 'Go_A' }] },
  '/artist/20/top': { data: [track(21, 'Vidlik', 20, 'ONUKA'), track(22, 'Time', 20, 'ONUKA')] },
  '/artist/30/top': { data: [track(31, 'Baby', 30, 'DakhaBrakha'), track(1, 'Shum', 10, 'Go_A')] }
};

test('знаходить пісню й повертає треки схожих виконавців, чергуючи їх', async () => {
  const calls = [];
  const r = await findSimilar('Shum Go_A', fakeFetch(routes, calls));
  assert.equal(r.seed.title, 'Shum');
  assert.equal(r.basis, 'related');
  assert.deepEqual(r.related, ['ONUKA', 'DakhaBrakha']);              // сам виконавець відкинутий
  assert.deepEqual(r.tracks.map(t => t.id), [21, 31, 22]);             // спершу перші треки кожного, вихідна пісня відкинута
  assert.ok(calls[0].includes('q=Shum%20Go_A'), 'запит закодовано');
});

test('якщо схожих виконавців немає — бере радіо виконавця без його власних треків', async () => {
  const r = await findSimilar('Shum', fakeFetch({
    '/search': routes['/search'],
    '/artist/10/related': { data: [] },
    '/artist/10/radio': { data: [track(1, 'Shum', 10, 'Go_A'), track(2, 'Solovey', 10, 'Go_A'), track(41, 'Plakala', 40, 'KAZKA')] }
  }));
  assert.equal(r.basis, 'radio');
  assert.deepEqual(r.tracks.map(t => t.title), ['Plakala']);
});

test('не знайдено → 404, порожній і задовгий запит → 400', async () => {
  assert.equal((await handle('zzz', fakeFetch({ '/search': { data: [] } }))).status, 404);
  assert.equal((await handle('   ', fakeFetch(routes))).status, 400);
  assert.equal((await handle('x'.repeat(101), fakeFetch(routes))).status, 400);
});

test('помилка Deezer або мережі → 502 з поясненням', async () => {
  const r1 = await handle('Shum', fakeFetch({ '/search': { error: { type: 'Exception', message: 'Quota limit exceeded' } } }));
  assert.equal(r1.status, 502);
  assert.match(r1.body.error, /Quota/);
  const r2 = await handle('Shum', fakeFetch({ '/search': new TypeError('fetch failed') }));
  assert.equal(r2.status, 502);
  const r3 = await handle('Shum', async () => ({ ok: false, status: 503, json: async () => ({}) }));
  assert.equal(r3.status, 502);
});

test('збій одного схожого виконавця не ламає всю відповідь', async () => {
  const r = await findSimilar('Shum', fakeFetch({ ...routes, '/artist/20/top': new TypeError('fetch failed') }));
  assert.deepEqual(r.tracks.map(t => t.id), [31]);
});

test('toTrack відкидає неповні записи та чужі адреси', () => {
  assert.equal(toTrack({ id: 1 }), null);
  const t = toTrack({ ...track(5, 'X', 1, 'Y'), link: 'javascript:alert(1)', album: { title: 'A', cover_small: 'https://evil.example/x.jpg' } });
  assert.equal(t.link, null);
  assert.equal(t.cover, null);
});

test('findCover повертає велику обкладинку, а якщо її немає — середню', async () => {
  const { findCover, handleCover } = require('../lib/deezer.js');
  const big = track(7, 'Levitating', 70, 'Dua Lipa');
  big.album.cover_big = 'https://e-cdns-images.dzcdn.net/images/cover/7/500x500.jpg';
  const r = await findCover('Levitating Dua Lipa', fakeFetch({ '/search': { data: [big] } }));
  assert.equal(r.cover, big.album.cover_big);
  assert.equal(r.artist, 'Dua Lipa');
  const r2 = await findCover('Shum', fakeFetch({ '/search': { data: [track(1, 'Shum', 10, 'Go_A')] } }));
  assert.match(r2.cover, /250x250/);
  assert.equal((await handleCover('nothing', fakeFetch({ '/search': { data: [] } }))).status, 404);
  assert.equal((await handleCover('', fakeFetch({}))).status, 400);
});

/* ---------- Тест: добірка з жанрових чартів ---------- */
const D = require('../lib/deezer.js');

function chartFetch(opts) {
  opts = opts || {};
  const calls = [];
  const fn = async (url) => {
    const path = url.replace(/^https:\/\/api\.deezer\.com/, '');
    calls.push(path);
    let body;
    if (path === '/genre') body = opts.noGenreList ? { error: { message: 'x' } } : { data: [{ id: 132, name: 'Pop' }, { id: 152, name: 'Rock' }, { id: 106, name: 'Electro' }] };
    else if (/^\/chart\/(\d+)\/tracks/.test(path)) {
      const gid = Number(path.match(/^\/chart\/(\d+)/)[1]);
      if (opts.failGenre === gid) return { ok: false, status: 500, json: async () => ({}) };
      // 10 треків, по 3 на виконавця, щоб перевірити обмеження «≤2 на виконавця»
      body = { data: Array.from({ length: 10 }, (_, i) => track(gid * 100 + i, 'T' + gid + '-' + i, gid * 10 + Math.floor(i / 3), 'A' + gid + '-' + Math.floor(i / 3))) };
    } else if (/^\/track\/(\d+)/.test(path)) {
      const id = Number(path.match(/^\/track\/(\d+)/)[1]);
      body = { id, bpm: opts.bpm ? opts.bpm(id) : 0 };
    } else body = { error: { message: 'no route' } };
    return { ok: true, json: async () => body };
  };
  fn.calls = calls;
  return fn;
}

test('parseQuizParams перевіряє жанри й темп', () => {
  assert.deepEqual(D.parseQuizParams({ genres: 'pop, rock', tempo: '0.5' }), { genres: ['pop', 'rock'], tempo: 0.5 });
  assert.throws(() => D.parseQuizParams({ genres: '' }), /жодного/);
  assert.throws(() => D.parseQuizParams({ genres: 'pop,rock,jazz,folk' }), /не більше 3/);
  assert.throws(() => D.parseQuizParams({ genres: 'polka' }), /Невідомий/);
  assert.throws(() => D.parseQuizParams({ genres: 'pop', tempo: '2' }), /від 0 до 1/);
  assert.equal(D.parseQuizParams({ genres: 'pop' }).tempo, null);
});

test('tempoMatch враховує подвійний і половинний темп, невідомий BPM → null', () => {
  assert.equal(D.targetBpm(0.5), 120);
  assert.equal(D.tempoMatch(120, 120), 1);
  assert.equal(D.tempoMatch(60, 120), 1);       // половинний темп
  assert.equal(D.tempoMatch(0, 120), null);
  assert.ok(D.tempoMatch(100, 120) > D.tempoMatch(150, 120));
});

test('добірка: жанри з /genre, ≤2 треки виконавця, вища оцінка за близький темп', async () => {
  D.clearCache();
  // треки з id, що закінчуються на 1, мають «ідеальний» BPM 160, решта — 90
  const f = chartFetch({ bpm: id => (id % 10 === 1 ? 160 : 90) });
  const r = await D.recommendForQuiz({ genres: 'pop,rock', tempo: '0.9' }, f);
  assert.equal(r.targetBpm, 160);
  assert.equal(r.tracks.length, 8);
  const perArtist = {};
  r.tracks.forEach(t => { perArtist[t.artistId] = (perArtist[t.artistId] || 0) + 1; });
  assert.ok(Object.values(perArtist).every(n => n <= 2));
  assert.equal(r.tracks[0].bpm, 160, 'першим іде трек із потрібним темпом');
  assert.ok(r.tracks.some(t => t.genre === 'pop') && r.tracks.some(t => t.genre === 'rock'));
  assert.ok(f.calls.includes('/chart/132/tracks?limit=50'));
});

test('без темпу BPM не запитується; збій одного жанру не ламає добірку', async () => {
  D.clearCache();
  const f = chartFetch({ failGenre: 152 });
  const r = await D.recommendForQuiz({ genres: 'pop,rock' }, f);
  assert.ok(r.tracks.length > 0);
  assert.ok(r.tracks.every(t => t.genre === 'pop'));
  assert.ok(!f.calls.some(c => c.startsWith('/track/')));
});

test('якщо /genre недоступний — запасні ідентифікатори; якщо всі чарти порожні — 502', async () => {
  D.clearCache();
  const f = chartFetch({ noGenreList: true });
  await D.recommendForQuiz({ genres: 'jazz' }, f);
  assert.ok(f.calls.includes('/chart/129/tracks?limit=50'));
  D.clearCache();
  const r = await D.handleQuiz({ genres: 'pop' }, async () => ({ ok: true, json: async () => ({ data: [] }) }));
  assert.equal(r.status, 502);
});

test('searchTracks: різні пісні без дублів, виконавець додається до запиту; findSimilar за id', async () => {
  const calls = [];
  const data = [track(1, 'Hurt', 5, 'Johnny Cash'), track(2, 'Hurt', 5, 'Johnny Cash'), track(3, 'Hurt', 6, 'Nine Inch Nails')];
  const r = await D.searchTracks({ q: 'Hurt', artist: 'Cash' }, fakeFetch({ '/search': { data } }, calls));
  assert.deepEqual(r.tracks.map(t => t.id), [1, 3]);
  assert.ok(calls[0].includes('q=Hurt%20Cash'));
  assert.equal((await D.handleSearch({ q: '' }, fakeFetch({}))).status, 400);
  assert.equal((await D.handleSearch({ q: 'x' }, fakeFetch({ '/search': { data: [] } }))).status, 404);

  const byId = await D.findSimilar({ id: '1' }, fakeFetch({ ...routes, '/track/1': track(1, 'Shum', 10, 'Go_A') }));
  assert.equal(byId.seed.title, 'Shum');
  assert.ok(byId.tracks.length > 0);
  assert.equal((await D.handle({ id: '1; drop' }, fakeFetch(routes))).status, 400);
});
