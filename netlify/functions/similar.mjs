// Netlify Function: GET /api/similar?q=Назва&artist=Виконавець або ?id=123 (логіка — lib/deezer.js)
import deezer from '../../lib/deezer.js';
import http from '../../lib/http.js';

export default http.webHandler(deezer.handle,
  p => ({ q: p.get('q') || '', artist: p.get('artist') || '', id: p.get('id') || '' }), 3600);

export const config = { path: '/api/similar' };
