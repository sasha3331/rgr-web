/*
 * api/cover.js — серверна функція Vercel: GET /api/cover?q=Назва пісні Виконавець
 * Повертає адресу обкладинки альбому з Deezer (для карток «Добірки тижня»).
 */
'use strict';
const { handleCover } = require('../lib/deezer.js');

module.exports = async function (req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Дозволено лише GET' });
  }
  const q = req.query && typeof req.query.q === 'string' ? req.query.q : '';
  const result = await handleCover(q);
  // Обкладинки змінюються рідко — кешуємо на CDN Vercel на тиждень
  res.setHeader('Cache-Control', result.status === 200 ? 'public, s-maxage=604800, stale-while-revalidate=86400' : 'no-store');
  res.status(result.status).json(result.body);
};
