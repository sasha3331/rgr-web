/*
 * server.js — локальний сервер для розробки (npm start → http://localhost:3000).
 * Віддає статичні файли сайту і ті самі функції /api/similar, /api/search, /api/cover і /api/quiz, що й Vercel.
 * Залежностей не потребує, лише Node.js 18+ (вбудований fetch).
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { handle, handleCover, handleQuiz, handleSearch } = require('./lib/deezer.js');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon'
};
// Файли, які не віддаємо назовні
const PRIVATE = /^\/(node_modules|tests|lib|api|src|\.git|\.github|server\.js|package(-lock)?\.json)(\/|$)/;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  const qs = url.searchParams;
  const API = {
    '/api/similar': () => handle({ q: qs.get('q') || '', artist: qs.get('artist') || '', id: qs.get('id') || '' }),
    '/api/search': () => handleSearch({ q: qs.get('q') || '', artist: qs.get('artist') || '' }),
    '/api/cover': () => handleCover(qs.get('q') || ''),
    '/api/quiz': () => handleQuiz({ genres: qs.get('genres'), tempo: qs.get('tempo'), exclude: qs.get('exclude'), seed: qs.get('seed'), langs: qs.get('langs') })
  };
  if (API[url.pathname]) {
    if (req.method !== 'GET') { res.writeHead(405, { Allow: 'GET' }); return res.end(); }
    const r = await API[url.pathname]();
    res.writeHead(r.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(r.body));
  }

  let p = decodeURIComponent(url.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT + path.sep) || PRIVATE.test(p)) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Сторінку не знайдено'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

// Запускаємо сервер лише при `node server.js`; у тестах модуль лише імпортується
if (require.main === module) {
  server.listen(PORT, () => console.log('Сайт працює: http://localhost:' + PORT));
}
module.exports = server;
