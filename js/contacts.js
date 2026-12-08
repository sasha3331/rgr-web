/*
 * contacts.js — форма зворотного зв'язку: маска телефону, перевірка полів
 * регулярними виразами (див. validate.js), повідомлення про помилки біля полів.
 * Сервера немає, тому дані нікуди не надсилаються: після успішної перевірки
 * показуємо підтвердження і очищаємо форму.
 */
(function () {
  'use strict';
  var form = document.getElementById('feedback-form');
  var fields = form.elements;   // form.name зайнятий властивістю самої форми, тому працюємо через elements
  var status = document.getElementById('form-status');
  var counter = document.getElementById('message-count');
  var FIELDS = ['name', 'email', 'phone', 'topic', 'message', 'consent'];
  var touched = {};

  function values() {
    return {
      name: fields.name.value, email: fields.email.value, phone: fields.phone.value,
      topic: fields.topic.value, message: fields.message.value, consent: fields.consent.checked
    };
  }

  function show(errors, only) {
    FIELDS.forEach(function (f) {
      if (only && !touched[f]) return;
      var el = fields[f], box = document.getElementById(f + '-error'), msg = errors[f] || '';
      box.textContent = msg;
      el.setAttribute('aria-invalid', msg ? 'true' : 'false');
    });
  }

  // Маска телефону під час введення
  fields.phone.addEventListener('input', function () {
    fields.phone.value = Validate.formatPhone(fields.phone.value);
  });
  fields.phone.addEventListener('focus', function () { if (!fields.phone.value) fields.phone.value = '+380 ('; });
  fields.phone.addEventListener('blur', function () { if (fields.phone.value === '+380 (') fields.phone.value = ''; });

  // Лічильник символів повідомлення
  function updateCounter() { counter.textContent = fields.message.value.trim().length + ' / 1000'; }
  fields.message.addEventListener('input', updateCounter);
  updateCounter();

  // Перевірка поля, щойно користувач з нього вийшов, і далі — під час введення
  FIELDS.forEach(function (f) {
    var ev = (f === 'topic' || f === 'consent') ? 'change' : 'blur';
    fields[f].addEventListener(ev, function () { touched[f] = true; show(Validate.validateForm(values()), true); });
    fields[f].addEventListener('input', function () { if (touched[f]) show(Validate.validateForm(values()), true); });
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    FIELDS.forEach(function (f) { touched[f] = true; });
    var errors = Validate.validateForm(values());
    show(errors, false);
    var keys = Object.keys(errors);
    if (keys.length) {
      status.className = 'text-sm font-bold text-red-700 dark:text-red-400';
      status.textContent = 'Форму не надіслано: виправ поля з помилками (' + keys.length + ').';
      fields[keys[0]].focus();
      return;
    }
    var name = fields.name.value.trim();
    status.className = 'text-sm font-bold text-emerald-700 dark:text-emerald-400';
    status.textContent = 'Дякуємо, ' + name + '! Повідомлення перевірено. Це навчальний прототип, тож воно нікуди не надсилається.';
    form.reset();
    touched = {};
    show({}, false);
    updateCounter();
  });
})();
