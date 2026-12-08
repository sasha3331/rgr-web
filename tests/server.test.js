// Автотести локального сервера: статичні файли, закриті файли, перевірка параметрів API.
// Запити до Deezer тут не виконуються (некоректні параметри відхиляються раніше).
const test = require('node:test');
const assert = require('node:assert/strict');
const server = require('../server.js');

test('сервер віддає сторінки й ховає службові файли', async (t) => {
  await new Promise(r => server.listen(0, r));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = (p) => fetch(base + p);

  const home = await get('/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /text\/html/);
  assert.equal((await get('/data/songs.json')).status, 200);
  for (const p of ['/server.js', '/package.json', '/lib/deezer.js', '/tests/server.test.js', '/../package.json'])
    assert.equal((await get(p)).status, 404, p);

  const bad = await get('/api/quiz?genres=polka');
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /Невідомий жанр/);
  assert.equal((await get('/api/similar?q=')).status, 400);
  assert.equal((await get('/api/cover?q=')).status, 400);
});
