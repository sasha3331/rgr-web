/*
 * api/similar.js — серверна функція Vercel: GET /api/similar?q=Назва&artist=Виконавець або ?id=123
 * Пересилає запит до Deezer (див. lib/deezer.js) і повертає схожі пісні в JSON.
 * Ключів і секретів немає: функція потрібна лише тому, що Deezer блокує
 * прямі запити з браузера (немає CORS-заголовків).
 */
'use strict';
const { handle } = require('../lib/deezer.js');

module.exports = async function (req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Дозволено лише GET' });
  }
  const p = req.query || {};
  const str = v => (typeof v === 'string' ? v : '');
  const result = await handle({ q: str(p.q), artist: str(p.artist), id: str(p.id) });
  // Успішні відповіді кешуються на CDN Vercel на добу, щоб не навантажувати Deezer
  res.setHeader('Cache-Control', result.status === 200 ? 'public, s-maxage=86400, stale-while-revalidate=3600' : 'no-store');
  res.status(result.status).json(result.body);
};
