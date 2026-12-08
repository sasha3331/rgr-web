/*
 * validate.js — правила перевірки форми зворотного зв'язку (регулярні вирази).
 * Працює і в браузері (глобальний об'єкт Validate), і в Node.js (для тестів).
 * Увага: це лише клієнтська перевірка. На реальному сайті дані треба
 * перевіряти ще й на сервері, бо клієнтську перевірку легко обійти.
 */
(function (root) {
  'use strict';

  var RE = {
    // Ім'я: 2–40 літер (українські або латинські), можна пробіл, дефіс, апостроф
    name: /^[A-Za-zА-Яа-яІіЇїЄєҐґ'’ -]{2,40}$/,
    // Email: щось@домен.зона, зона з 2+ літер, без пробілів
    email: /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/,
    // Український мобільний у масці +380 (XX) XXX-XX-XX
    phone: /^\+380 \(\d{2}\) \d{3}-\d{2}-\d{2}$/
  };

  /* Маска телефону: з будь-якого набору цифр робить +380 (XX) XXX-XX-XX */
  function formatPhone(input) {
    var d = String(input || '').replace(/\D/g, '');
    if (d.indexOf('380') === 0) d = d.slice(3);
    else if (d.indexOf('80') === 0) d = d.slice(2);
    else if (d.indexOf('0') === 0) d = d.slice(1);
    d = d.replace(/^0+/, '');   // код оператора не починається з 0: «+380 (067…» → «+380 (67…»
    d = d.slice(0, 9);
    if (!d.length) return '';
    var out = '+380 (' + d.slice(0, 2);
    if (d.length >= 2) out += ')';
    if (d.length > 2) out += ' ' + d.slice(2, 5);
    if (d.length > 5) out += '-' + d.slice(5, 7);
    if (d.length > 7) out += '-' + d.slice(7, 9);
    return out;
  }

  /* Перевіряє всі поля; повертає об'єкт {поле: текст помилки} (порожній, якщо все добре) */
  function validateForm(v) {
    var e = {};
    var name = String(v.name || '').trim();
    if (!name) e.name = 'Вкажи ім\'я.';
    else if (!RE.name.test(name)) e.name = 'Ім\'я: від 2 до 40 літер, без цифр і символів.';

    var email = String(v.email || '').trim();
    if (!email) e.email = 'Вкажи email.';
    else if (!RE.email.test(email)) e.email = 'Email має виглядати як name@example.com.';

    var phone = String(v.phone || '').trim();
    if (phone && !RE.phone.test(phone)) e.phone = 'Телефон: +380 (XX) XXX-XX-XX, 9 цифр після +380.';

    if (!v.topic) e.topic = 'Обери тему звернення.';

    var msg = String(v.message || '').trim();
    if (msg.length < 10) e.message = 'Повідомлення: щонайменше 10 символів (зараз ' + msg.length + ').';
    else if (msg.length > 1000) e.message = 'Повідомлення: не більше 1000 символів.';

    if (!v.consent) e.consent = 'Потрібна згода на обробку даних.';
    return e;
  }

  var api = { RE: RE, formatPhone: formatPhone, validateForm: validateForm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Validate = api;
})(this);
