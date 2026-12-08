// Автотести логіки підбору (запуск: npm test). Використовують вбудований у Node.js модуль node:test.
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js/recommend.js');
const data = require('../data/songs.json');

test('каталог: у кожної пісні є всі поля, ознаки в межах 0–1, жанри й мови відомі', () => {
  const ids = new Set();
  for (const s of data.songs) {
    assert.ok(s.title && s.artist, `порожня назва або виконавець: ${JSON.stringify(s)}`);
    assert.ok(!ids.has(s.id), `повторний id ${s.id}`); ids.add(s.id);
    for (const k of R.DIMS) assert.ok(s[k] >= 0 && s[k] <= 1, `${s.title}: ${k}=${s[k]}`);
    for (const g of s.genres) assert.ok(data.genres[g], `${s.title}: невідомий жанр ${g}`);
    assert.ok(data.langs[s.lang], `${s.title}: невідома мова ${s.lang}`);
  }
  for (const p of data.playlists) for (const id of p.songs) assert.ok(ids.has(id), `добірка ${p.title}: немає пісні ${id}`);
});

test('norm прибирає регістр, діакритику й розділові знаки', () => {
  assert.equal(R.norm('  Zitti E BUONI! '), 'zitti e buoni');
  assert.equal(R.norm('Sodade'), R.norm('Sódade'));
  assert.equal(R.norm(null), '');
});

test('lev рахує відстань редагування', () => {
  assert.equal(R.lev('kitten', 'sitting'), 3);
  assert.equal(R.lev('', 'abc'), 3);
  assert.equal(R.lev('same', 'same'), 0);
});

test('search: точний збіг, частина назви, опечатка, порожній запит', () => {
  assert.equal(R.search(data.songs, 'Blinding Lights')[0].song.artist, 'The Weeknd');
  assert.equal(R.search(data.songs, 'blinding')[0].song.title, 'Blinding Lights');
  assert.equal(R.search(data.songs, 'Blindng Lights')[0].song.title, 'Blinding Lights');
  assert.equal(R.search(data.songs, 'плакала')[0].song.artist, 'KAZKA');
  assert.deepEqual(R.search(data.songs, '   '), []);
  assert.deepEqual(R.search(data.songs, 'qqqqqqqqqqqq'), []);
});

test('similar: не повертає саму пісню, відсортовано за спаданням, відсотки 1–99', () => {
  const seed = data.songs.find(s => s.title === 'Nuvole Bianche');
  const list = R.similar(data.songs, seed, 8);
  assert.equal(list.length, 8);
  assert.ok(list.every(r => r.song.id !== seed.id));
  for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].score >= list[i].score);
  assert.ok(list.every(r => r.percent >= 1 && r.percent <= 99));
  assert.ok(list[0].song.genres.includes('classical'), 'для класики першою має йти класика');
});

test('recommend: 8 пісень, не більше 3 одного жанру, мова враховується', () => {
  const profile = R.buildProfile([
    { fx: { energy: .9, mood: .8, acoustic: .1, tempo: .9 }, genres: ['pop', 'electronic'], genreWeight: .5 },
    { langs: ['en'] }
  ]);
  const list = R.recommend(data.songs, profile, 8, 3);
  assert.equal(list.length, 8);
  const per = {};
  for (const r of list) per[r.song.genres[0]] = (per[r.song.genres[0]] || 0) + 1;
  assert.ok(Object.values(per).every(n => n <= 3), JSON.stringify(per));
  assert.ok(list.filter(r => r.song.lang === 'en').length >= 6);
});

test('buildProfile без відповідей не ламається', () => {
  const p = R.buildProfile([]);
  assert.equal(p.target.energy, null);
  assert.equal(R.recommend(data.songs, p).length, 8);
});

test('baseTitle прибирає уточнення в дужках і після дефіса', () => {
  assert.equal(R.baseTitle('Hurt (Remastered 2011)'), 'hurt');
  assert.equal(R.baseTitle('Creep - Live at Glastonbury'), 'creep');
  assert.equal(R.baseTitle('Do I Wanna Know?'), 'do i wanna know');
});

test('chooseCandidates: одна пісня — без питання, кілька однакових назв — питаємо', () => {
  const T = (title, artist) => ({ title, artist });
  const hurt = [T('Hurt', 'Johnny Cash'), T('Hurt', 'Nine Inch Nails'), T('Hurt (Live)', 'Johnny Cash'), T('Hurts So Good', 'Astrid S')];
  const r1 = R.chooseCandidates(hurt, 'Hurt', '');
  assert.deepEqual(r1.options.map(t => t.artist), ['Johnny Cash', 'Nine Inch Nails']);   // дубль «(Live)» прибрано
  assert.equal(R.chooseCandidates(hurt, 'Hurt', 'nine inch').pick.artist, 'Nine Inch Nails');
  assert.equal(R.chooseCandidates([T('Shum', 'Go_A'), T('Shum (Remix)', 'Go_A')], 'Shum', '').pick.artist, 'Go_A');
  assert.equal(R.chooseCandidates(hurt, 'Hurt', 'Adele').reason, 'artist');            // виконавця не знайдено
  assert.equal(R.chooseCandidates([T('Blinding Lights', 'The Weeknd'), T('Lights', 'Ellie Goulding')], 'light', '').reason, 'unclear');
  assert.equal(R.chooseCandidates([], 'x', '').reason, 'none');
});
