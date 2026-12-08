/*
 * lib/http.js — спільна обгортка для серверних функцій у форматі Web API (Request → Response).
 * Використовується функціями Netlify (netlify/functions/*.mjs).
 */
'use strict';

function json(body, status, extraHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders || {})
  });
}

/* handler(params) → { status, body }; pick(searchParams) → params; maxAge — секунди кешу в браузері */
function webHandler(handler, pick, maxAge) {
  return async function (req) {
    if (req.method !== 'GET') return json({ error: 'Дозволено лише GET' }, 405, { Allow: 'GET' });
    const r = await handler(pick(new URL(req.url).searchParams));
    return json(r.body, r.status, { 'Cache-Control': r.status === 200 && maxAge > 0 ? 'public, max-age=' + maxAge : 'no-store' });
  };
}

module.exports = { json, webHandler };
