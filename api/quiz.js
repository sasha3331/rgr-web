/*
 * api/quiz.js — серверна функція Vercel: GET /api/quiz?genres=pop,rock&tempo=0.7
 * Добірка для тесту з жанрових чартів Deezer з урахуванням темпу (BPM).
 */
'use strict';
const { handleQuiz } = require('../lib/deezer.js');

module.exports = async function (req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Дозволено лише GET' });
  }
  const q = req.query || {};
  const result = await handleQuiz({ genres: q.genres, tempo: q.tempo });
  // Чарти оновлюються щодня — кешуємо на CDN на 6 годин
  res.setHeader('Cache-Control', result.status === 200 ? 'public, s-maxage=21600, stale-while-revalidate=3600' : 'no-store');
  res.status(result.status).json(result.body);
};
