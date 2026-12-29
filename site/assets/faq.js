const search = document.querySelector('.search');
const input = search.querySelector('input');
const groups = document.querySelectorAll('.faq-group');
const message = document.querySelector('.empty');

function filterQuestions() {
  const words = input.value.toLowerCase().trim().split(/\s+/);
  let matches = 0;
  for (const group of groups) {
    const topic = group.querySelector('h2').textContent;
    for (const item of group.querySelectorAll('details')) {
      const text = (topic + ' ' + item.textContent).toLowerCase();
      item.hidden = !words.every(word => text.includes(word));
      if (!item.hidden) matches++;
    }
    group.hidden = !group.querySelector('details:not([hidden])');
  }
  message.textContent = matches ? '' : 'No matches. Try a different word or clear the search.';
}

search.hidden = false;
input.addEventListener('input', filterQuestions);
window.addEventListener('pageshow', filterQuestions);
