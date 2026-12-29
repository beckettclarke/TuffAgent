const switcher = document.querySelector('.switch');
const tabs = [...switcher.querySelectorAll('[role=tab]')];

function selectTab(activeTab, animate = true) {
  if (animate && activeTab.getAttribute('aria-selected') === 'true') return;
  const panel = document.getElementById(activeTab.getAttribute('aria-controls'));
  const container = panel.parentElement;
  const start = animate && motionAllowed.matches ? container.getBoundingClientRect().height : 0;
  for (const tab of tabs) {
    const selected = tab === activeTab;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
  }
  if (start) {
    revealChange(panel);
    container.animate(
      { height: [start + 'px', panel.offsetHeight + 'px'], overflow: ['clip', 'clip'] },
      { duration: 200, easing: 'ease-out' }
    );
  }
}

switcher.hidden = false;
selectTab(/firefox/i.test(navigator.userAgent) ? tabs[1] : tabs[0], false);
for (const tab of tabs) {
  tab.addEventListener('click', () => selectTab(tab));
}
switcher.addEventListener('keydown', event => {
  const index = tabs.indexOf(event.target);
  const positions = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 };
  if (!Object.hasOwn(positions, event.key)) return;
  event.preventDefault();
  const nextTab = tabs[(positions[event.key] + tabs.length) % tabs.length];
  selectTab(nextTab);
  nextTab.focus();
});
