const toggle = document.querySelector('#toggle');
const header = document.querySelector('header');
const motionAllowed = matchMedia('(prefers-reduced-motion: no-preference)');

function revealChange(element) {
  if (motionAllowed.matches) {
    element.animate({ opacity: [.35, 1] }, { duration: 160, easing: 'ease-out' });
  }
}

toggle.hidden = false;
function closeMenu() {
  toggle.setAttribute('aria-expanded', 'false');
}
toggle.addEventListener('click', () => {
  const open = toggle.getAttribute('aria-expanded') === 'true';
  toggle.setAttribute('aria-expanded', String(!open));
});
document.addEventListener('click', event => {
  if (!toggle.contains(event.target)) closeMenu();
});
header.addEventListener('focusout', event => {
  if (event.relatedTarget && !header.contains(event.relatedTarget)) closeMenu();
});
header.addEventListener('keydown', event => {
  if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
    closeMenu();
    toggle.focus();
  }
});
