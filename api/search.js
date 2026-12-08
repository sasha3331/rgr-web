/*
 * api/search.js — серверна функція Vercel: GET /api/search?q=Назва&artist=Виконавець
 * Повертає до 8 різних пісень Deezer, щоб сторінка могла спитати, яку саме шукали.
 */
'use strict';
const { handleSearch } = require('../lib/deezer.js');

module.exports = async function (req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Дозволено лише GET' });
  }
  const p = req.query || {};
  const str = v => (typeof v === 'string' ? v : '');
  const result = await handleSearch({ q: str(p.q), artist: str(p.artist) });
  res.setHeader('Cache-Control', result.status === 200 ? 'public, s-maxage=86400, stale-while-revalidate=3600' : 'no-store');
  res.status(result.status).json(result.body);
};
