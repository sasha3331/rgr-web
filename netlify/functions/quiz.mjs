// Netlify Function: GET /api/quiz?genres=pop,rock&tempo=0.7 — добірка для тесту з чартів Deezer
import deezer from '../../lib/deezer.js';
import http from '../../lib/http.js';

export default http.webHandler(deezer.handleQuiz,
  p => ({ genres: p.get('genres'), tempo: p.get('tempo'), exclude: p.get('exclude'), seed: p.get('seed'), langs: p.get('langs') }), 0);

export const config = { path: '/api/quiz' };
