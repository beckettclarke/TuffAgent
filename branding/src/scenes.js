// Demo data for the panel screenshots. Each scene seeds chrome.storage.local
// (read by stub.js) and can adjust the rendered panel afterwards (after()).
//
// The pages behind the panel are real (captures/, made by `render.mjs capture`),
// and so is what the chats say about them:
// - Hacker News stories, points and comment counts come from captures/data.json,
//   saved in the same page load as the screenshot.
// - The model list is OpenRouter's, from the same file.
// - The city figures are from the Wikipedia infoboxes of Lisbon, Porto and
//   Seville (December 2026). Update them if you capture newer pages.
(() => {
  const DATA = globalThis.__TUFF_DATA || { hn: [], models: [] };
  const MODELS = DATA.models;
  const SONNET = 'anthropic/claude-sonnet-5.5';
  const GPT = 'openai/gpt-6.3-astra';

  // The three most-discussed of Hacker News' top 10, as captured.
  const HN = [...DATA.hn].sort((a, b) => b.comments - a.comments).slice(0, 3);
  const n = (x) => x.toLocaleString('en-US');
  const totalComments = DATA.hn.reduce((s, x) => s + x.comments, 0);

  // A user prompt, rounds of tool calls ([name, args, label, ms, ok]), and a final answer.
  function convo(prompt, rounds, answer, meta, think) {
    const msgs = [{ role: 'user', content: prompt, _display: prompt }];
    let k = 0;
    rounds.forEach((r, ri) => {
      const calls = r.map(([name, args]) => ({ id: `c${++k}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }));
      const a = { role: 'assistant', content: '', tool_calls: calls };
      if (think?.[ri]) a._think = think[ri];
      msgs.push(a);
      r.forEach(([, , label, ms, ok], i) => msgs.push({ role: 'tool', tool_call_id: calls[i].id, content: label, _label: label, _ms: ms, _ok: ok !== false }));
    });
    if (answer) msgs.push({ role: 'assistant', content: answer, _meta: meta });
    return msgs;
  }

  const HN_PROMPT = 'Open the three most-discussed stories in the Hacker News top 10 in new tabs.';
  const CHATS = {
    // Hacker News: finished. ("shop" keeps its old name because the website uses it.)
    shop: {
      title: HN_PROMPT,
      model: SONNET,
      think: [{ text: 'Go to Hacker News and read the comment counts of the top 10.', ms: 1200 }, null, { text: 'Sort by comments and open the top three.', ms: 640 }],
      rounds: [
        [['navigate', { url: 'https://news.ycombinator.com' }, 'Opened news.ycombinator.com', 588]],
        [['get_text', { query: 'comments' }, `Read the top 10 · ${n(totalComments)} comments in all`, 84]],
        [['click', { target: HN[0]?.commentsText, modifiers: ['Meta'] }, `Opened “${HN[0]?.commentsText}” in a new tab`, 412]],
        HN.slice(1).map((s) => ['click', { target: s.commentsText, modifiers: ['Meta'] }, `Opened “${s.commentsText}” in a new tab`, 377]),
      ],
      answer: `Opened the three most-discussed of the top 10 in new tabs:\n\n${HN.map((s, i) => `${i + 1}. **${s.title}** (${s.site}): ${n(s.comments)} comments, ${n(s.points)} points`).join('\n')}\n\n${HN[0] && HN[0].comments > totalComments - HN[0].comments ? 'The first has more comments than the other nine stories put together.' : ''}`,
      meta: { steps: 5, ms: 14600, tokens: 31800, cost: 0.041 },
    },
    // Three Wikipedia tabs compared.
    rentals: {
      title: 'Compare the three cities I have open: population, area and elevation, in a table.',
      model: SONNET,
      think: [{ text: 'List the tabs, then read each city article’s infobox.', ms: 900 }],
      rounds: [
        [['tabs_list', {}, 'Listed 6 tabs', 3]],
        [['tab_switch', { tab: 2 }, 'Switched to “Lisbon - Wikipedia”', 41], ['read_page', {}, 'Read en.wikipedia.org', 162]],
        [['tab_switch', { tab: 3 }, 'Switched to “Porto - Wikipedia”', 38], ['read_page', {}, 'Read en.wikipedia.org', 147]],
        [['tab_switch', { tab: 4 }, 'Switched to “Seville - Wikipedia”', 36], ['read_page', {}, 'Read en.wikipedia.org', 151]],
      ],
      answer: 'From each article’s infobox:\n\n| | Lisbon | Porto | Seville |\n|---|---|---|---|\n| City population | 658,236 | 273,476 | 700,002 |\n| Metro population | 3,352,939 | 1,861,727 | 1,547,640 |\n| City area | 100.05 km² | 41.42 km² | 142.00 km² |\n| Elevation | 2 m | 104 m | 7 m |\n\n**Seville** has the most people inside city limits, but **Lisbon**’s metro area is the largest by far. Lisbon is also the most densely built, at about 6,580 people per km². City figures are 2025 for Lisbon and Porto, 2026 for Seville.',
      meta: { steps: 7, ms: 19800, tokens: 46900, cost: 0.058 },
    },
    // A comparison of two open tabs, caught while it reads the second (store screenshot 1).
    cities: {
      title: 'Compare Lisbon and Seville: population, area and elevation, in a table.',
      model: SONNET,
      rounds: [
        [['tabs_list', {}, 'Listed 4 tabs', 3]],
        [['tab_switch', { tab: 3 }, 'Switched to “Seville - Wikipedia”', 36]],
        [['read_page', {}, 'Read en.wikipedia.org', 151]],
        [['tab_switch', { tab: 1 }, 'Switched to “Lisbon - Wikipedia”', 41]],
      ],
      meta: { steps: 4, ms: 7200, tokens: 21300, cost: 0.026 },
    },
    // A reply that waits for the user's yes before it is sent (store screenshot 4).
    reply: {
      title: 'Find the last email from Sam and send a reply confirming Friday’s meeting.',
      model: SONNET,
      rounds: [
        [['type', { text: 'from:sam' }, 'Typed “from:sam”', 212]],
        [['click', { target: 'Friday’s meeting' }, 'Clicked “Friday’s meeting”', 390]],
        [['read_page', {}, 'Read mail.google.com', 164]],
        [['click', { target: 'Reply' }, 'Clicked “Reply”', 301]],
        [['type', { text: 'Hi Sam, Friday works for me.' }, 'Typed “Hi Sam, Friday works for me.”', 268]],
      ],
      meta: { steps: 5, ms: 12100, tokens: 24800, cost: 0.029 },
    },
    tabs: {
      title: 'Group my tabs by topic.',
      model: GPT,
      rounds: [
        [['tabs_list', {}, 'Listed 8 tabs', 2]],
        [
          ['tab_group', { tabs: [2, 3, 4], name: 'Iberia trip' }, 'Grouped 3 tabs as “Iberia trip”', 18],
          ['tab_group', { tabs: [5, 6, 7], name: 'Reading' }, 'Grouped 3 tabs as “Reading”', 12],
          ['tab_group', { tabs: [0, 1], name: 'TuffAgent' }, 'Grouped 2 tabs as “TuffAgent”', 11],
        ],
      ],
      answer: 'Done. All 8 tabs are in three groups: **TuffAgent** (the repo and its privacy policy), **Iberia trip** (Lisbon, Porto and Seville on Wikipedia) and **Reading** (Hacker News and two discussions).',
      meta: { steps: 4, ms: 5900, tokens: 9600, cost: 0.012 },
    },
    docs: {
      title: 'Turn my meeting notes into a proper doc: title, action items as a checklist, and a table of owners.',
      model: SONNET,
      rounds: [
        [['gdocs_read', {}, 'Read the document · 1 page, 31 paragraphs', 284]],
        [['gdocs_write', { at: 'start', replace: true, markdown: '…' }, 'Rewrote the document · 4 headings, 1 table', 1630]],
        [['gdocs_format', { match: 'Q4 launch sync', style: 'Title' }, 'Set “Q4 launch sync” to Title', 512]],
        [['gdocs_format', { match: 'Action items', list: 'checklist' }, 'Made 6 action items a checklist', 488]],
        [['gdocs_comment', { match: 'launch date', text: 'Still waiting on legal sign-off.' }, 'Commented on “launch date”', 702]],
        [['gdocs_read', {}, 'Checked the result · matches the plan', 241]],
      ],
      answer: 'The doc is cleaned up:\n\n- **Q4 launch sync** is the title, with sections for decisions, action items and open questions.\n- The 6 action items are a checklist, and a table below lists each owner and due date.\n- I left a comment on the launch date, since the notes say legal hasn’t signed off.',
      meta: { steps: 6, ms: 24800, tokens: 52600, cost: 0.072 },
    },
  };

  function chatRecord(id, key, ago, now) {
    const c = CHATS[key];
    const messages = convo(c.title, c.rounds, c.answer, c.meta, c.think);
    return {
      id, title: c.title, created: now - ago - c.meta.ms, updated: now - ago, model: c.model,
      steps: c.meta.steps, messages, log: [{ t: now - ago, type: 'end', ms: c.meta.ms, cost: c.meta.cost, tokens: c.meta.tokens }], packs: key === 'docs' ? ['gdocs'] : [],
    };
  }

  const H = 3600e3, D = 24 * H;
  const HISTORY = [
    [HN_PROMPT, SONNET, 0.2 * H, 5],
    ['Compare the three cities I have open: population, area and elevation, in a table.', SONNET, 1.4 * H, 7],
    ['Group my tabs by topic.', GPT, 3 * H, 4],
    ['Turn my meeting notes into a proper doc: title, action items as a checklist, and a table of owners.', SONNET, 1.1 * D, 6],
    ['Find the receipt for my March flight in my downloads and bookmark the airline’s refund page.', 'anthropic/claude-haiku-5.5', 1.3 * D, 9],
    ['Fill in the conference registration form with the details from my notes tab.', 'google/gemini-4-neon', 2.5 * D, 14],
    ['Summarize this page in a few bullet points.', 'anthropic/claude-haiku-5.5', 3.2 * D, 2],
    ['Find the article I read last week about heat pumps and save it to my Reading folder.', 'deepseek/deepseek-v4.1-flash', 4.1 * D, 6],
    ['Move every card in the “Review” column to “Done” and add a due date to each.', 'anthropic/claude-opus-5.5', 9 * D, 23],
    ['Open my three most recent GitHub notifications and tell me which need a reply.', 'x-ai/grok-4.7', 12 * D, 8],
  ];

  function base({ now, theme, model = SONNET, key = 'sk-or-v1-3f9a2c7e4b1d8a6f', current, history, look }) {
    const s = {
      settings: { apiKey: key, model, theme, reasoning: 'auto', fast: true, overlay: true, trusted: true, maxSteps: 100, unlimited: false,
        instructions: '', loader: 'line', recent: [SONNET, 'anthropic/claude-opus-5.5', GPT], v: 3, ...look },
      // v: 3 is the cache format the panel expects; anything else makes it refetch.
      modelCache: { at: now, v: 3, list: MODELS },
      chats: [],
    };
    if (current) {
      const rec = chatRecord('demo', current, 4 * 60e3, now);
      s['chat:demo'] = rec;
      s.currentChat = 'demo';
      s.chats.push({ id: rec.id, title: rec.title, created: rec.created, updated: rec.updated, model: rec.model, steps: rec.steps });
    }
    if (history) {
      HISTORY.forEach(([title, m, ago, steps], i) => {
        if (current && i === 0) return;
        s.chats.push({ id: 'h' + i, title, created: now - ago, updated: now - ago, model: m, steps });
      });
    }
    return s;
  }

  // Tab favicons: the sites' own, from where they serve them.
  const HN_TAB = { title: 'Hacker News', url: 'https://news.ycombinator.com/', favIconUrl: 'https://news.ycombinator.com/favicon.ico' };
  const WIKI_TAB = { title: 'Lisbon - Wikipedia', url: 'https://en.wikipedia.org/wiki/Lisbon', favIconUrl: 'https://en.wikipedia.org/static/favicon/wikipedia.ico' };
  const GH_TAB = { title: 'beckettclarke/TuffAgent', url: 'https://github.com/beckettclarke/TuffAgent', favIconUrl: 'https://github.githubassets.com/favicons/favicon.svg' };
  const OR_TAB = { title: 'Models | OpenRouter', url: 'https://openrouter.ai/models', favIconUrl: 'https://openrouter.ai/favicon.ico' };
  const PRIV_TAB = { title: 'TuffAgent/PRIVACY.md', url: 'https://github.com/beckettclarke/TuffAgent/blob/main/PRIVACY.md', favIconUrl: 'https://github.githubassets.com/favicons/favicon.svg' };
  const DOC_TAB = { title: 'Q4 launch sync - Google Docs', url: 'https://docs.google.com/document/d/demo/edit', favIconUrl: 'https://ssl.gstatic.com/docs/documents/images/kix-favicon-2023q4.ico' };

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const blur = () => document.activeElement?.blur?.();
  // Show a chat from its prompt rather than scrolled to the end.
  const top = async () => {
    blur();
    for (const el of document.querySelectorAll('*')) if (el.scrollTop > 0) el.scrollTop = 0;
  };

  // Puts a step in progress under the last reply, with the activity row and the run's totals so far.
  async function running({ name, args, label, time, tokens, cost }) {
    const { fa, toolIcon } = await import('/src/panel/icons.js');
    const { activity } = await import('/src/panel/activity.js');
    const ico = fa(toolIcon(name, args));
    const turn = $('#thread .turn:last-of-type') || $('.turn:last-of-type');
    const steps = turn.lastElementChild?.matches('.steps') ? turn.lastElementChild : turn.appendChild(Object.assign(document.createElement('div'), { className: 'steps' }));
    const s = steps.appendChild(document.createElement('div'));
    s.className = 'step running';
    s.style.animation = 'none';
    s.innerHTML = `<button type="button" class="step-head" aria-expanded="false"><span class="sicon">${ico}</span><span class="slabel">${label}</span><span class="stime"></span><span class="sstate"><i class="ring"></i></span></button><div class="step-body"><div></div></div>`;
    document.body.classList.add('running');
    activity.set('act', label, ico);
    await wait(450);
    $('#totals').hidden = false;
    $('#totTime').textContent = time;
    $('#totTok').textContent = tokens;
    $('#totCost').textContent = cost;
    $('#sendBtn').disabled = false;
    // Reduced motion leaves the phase timer at 0.0s; give it a believable reading.
    $('#actTime').textContent = '0.4s';
    blur();
  }

  // A run that hasn't finished: the steps so far, without the finished run's summary.
  const midRun = (now, theme, current) => {
    const s = base({ now, theme, current });
    s['chat:demo'].log = [];
    return s;
  };
  const MAIL_TAB = { title: 'Friday’s meeting - Gmail', url: 'https://mail.google.com/mail/u/0/#inbox', favIconUrl: 'https://ssl.gstatic.com/ui/v1/icons/mail/rfr/gmail.ico' };
  // A theme with a background, on the new chat screen. render.mjs serves the site's copies of the pictures.
  const themed = (tone, photo, lo, hi) => ({
    tab: WIKI_TAB,
    storage: (now, theme) => base({ now, theme, look: { v: 5, tone, wall: { url: `https://images.unsplash.com/${photo}`, lo, hi } } }),
    after: blur,
  });

  globalThis.__TUFF_SCENES = {
    cities: {
      tab: WIKI_TAB,
      storage: (now, theme) => midRun(now, theme, 'cities'),
      async after() { await running({ name: 'read_page', args: {}, label: 'Reading page', time: '7s', tokens: '21.3k', cost: '$0.026' }); },
    },
    // The approval card as askApproval() and Turn.ask() in sidepanel.js draw it.
    approve: {
      tab: MAIL_TAB,
      storage: (now, theme) => midRun(now, theme, 'reply'),
      async after() {
        const { fa } = await import('/src/panel/icons.js');
        await running({ name: 'click', args: { target: 'Send' }, label: 'Clicking “Send”', time: '12s', tokens: '24.8k', cost: '$0.029' });
        const slot = $('#dockCard');
        slot.innerHTML = `<div class="dock-card dk-question" role="alertdialog"><div class="dk-head">${fa('hand')}<b>Approve this action?</b></div>
          <div class="dk-body"><span>Click “Send”?</span><small>on mail.google.com</small></div>
          <div class="ap-acts"><button type="button" class="btn sm ghost">Deny</button><button type="button" class="btn sm ap-ok">Approve</button></div></div>`;
        slot.hidden = false;
        $('#composer').classList.add('asking');
        blur();
      },
    },
    // lo and hi are what greyRange() in looks.js measures on each picture, so they are dimmed as in the panel.
    forest: themed('forest', 'photo-1531156992292-d36397ee9184', 19, 125),
    midnight: themed('midnight', 'photo-1620245605605-8ab2cdd2ba91', 55, 218),
    plum: themed('plum', 'photo-1663517768994-a65e6ab3a40a', 0, 17),
    // The agent mid-task on Hacker News: two steps done, a click running,
    // matching the frame, pill and cursor in captures/hn-live.png.
    live: {
      tab: HN_TAB,
      storage: (now, theme) => {
        const s = base({ now, theme, current: 'shop' });
        const c = s['chat:demo'];
        c.messages = c.messages.slice(0, 1 + 2 * 2); // prompt + the first two rounds
        c.messages.push({ role: 'assistant', content: '', _think: { text: 'Sort by comments and open the top three.', ms: 640 } });
        c.log = [];
        return s;
      },
      async after() {
        await running({ name: 'click', args: { target: 'x' }, label: `Clicking “${HN[0]?.commentsText}”`, time: '9s', tokens: '18.7k', cost: '$0.024' });
      },
    },
    shop: { tab: HN_TAB, storage: (now, theme) => base({ now, theme, current: 'shop' }), after: top },
    rentals: { tab: WIKI_TAB, storage: (now, theme) => base({ now, theme, current: 'rentals' }), after: blur },
    tabs: { tab: GH_TAB, storage: (now, theme) => base({ now, theme, current: 'tabs', model: GPT }), after: blur },
    docs: { tab: DOC_TAB, storage: (now, theme) => base({ now, theme, current: 'docs' }), after: blur },
    picker: {
      tab: OR_TAB,
      storage: (now, theme) => base({ now, theme, current: 'rentals' }),
      async after() { $('#modelBtn').click(); await wait(120); blur(); },
    },
    settings: {
      tab: PRIV_TAB,
      storage: (now, theme) => base({ now, theme, current: 'rentals', history: true }),
      async after() { $('#settingsBtn').click(); await wait(120); blur(); },
    },
    history: {
      tab: WIKI_TAB,
      storage: (now, theme) => base({ now, theme, current: 'shop', history: true }),
      async after() { $('#historyBtn').click(); await wait(120); blur(); },
    },
    empty: { tab: { title: 'New Tab', url: 'chrome://newtab' }, storage: (now, theme) => base({ now, theme }), after: blur },
    onboard: { tab: { title: 'New Tab', url: 'chrome://newtab' }, storage: (now, theme) => base({ now, theme, key: '' }), after: blur },
  };
})();
