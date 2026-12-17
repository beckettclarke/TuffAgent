// Checks for waiting on text that is still arriving (wait stable:true) and for
// reading what arrived since the last action, against stream.html. Open it and
// run `await runStreamChecks()` in the console, or node scripts/run-browser-checks.mjs
// --only stream. Timings are loose on purpose: the suite runs on busy machines,
// so each check leans on what the page says happened, not on how long it took.
window.runStreamChecks = async () => {
  const T = window.__tuff;
  const out = [];
  const check = async (name, fn) => {
    try {
      const r = await fn();
      out.push({ name, pass: r === true || r?.pass === true, detail: r === true ? '' : r?.detail ?? String(r) });
    } catch (e) { out.push({ name, pass: false, detail: 'threw: ' + e.message }); }
  };
  const fail = (detail) => ({ pass: false, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const words = (n, tag = 'w') => Array.from({ length: n }, (_, i) => `${tag}${i + 1}`);
  const untilDone = async () => { while (!window.streamDone) await sleep(30); };

  // Before any action on this page: the wait itself is the start of the record.
  await check('stable: with no action before it, the wait is where the record starts', async () => {
    const run = window.streamReply({ prompt: 'first', words: [...words(10, 'a'), 'ALPHA-END'], think: 50, gap: 30 });
    const r = await T.waitFor({ stable: true, quiet: 600, timeout: 15000 });
    await run;
    const a = T.arrived();
    if (!r.ok || !r.moved || r.from !== 'wait') return fail(r);
    return /^Arrived during this wait/.test(a.text) && a.text.includes('ALPHA-END') || fail(a.text);
  });

  await check('stable: a streamed reply is waited out, pause and all, and comes back whole', async () => {
    window.resetStream(); T.begin();
    // 30 words at 40 ms with a 500 ms silence in the middle; quiet is 900 ms.
    const run = window.streamReply({ prompt: 'What is the code?', words: [...words(29, 'b'), 'BRAVO-END'], think: 150, gap: 40, pauseAt: 15, pause: 500 });
    const r = await T.waitFor({ stable: true, quiet: 900, timeout: 20000 });
    const doneAtReturn = window.streamDone;
    await run;
    const a = T.arrived();
    if (!r.ok || !r.moved) return fail(r);
    if (!doneAtReturn) return fail('returned while words were still arriving (the pause ended the wait)');
    if (r.from !== 'action') return fail(r);
    for (const part of ['What is the code?', 'b1 b2 b3', 'b16', 'BRAVO-END']) if (!a.text.includes(part)) return fail(`missing ${part} in:\n${a.text}`);
    return /^Arrived since your last action on this page \(2 blocks, in page order\):\nWhat is the code\?\n---\nb1 b2/.test(a.text) || fail(a.text);
  });

  await check('stable: a reply that began before the wait was called still comes back from its first word', async () => {
    window.resetStream(); T.begin();
    const run = window.streamReply({ prompt: 'q', words: [...words(40, 'c'), 'CHARLIE-END'], think: 20, gap: 30 });
    await sleep(500);                       // the model's round between the action and the wait
    if (window.streamDone) return fail('the fixture finished too early to test this');
    const r = await T.waitFor({ stable: true, quiet: 700, timeout: 20000 });
    await run;
    const a = T.arrived();
    return (r.ok && a.text.includes('c1 c2 c3') && a.text.includes('CHARLIE-END')) || fail(a.text);
  });

  await check('stable: a reply that had already finished is returned at once, and the clock does not hold the wait', async () => {
    window.resetStream(); T.begin();
    await window.streamReply({ prompt: 'q', words: [...words(8, 'd'), 'DELTA-END'], think: 10, gap: 10 });
    const t0 = performance.now();
    const r = await T.waitFor({ stable: true, quiet: 500, timeout: 8000 });
    const took = performance.now() - t0;
    const a = T.arrived();
    if (!r.ok || r.moved) return fail({ ...r, why: 'the ticking clock counted as text arriving' });
    if (took > 4000) return fail(`took ${Math.round(took)} ms`);
    return a.text.includes('d1 d2') && a.text.includes('DELTA-END') || fail(a.text);
  });

  await check('stable: text that keeps arriving past the timeout is reported as still arriving', async () => {
    window.resetStream(); T.begin();
    const run = window.streamReply({ prompt: 'q', words: words(200, 'e'), think: 10, gap: 25 });
    const r = await T.waitFor({ stable: true, quiet: 600, timeout: 700 });
    const early = !window.streamDone;
    await run;
    return (!r.ok && r.moved && early) || fail(r);
  });

  await check('stable: a page that says it is busy is reported so (aria-busy, a Stop control), and not once it is done', async () => {
    window.resetStream(); T.begin();
    // A long think before the first word: the text is as still as a finished page's.
    let run = window.streamReply({ prompt: 'q', words: ['FOX-END'], think: 1500, gap: 0, busy: 'aria' });
    let r = await T.waitFor({ stable: true, quiet: 300, timeout: 8000 });
    if (!r.ok || r.busy !== 'part of it is marked busy') return fail(r);
    await run;
    run = window.streamReply({ prompt: 'q2', words: ['GOLF-END'], think: 1500, gap: 0, busy: 'stop' });
    await sleep(50);
    r = await T.waitFor({ stable: true, quiet: 300, timeout: 8000 });
    if (!r.ok || r.busy !== 'a "Stop response" control is showing') return fail(r);
    await run;
    r = await T.waitFor({ stable: true, quiet: 300, timeout: 8000 });
    return r.busy === '' || fail(r);
  });

  await check('arrived: a container that was empty when it appeared and filled later is one block, every paragraph of it', async () => {
    window.resetStream(); T.begin();
    await window.streamInto({ words: [...words(149, 'l'), 'LIMA-END'], mode: 'late', gap: 2 });   // 15 paragraphs
    await sleep(600);                                         // let the 250 ms clock tick twice so it is recognised as a ticker
    const a = T.arrived();
    return a.blocks === 1 && a.text.includes('l1 l2 l3') && a.text.includes('l75') && a.text.includes('LIMA-END') && !a.text.includes('left out') || fail(`${a.blocks} blocks\n${a.text.slice(0, 500)}`);
  });

  await check('arrived: a message node swapped for a new one on every word is still followed to its last word', async () => {
    window.resetStream(); T.begin();
    await window.streamInto({ words: [...words(699, 'm'), 'MIKE-END'], mode: 'swap', gap: 0 });   // 700 nodes come and go
    await sleep(600);                                         // let the 250 ms clock tick twice so it is recognised as a ticker
    const a = T.arrived({ max: 3000 });
    return a.blocks === 1 && !a.full && a.text.includes('m1 m2 m3') && a.text.includes('MIKE-END') || fail(`${a.blocks} blocks, full=${a.full}\n${a.text.slice(0, 300)}`);
  });

  await check('arrived: something taken off the page is not something that arrived', async () => {
    window.resetStream();
    const list = document.getElementById('list');
    for (const t of ['old row one', 'old row two', 'Loading…']) { const p = document.createElement('p'); p.textContent = t; list.appendChild(p); }
    T.begin();
    list.lastChild.remove();                              // the spinner goes; nothing new came
    await sleep(900);
    const a = T.arrived();
    return a.blocks === 0 || fail(a.text);
  });

  await check('arrived: nothing new says so', async () => {
    window.resetStream(); T.begin();
    await sleep(900);                       // the clock ticks three times; that is not news
    const a = T.arrived();
    return a.blocks === 0 && a.text === 'Nothing new has appeared since your last action on this page.' || fail(a.text);
  });

  await check('arrived: a status rewritten once is news, the same text put back is not', async () => {
    window.resetStream();
    const feed = document.getElementById('feed');
    feed.textContent = 'Processing';
    T.begin();
    document.getElementById('send').textContent = 'Send';     // a re-render with the same label
    await sleep(30);
    feed.textContent = 'Complete!!';                          // same length, different words
    await sleep(900);                                         // as long as the shortest wait: the clock has ticked again by now
    const a = T.arrived();
    return a.text === 'Arrived since your last action on this page:\nComplete!!' || fail(a.text);
  });

  await check('arrived: lines appended to a log that was already there', async () => {
    window.resetStream(); T.begin();
    const feed = document.getElementById('feed');
    for (const l of ['step 1 ok', 'step 2 ok', 'HOTEL-END']) { feed.appendChild(document.createTextNode(l + '\n')); await sleep(20); }
    const a = T.arrived();
    return a.text.includes('step 1 ok') && a.text.includes('HOTEL-END') || fail(a.text);
  });

  await check('arrived: a long reply keeps its start and its end inside the budget', async () => {
    window.resetStream(); T.begin();
    await window.streamReply({ prompt: 'q', words: ['INDIA-START', ...words(2500, 'word'), 'INDIA-END'], think: 0, gap: 0 });
    const a = T.arrived({ max: 2000 });
    if (a.text.length > 2600) return fail(`${a.text.length} characters`);
    return a.text.includes('INDIA-START') && a.text.includes('INDIA-END') && /characters left out here; get_text has all of it/.test(a.text) || fail(a.text.slice(0, 400));
  });

  await check('arrived: hundreds of rows added to one list fold into the list', async () => {
    window.resetStream(); T.begin();
    const list = document.getElementById('list');
    for (let i = 1; i <= 500; i++) { const p = document.createElement('p'); p.textContent = `row ${i}`; list.appendChild(p); if (i % 100 === 0) await sleep(0); }
    await sleep(50);
    const a = T.arrived({ max: 1500 });
    return a.blocks <= 3 && !a.full && a.text.includes('row 1\n') && a.text.includes('row 500') || fail(`${a.blocks} blocks, full=${a.full}\n${a.text.slice(0, 300)}`);
  });

  await check('arrived: what the agent itself typed into the focused field is not news', async () => {
    window.resetStream();
    const box = document.getElementById('composer');
    box.focus(); T.begin();
    document.execCommand('insertText', false, 'JULIET my own question');
    await window.streamReply({ prompt: 'JULIET my own question', words: ['KILO-END'], think: 10, gap: 0 });
    const a = T.arrived();
    box.textContent = ''; box.blur();
    // The page's own copy of the question (its bubble) is there once; the field is not.
    return a.text.includes('KILO-END') && a.text.split('JULIET').length === 2 || fail(a.text);
  });

  await check('arrived: a reply streamed inside a component (shadow root) is followed too', async () => {
    window.resetStream();
    const host = document.createElement('div');
    document.getElementById('list').appendChild(host);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<p>(empty)</p>';
    await sleep(30);
    T.begin();
    const p = document.createElement('p');
    root.appendChild(p);
    for (const w of ['LIMA-START', 'more', 'LIMA-END']) { p.append(w + ' '); await sleep(20); }
    const a = T.arrived();
    return a.text.includes('LIMA-START') && a.text.includes('LIMA-END') || fail(a.text);
  });

  await check('idle and text waits are as they were', async () => {
    const idle = await T.waitFor({ idle: true, timeout: 1500 });
    const found = await T.waitFor({ text: 'Job log', timeout: 500 });
    return idle === 'Page DOM is idle' && /^Found "Job log"/.test(found) || fail({ idle, found });
  });

  return out.sort((a, b) => a.pass - b.pass);
};
