const browsers = document.querySelector('.browsers');
const browserToggle = browsers.querySelector('button');
browserToggle.hidden = false;
function closeBrowsers() {
  browserToggle.setAttribute('aria-expanded', 'false');
}
browserToggle.addEventListener('click', () => {
  const open = browserToggle.getAttribute('aria-expanded') === 'true';
  browserToggle.setAttribute('aria-expanded', String(!open));
});
document.addEventListener('click', event => {
  if (!browsers.contains(event.target)) closeBrowsers();
});
browsers.addEventListener('focusout', event => {
  if (event.relatedTarget && !browsers.contains(event.relatedTarget)) closeBrowsers();
});
browsers.addEventListener('keydown', event => {
  if (event.key === 'Escape' && browserToggle.getAttribute('aria-expanded') === 'true') {
    closeBrowsers();
    browserToggle.focus();
  }
});

const gallery = document.querySelector('.gallery');
const panels = gallery.querySelectorAll('.panel');
const captions = gallery.querySelector('[aria-live]').children;
const previous = gallery.querySelector('.previous');
const next = gallery.querySelector('.next');
let current = 1;

function selectPanel(index) {
  current = (index + panels.length) % panels.length;
  panels.forEach((panel, i) => {
    const offset = (i - current + panels.length) % panels.length;
    panel.dataset.position = ['center', 'right', 'left'][offset];
    panel.setAttribute('aria-pressed', String(i === current));
    captions[i].inert = i !== current;
  });
}

panels.forEach((panel, i) => {
  panel.disabled = false;
  panel.addEventListener('click', () => selectPanel(i));
});
previous.hidden = next.hidden = false;
previous.addEventListener('click', () => selectPanel(current - 1));
next.addEventListener('click', () => selectPanel(current + 1));
gallery.addEventListener('keydown', event => {
  if (!event.target.matches('button')) return;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  selectPanel(current + (event.key === 'ArrowRight' ? 1 : -1));
  if (event.target.matches('.panel')) panels[current].focus({ preventScroll: true });
});

// Each group keeps one button selected and a useful default without JavaScript.
function setupChoices(selector, onChange) {
  const buttons = document.querySelectorAll(selector + ' button');
  for (const button of buttons) {
    button.disabled = false;
    button.addEventListener('click', () => {
      for (const item of buttons) item.setAttribute('aria-pressed', String(item === button));
      onChange(button);
    });
  }
}

const wallpaper = document.querySelector('.wallpaper');
const themePanel = document.querySelector('.theme-panel');
const themeName = document.querySelector('.theme-name');

// Keep the current photo visible until its replacement has decoded.
async function changePreview(image, src) {
  if (image.getAttribute('src') === src) return;
  const previous = motionAllowed.matches && image.complete && image.naturalWidth ? image.cloneNode() : null;
  image.src = src;
  if (!previous) return;
  previous.loading = 'eager';
  try {
    await Promise.all([image.decode(), previous.decode()]);
  } catch {
    return; // A newer selection can interrupt decoding.
  }
  if (image.getAttribute('src') !== src || !motionAllowed.matches) return;
  previous.setAttribute('aria-hidden', 'true');
  image.after(previous);
  const fade = previous.animate({ opacity: 0 }, { duration: 210, easing: 'ease-out' });
  fade.onfinish = fade.oncancel = () => previous.remove();
}

function showTheme() {
  const swatch = document.querySelector('.swatches [aria-pressed="true"]');
  const mode = document.querySelector('.modes [aria-pressed="true"]').value;
  const path = 'assets/img/themes/' + swatch.value;
  changePreview(wallpaper, path + '.webp');
  changePreview(themePanel, path + '-' + mode + '.webp');
  themePanel.alt = `TuffAgent in ${mode} mode with the ${swatch.dataset.theme} theme and ${swatch.title} wallpaper.`;
  themeName.querySelector('strong').textContent = swatch.dataset.theme;
  themeName.querySelector('span').textContent = swatch.title;
}

setupChoices('.swatches', showTheme);
setupChoices('.modes', showTheme);

const models = {
  DeepSeek: { icon: 'deepseek', color: '#537dff' },
  Claude: { icon: 'claude', color: '#e47950' },
  GPT: { icon: 'openai', color: '#e2e2ec' },
  Gemini: { icon: 'google-gemini-icon', color: '#a080ff' },
};
const pair = document.querySelector('.pair');
const [mainModel, expertModel] = pair.querySelectorAll('select');
const swap = pair.querySelector('.swap');

function showModel(select, role) {
  const { icon, color } = models[select.value];
  const label = select.closest('label');
  const image = label.querySelector('img');
  image.src = 'assets/icons/' + icon + '.svg';
  image.classList.toggle('inverted', select.value === 'GPT');
  label.querySelector('.model-choice span').textContent = select.value;
  pair.style.setProperty('--' + role + '-color', color);
  select.dataset.previous = select.value;
}

function showPair() {
  showModel(mainModel, 'main');
  showModel(expertModel, 'expert');
}

for (const select of [mainModel, expertModel]) {
  select.disabled = false;
  select.addEventListener('change', () => {
    // Picking the other model exchanges their roles.
    const other = select === mainModel ? expertModel : mainModel;
    if (select.value === other.value) other.value = select.dataset.previous;
    showPair();
  });
}
swap.disabled = false;
swap.addEventListener('click', () => {
  [mainModel.value, expertModel.value] = [expertModel.value, mainModel.value];
  showPair();
});
showPair();

const examples = {
  'Google Docs': [
    'Turn my notes into a project brief with a checklist for each person.',
    'Add a table of contents and flag any dates that still need approval.',
    'Find the action items and put them in a table with owners and due dates.',
  ],
  'Google Sheets': [
    'Add a total for each region and chart monthly revenue.',
    'Highlight every expense over $200 and sort by date.',
    'Add a formula that shows how much of my budget is left.',
  ],
  'Google Slides': [
    'Add speaker notes to the first five slides using the text on each one.',
    'Move the agenda to slide two and put the appendix at the end.',
    'Change the project name across this deck and list the slides you updated.',
  ],
  Gmail: [
    'Find the last email from Sam and draft a reply confirming Friday’s meeting.',
    'Find my flight confirmation and tell me when boarding starts.',
    'Summarize the unread messages from my team since Monday.',
  ],
  GitHub: [
    'Read the comments on this pull request and list the changes still needed.',
    'Find the open issues assigned to me and group them by label.',
    'Check which tests failed on the latest pull request.',
  ],
  Canva: [
    'Center the headline on the cover and change it to white.',
    'Duplicate this page and try the title on a dark blue background.',
    'Move the logo to the top right and bring it to the front.',
  ],
  Notion: [
    'Turn this page of meeting notes into a checklist of open tasks.',
    'Find the design brief and summarize what changed since the kickoff.',
    'Append a short decision log at the bottom of this page.',
  ],
};

const appName = document.querySelector('.app-name');
const example = document.querySelector('.example');
const another = document.querySelector('.another');
let promptIndex = 0;

function showExample(index) {
  const prompts = examples[appName.textContent];
  promptIndex = index % prompts.length;
  const text = '“' + prompts[promptIndex] + '”';
  if (example.textContent === text) return;
  example.textContent = text;
  revealChange(example);
}

setupChoices('.app-dock', button => {
  appName.textContent = button.title;
  showExample(0);
});
another.hidden = false;
another.addEventListener('click', () => showExample(promptIndex + 1));
