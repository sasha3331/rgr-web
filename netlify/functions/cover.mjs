// Netlify Function: GET /api/cover?q=Назва Виконавець — обкладинка для карток «Добірки тижня»
import deezer from '../../lib/deezer.js';
import http from '../../lib/http.js';

export default http.webHandler(deezer.handleCover, p => p.get('q') || '', 86400);

export const config = { path: '/api/cover' };
