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
  const result = await handleQuiz({ genres: q.genres, tempo: q.tempo, exclude: q.exclude, seed: q.seed, langs: q.langs });
  // Кожне проходження має давати іншу добірку, тож відповідь не кешуємо (чарти кешуються всередині функції)
  res.setHeader('Cache-Control', 'no-store');
  res.status(result.status).json(result.body);
};
