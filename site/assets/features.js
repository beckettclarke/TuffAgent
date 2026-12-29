function choices(selector, change) {
  const group = document.querySelector(selector);
  const buttons = group.querySelectorAll('button');
  group.hidden = false;
  for (const button of buttons) {
    button.disabled = false;
    button.addEventListener('click', () => {
      for (const item of buttons) item.setAttribute('aria-pressed', String(item === button));
      change(button.value);
    });
  }
}

function showExample(selector, value) {
  for (const item of document.querySelectorAll(selector + ' [data-example]')) {
    item.hidden = item.dataset.example !== value;
  }
}

choices('.tasks', value => {
  for (const example of document.querySelectorAll('.examples p')) {
    example.setAttribute('aria-hidden', String(example.dataset.example !== value));
  }
  showExample('.browser', value);
});

choices('.documents .view-toggle', value => {
  const notes = value === 'notes';
  document.querySelector('.notes').setAttribute('aria-hidden', String(!notes));
  document.querySelector('.doc').setAttribute('aria-hidden', String(notes));
});

choices('.stages', value => showExample('.run', value));

choices('.shortcut .view-toggle', value => {
  const mac = value === 'mac';
  document.querySelector('.cap small').textContent = mac ? 'command' : 'ctrl';
  document.querySelector('.cap svg').style.display = mac ? '' : 'none';
  for (const key of document.querySelectorAll('[data-modifier]')) key.textContent = mac ? '⌘' : 'Ctrl';
});
if (/Win|Linux/.test(navigator.platform)) document.querySelector('[value="pc"]').click();

// Old section URLs now point to individual disclosures.
function revealReference() {
  const target = document.getElementById(location.hash.slice(1));
  if (target instanceof HTMLDetailsElement) target.open = true;
  if (target?.id === 'history') document.querySelector('[value="history"]').click();
  if (target?.id === 'shortcuts') target.querySelector('details').open = true;
}
window.addEventListener('hashchange', revealReference);
revealReference();
