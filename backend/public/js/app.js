// Confirm dialogs for destructive forms, and live character counters. The site works without this.
document.addEventListener('submit', function (e) {
  var msg = e.target.getAttribute('data-confirm');
  if (msg && !window.confirm(msg)) e.preventDefault();
});
document.querySelectorAll('textarea[data-counter][maxlength]').forEach(function (el) {
  var counter = document.createElement('small');
  counter.className = 'counter';
  el.insertAdjacentElement('afterend', counter);
  function update() { counter.textContent = el.value.length + ' / ' + el.maxLength; }
  el.addEventListener('input', update);
  update();
});
