// Netlify Function: GET /api/search?q=Назва&artist=Виконавець — кандидати для уточнення пісні
import deezer from '../../lib/deezer.js';
import http from '../../lib/http.js';

export default http.webHandler(deezer.handleSearch,
  p => ({ q: p.get('q') || '', artist: p.get('artist') || '' }), 3600);

export const config = { path: '/api/search' };
