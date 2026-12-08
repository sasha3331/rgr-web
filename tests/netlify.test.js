// Автотести функцій Netlify: правильні адреси, формат відповіді, перевірка параметрів.
// Мережа не використовується: глобальний fetch підмінено підставними відповідями.
const test = require('node:test');
const assert = require('node:assert/strict');

const track = (id, title, aid, artist) => ({ id, title, link: 'https://www.deezer.com/track/' + id, artist: { id: aid, name: artist },
  album: { title: 'A', cover_small: 'https://e-cdns-images.dzcdn.net/images/cover/x/56x56.jpg', cover_medium: 'https://e-cdns-images.dzcdn.net/images/cover/x/250x250.jpg' } });

test('функції Netlify: адреси /api/*, відповіді JSON, помилки параметрів', async (t) => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const path = String(url).replace(/^https:\/\/api\.deezer\.com/, '');
    let body = { error: { message: 'no route' } };
    if (path.startsWith('/search')) body = { data: [track(1, 'Hurt', 5, 'Johnny Cash'), track(2, 'Hurt', 6, 'Nine Inch Nails')] };
    return { ok: true, json: async () => body };
  };
  t.after(() => { globalThis.fetch = realFetch; });

  const paths = {};
  for (const name of ['similar', 'search', 'cover', 'quiz']) {
    const mod = await import('../netlify/functions/' + name + '.mjs');
    assert.equal(typeof mod.default, 'function', name);
    paths[name] = mod.config.path;
  }
  assert.deepEqual(paths, { similar: '/api/similar', search: '/api/search', cover: '/api/cover', quiz: '/api/quiz' });

  const search = (await import('../netlify/functions/search.mjs')).default;
  const ok = await search(new Request('https://site.netlify.app/api/search?q=Hurt'));
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-type'), /application\/json/);
  assert.equal((await ok.json()).tracks.length, 2);

  const quiz = (await import('../netlify/functions/quiz.mjs')).default;
  const bad = await quiz(new Request('https://site.netlify.app/api/quiz?genres=polka'));
  assert.equal(bad.status, 400);
  assert.equal(bad.headers.get('cache-control'), 'no-store');

  const cover = (await import('../netlify/functions/cover.mjs')).default;
  assert.equal((await cover(new Request('https://site.netlify.app/api/cover?q=x', { method: 'POST' }))).status, 405);
});
