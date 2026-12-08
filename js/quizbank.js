/*
 * quizbank.js — вибір питань для тесту з банку (data/questions.json).
 * Працює і в браузері (глобальний об'єкт QuizBank), і в Node.js (для тестів).
 *
 * Правила:
 *   - з кожної категорії береться стільки питань, скільки задано в quotas (разом 20);
 *   - питання в одному тесті не повторюються;
 *   - спершу беруться питання, яких людина ще не бачила (список seen зберігається
 *     в localStorage); коли небачених у категорії не вистачає — добираються бачені;
 *   - сценарні питання перемішуються, а питання про жанри й мову йдуть наприкінці.
 */
(function (root) {
  'use strict';

  var TAIL = ['genres', 'lang'];   // категорії, що йдуть останніми

  /* Перемішування Фішера — Єйтса; rng можна підмінити в тестах */
  function shuffle(arr, rng) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /*
   * bank  — { quotas, questions }
   * seen  — масив id уже показаних питань (може бути порожнім)
   * rng   — функція випадкових чисел 0..1 (за замовчуванням Math.random)
   * Повертає масив питань.
   */
  function pick(bank, seen, rng) {
    rng = rng || Math.random;
    var seenSet = {};
    (seen || []).forEach(function (id) { seenSet[id] = true; });
    var byCat = {};
    bank.questions.forEach(function (q) { (byCat[q.category] = byCat[q.category] || []).push(q); });

    var body = [], tail = [];
    Object.keys(bank.quotas).forEach(function (cat) {
      var need = bank.quotas[cat], all = byCat[cat] || [];
      if (all.length < need) throw new Error('У категорії «' + cat + '» лише ' + all.length + ' питань, а потрібно ' + need);
      var fresh = shuffle(all.filter(function (q) { return !seenSet[q.id]; }), rng);
      var old = shuffle(all.filter(function (q) { return seenSet[q.id]; }), rng);
      var chosen = fresh.concat(old).slice(0, need);
      (TAIL.indexOf(cat) > -1 ? tail : body).push.apply(TAIL.indexOf(cat) > -1 ? tail : body, chosen);
    });
    tail.sort(function (a, b) { return TAIL.indexOf(a.category) - TAIL.indexOf(b.category); });
    return shuffle(body, rng).concat(tail);
  }

  /* Оновлює список побачених: додає нові id; якщо бачено вже весь банк — починає спочатку */
  function remember(seen, picked, total) {
    var set = {}, out = [];
    (seen || []).concat(picked.map(function (q) { return q.id; })).forEach(function (id) {
      if (!set[id]) { set[id] = true; out.push(id); }
    });
    return out.length >= total ? picked.map(function (q) { return q.id; }) : out;
  }

  var api = { pick: pick, remember: remember, shuffle: shuffle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QuizBank = api;
})(this);
