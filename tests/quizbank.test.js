// Автотести банку питань (data/questions.json) і випадкового вибору 20 питань.
const test = require('node:test');
const assert = require('node:assert/strict');
const QB = require('../js/quizbank.js');
const bank = require('../data/questions.json');
const songs = require('../data/songs.json');

const DIMS = ['energy', 'mood', 'acoustic', 'tempo'];

// Детермінований генератор випадкових чисел для відтворюваних тестів
function seeded(seed) { return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }; }

test('банк: 100–150 питань, унікальні id і тексти, коректні варіанти', () => {
  const qs = bank.questions;
  assert.ok(qs.length >= 100 && qs.length <= 150, 'питань: ' + qs.length);
  assert.equal(new Set(qs.map(q => q.id)).size, qs.length, 'id повторюються');
  assert.equal(new Set(qs.map(q => q.text)).size, qs.length, 'тексти повторюються');
  const total = Object.values(bank.quotas).reduce((a, b) => a + b, 0);
  assert.equal(total, 20, 'сума квот має бути 20');
  for (const q of qs) {
    assert.ok(bank.quotas[q.category] !== undefined, q.id + ': невідома категорія ' + q.category);
    if (q.options === 'genres') { assert.equal(q.type, 'multi'); continue; }
    assert.ok(Array.isArray(q.options) && q.options.length >= 2 && q.options.length <= 5, q.id + ': кількість варіантів');
    assert.equal(new Set(q.options.map(o => o.label)).size, q.options.length, q.id + ': однакові варіанти');
    for (const o of q.options) {
      assert.ok(o.fx || o.genres || o.langs, q.id + ': варіант нічого не змінює');
      for (const [k, v] of Object.entries(o.fx || {})) {
        assert.ok(DIMS.includes(k), q.id + ': невідома ознака ' + k);
        assert.ok(v >= 0 && v <= 1, q.id + ': ' + k + '=' + v);
      }
      for (const g of o.genres || []) assert.ok(songs.genres[g], q.id + ': невідомий жанр ' + g);
      for (const l of o.langs || []) assert.ok(songs.langs[l], q.id + ': невідома мова ' + l);
    }
    // сценарні питання категорії ознаки мають зачіпати цю ознаку в кожному варіанті
    if (DIMS.includes(q.category)) assert.ok(q.options.every(o => o.fx && o.fx[q.category] !== undefined), q.id + ': варіант без ознаки ' + q.category);
  }
});

test('pick: 20 різних питань за квотами, жанри й мова в кінці', () => {
  for (let s = 1; s <= 50; s++) {
    const picked = QB.pick(bank, [], seeded(s));
    assert.equal(picked.length, 20);
    assert.equal(new Set(picked.map(q => q.id)).size, 20, 'повтор у тесті');
    const per = {};
    picked.forEach(q => { per[q.category] = (per[q.category] || 0) + 1; });
    assert.deepEqual(per, bank.quotas);
    assert.equal(picked[18].category, 'genres');
    assert.equal(picked[19].category, 'lang');
  }
});

test('pick: спершу небачені питання; кілька проходжень покривають більшу частину банку', () => {
  let seen = [];
  const shown = new Set();
  const rng = seeded(7);
  for (let i = 0; i < 5; i++) {
    const picked = QB.pick(bank, seen, rng);
    const repeated = picked.filter(q => seen.includes(q.id));
    // повтори можливі лише в категоріях, де небачених уже не вистачило
    for (const q of repeated) {
      const fresh = bank.questions.filter(x => x.category === q.category && !seen.includes(x.id)).length;
      assert.ok(fresh < bank.quotas[q.category], 'повтор ' + q.id + ', хоча були небачені');
    }
    picked.forEach(q => shown.add(q.id));
    seen = QB.remember(seen, picked, bank.questions.length);
  }
  assert.ok(shown.size >= 90, 'за 5 проходжень показано ' + shown.size + ' різних питань');
});

test('remember: без дублікатів і починає спочатку, коли бачено весь банк', () => {
  const p = [{ id: 'a' }, { id: 'b' }];
  assert.deepEqual(QB.remember(['a'], p, 10), ['a', 'b']);
  assert.deepEqual(QB.remember(['x', 'y'], p, 4), ['a', 'b']);
});

test('pick повідомляє, якщо в категорії замало питань', () => {
  assert.throws(() => QB.pick({ quotas: { energy: 3 }, questions: [{ id: 'e1', category: 'energy' }] }, []), /лише 1/);
});
