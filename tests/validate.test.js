// Автотести регулярних виразів і маски телефону форми зворотного зв'язку.
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../js/validate.js');

const ok = { name: 'Олена', email: 'olena@example.com', phone: '', topic: 'song', message: 'Додайте, будь ласка, пісню.', consent: true };

test('коректна форма проходить без помилок', () => {
  assert.deepEqual(V.validateForm(ok), {});
  assert.deepEqual(V.validateForm({ ...ok, phone: '+380 (67) 123-45-67' }), {});
});

test('ім\'я', () => {
  for (const n of ['Ян', "Мар'яна", 'Anna-Maria', 'Іван Франко']) assert.ok(V.RE.name.test(n), n);
  for (const n of ['А', 'Ivan2', '<script>', 'x'.repeat(41)]) assert.ok(!V.RE.name.test(n), n);
});

test('email', () => {
  for (const e of ['a@b.ua', 'first.last+tag@mail.example.com']) assert.ok(V.RE.email.test(e), e);
  for (const e of ['plain', 'a@b', 'a@b.c', 'a b@c.ua', '@c.ua', 'a@.ua']) assert.ok(!V.RE.email.test(e), e);
});

test('маска телефону', () => {
  assert.equal(V.formatPhone('0671234567'), '+380 (67) 123-45-67');
  assert.equal(V.formatPhone('+380671234567'), '+380 (67) 123-45-67');
  assert.equal(V.formatPhone('380 67 123 45 67 999'), '+380 (67) 123-45-67');
  assert.equal(V.formatPhone('67'), '+380 (67)');
  assert.equal(V.formatPhone('+380 (0671234567'), '+380 (67) 123-45-67');
  assert.equal(V.formatPhone('abc'), '');
  assert.ok(V.validateForm({ ...ok, phone: '+380 (67) 123-45' }).phone);
});

test('обов\'язкові поля та довжина повідомлення', () => {
  const e = V.validateForm({ name: '', email: '', phone: '', topic: '', message: 'коротко', consent: false });
  assert.deepEqual(Object.keys(e).sort(), ['consent', 'email', 'message', 'name', 'topic']);
  assert.ok(V.validateForm({ ...ok, message: 'x'.repeat(1001) }).message);
});
