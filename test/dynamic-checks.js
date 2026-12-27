// Checks for reading and targeting on the page structures real web apps use,
// against dynamic.html. Each one drives the page runtime the way the model
// does (read, take a ref or a label, act) and then asserts what the page says
// really happened (DYN.state), not what the engine reported.
// Open dynamic.html and run `await runDynamicChecks()`; `runDynamicChecks('shadow')`
// runs only the checks whose name contains that text.
window.runDynamicChecks = async (only = '') => {
  const T = window.__tuff, D = window.DYN;
  const out = [];
  const wanted = (name) => !only || name.toLowerCase().includes(String(only).toLowerCase());
  const check = async (name, fn) => {
    if (!wanted(name)) return;
    try {
      const r = await fn();
      out.push({ name, pass: r === true || r?.pass === true, detail: r === true ? '' : r?.detail ?? String(r) });
    } catch (e) { out.push({ name, pass: false, detail: 'threw: ' + e.message }); }
  };
  // A group of checks on one mounted scene; skipped whole when none is wanted.
  const scene = async (name, names, opts, fn) => {
    if (typeof opts === 'function') { fn = opts; opts = undefined; }
    const o = String(only).toLowerCase();
    if (only && !names.some((n) => n.toLowerCase().includes(o) || o.includes(n.toLowerCase()))) return;
    const s = D.mount(name, opts);
    try { await fn(s); } catch (e) { out.push({ name: `${name}: scene`, pass: false, detail: 'threw: ' + (e.stack || e.message) }); }
    finally { D.clear(); }
  };
  const fail = (detail) => ({ pass: false, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  const has = (s, ...parts) => {
    const miss = parts.filter((p) => !String(s).includes(p));
    return miss.length ? fail(`missing ${JSON.stringify(miss)} in:\n${String(s).slice(0, 1800)}`) : true;
  };
  const lacks = (s, ...parts) => {
    const hit = parts.filter((p) => String(s).includes(p));
    return hit.length ? fail(`should not contain ${JSON.stringify(hit)}:\n${String(s).slice(0, 1800)}`) : true;
  };
  const all = (...rs) => rs.find((r) => r !== true) || true;
  const eq = (got, want) => (JSON.stringify(got) === JSON.stringify(want) ? true : fail(`got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const snap = (o) => T.snapshot({ mode: 'all', maxChars: 60000, ...o });
  const lines = (s) => String(s).split('\n');
  // The ref of the first control whose line says `label`.
  const ref = (s, label, role = '') => String(s).match(new RegExp(`\\[(e\\d+)\\] ${role ? esc(role) + ' ' : '[^"\\n]*'}"${esc(label)}[^"\\n]*"`))?.[1];
  const refExact = (s, label) => String(s).match(new RegExp(`\\[(e\\d+)\\] [^"\\n]*"${esc(label)}"`))?.[1];
  // The ref of the control named `label` within a few lines after the line that says `anchor`.
  const refAfter = (s, anchor, label, span = 4) => {
    const ls = lines(s), re = new RegExp(`\\[(e\\d+)\\] [^"\\n]*"${esc(label)}`);
    for (let i = 0; i < ls.length; i++) {
      if (!ls[i].includes(anchor)) continue;
      for (let j = i; j < Math.min(ls.length, i + span + 1); j++) { const m = ls[j].match(re); if (m) return m[1]; }
    }
    return undefined;
  };
  // The text of a result, whichever shape the call returns.
  const txt = (r) => (typeof r === 'string' ? r : r?.text ?? String(r));
  const throws = async (fn) => { try { return { ok: false, v: await fn() }; } catch (e) { return { ok: true, msg: e.message }; } };
  // Where a trusted click at the point the runtime computed would land.
  const hitAt = (p) => { let el = document.elementFromPoint(p.x, p.y); while (el?.shadowRoot) { const i = el.shadowRoot.elementFromPoint(p.x, p.y); if (!i || i === el) break; el = i; } return el; };
  const $ = (q) => document.querySelector(q);

  // ── Shadow DOM ──
  await scene('shadow', ['shadow:'], async (st) => {
    const s = await snap();
    await check('shadow: a slotted label names the component button, once', () => {
      const mine = lines(s).filter((l) => l.includes('Save account'));
      if (mine.length !== 1 || !/\] button "Save account"/.test(mine[0])) return fail(`lines: ${JSON.stringify(mine)}\n${s}`);
      return lines(s).some((l) => /\] button$/.test(l.trim())) ? fail('a nameless button is listed:\n' + s) : true;
    });
    await check('shadow: reading order follows the rendered page (title, body, then its button)', () => {
      const at = (t, from = 0) => s.indexOf(t, from);
      const pro = at('Pro plan'), price = at('$29 per month'), buy1 = at('"Buy now"'), team = at('Team plan'), buy2 = at('"Buy now"', buy1 + 1);
      return (pro >= 0 && pro < price && price < buy1 && buy1 < team && team < buy2) || fail(`order pro=${pro} price=${price} buy1=${buy1} team=${team} buy2=${buy2}\n${s}`);
    });
    await check('shadow: click by label reaches the button inside the component', async () => {
      await T.click({ target: 'Save account' });
      return eq(st.saved, 1);
    });
    await check('shadow: near picks the button in the right card across shadow boundaries', async () => {
      await T.click({ target: 'Buy now', near: 'Team plan' });
      return eq(st.bought, ['team']);
    });
    await check('shadow: a ref read next to a card title acts on that card', async () => {
      st.bought.length = 0;
      const r = refAfter(s, 'Pro plan', 'Buy now', 6);
      if (!r) return fail('no Buy now ref after "Pro plan":\n' + s);
      await T.click({ ref: r });
      return eq(st.bought, ['pro']);
    });
    await check('shadow: a link inside a component, picked with near', async () => {
      await T.click({ target: 'Details', near: 'Pro plan' });
      return eq(st.details, ['pro']);
    });
    await check('shadow: fields labelled inside their shadow root (for, aria-labelledby, wrapping label, aria-label)', async () => {
      const named = has(s, 'textbox "Work email"', 'textbox "Phone number"', 'textbox "Company"', 'textbox "Promo code"');
      if (named !== true) return named;
      await T.type({ target: 'Work email', text: 'ada@northwind.example' });
      await T.type({ target: 'Phone number', text: '555 0100' });
      await T.type({ target: 'Company', text: 'Northwind' });
      await T.type({ target: 'Promo code', text: 'SPRING' });
      return eq(st.fields(), ['ada@northwind.example', '555 0100', 'Northwind', 'SPRING']);
    });
    await check('shadow: a form-associated toggle is listed with its label and shows its state', async () => {
      const before = lines(s).find((l) => l.includes('Product newsletter')) || '';
      if (!/^\[e\d+\] /.test(before) || / checked/.test(before)) return fail(`before: ${before}`);
      const r = await T.click({ target: 'Product newsletter' });
      if (!$('#news').hasAttribute('checked')) return fail('not toggled: ' + r);
      const after = lines(await snap()).find((l) => l.includes('Product newsletter')) || '';
      return / checked/.test(after) || fail(`after: ${after}`);
    });
    await check('shadow: a closed root says its contents are hidden instead of listing nothing', () => {
      const l = lines(s).find((x) => /x-closed/.test(x)) || '';
      return /closed/.test(l) && /^\[e\d+\]/.test(l) || fail(`no honest line for the closed component:\n${s}`);
    });
    await check('shadow: a closed root is read and clicked through the extension API when there is one', async () => {
      // Stand-in for chrome.dom.openOrClosedShadowRoot (content scripts have it; a page does not).
      const had = window.chrome;
      window.chrome = { ...(had || {}), dom: { openOrClosedShadowRoot: (el) => el.shadowRoot || st.closedRoot(el) } };
      try {
        const s2 = await snap();
        const ok = has(s2, 'Vault balance: $1,204.50', 'button "Withdraw funds"');
        if (ok !== true) return ok;
        const p = await T.point({ target: 'Withdraw funds' });
        T.changes();
        await T.click({ target: 'Withdraw funds' });
        return st.withdrawn === 1 && Number.isFinite(p.x) ? has(T.text(), 'Vault balance') : fail(`withdrawn=${st.withdrawn}`);
      } finally { window.chrome = had; }
    });
    await check('shadow: a dialog inside a shadow root is announced, and its heading counts as a page change', async () => {
      const r = txt(await T.click({ target: 'Review plan' }));
      const s2 = await snap({ maxChars: 900 });
      const ok = all(has(r, 'Confirm purchase'), has(s2, 'A dialog is open', 'Confirm purchase'));
      await T.click({ target: 'Confirm purchase' });
      return ok === true ? eq(st.confirmed, 1) : ok;
    });
  });

  // ── Virtualized lists ──
  await scene('vrecycle', ['virtual (slow list):'], async () => {
    await check('virtual (slow list): a search that runs out of time says how far it got, not that the text isn’t there', async () => {
      document.querySelector('#inv').addEventListener('scroll', () => { for (const t = performance.now(); performance.now() - t < 150;); });
      const r = txt(await T.scroll({ find: 'INV-4900' }));
      return all(has(r, 'Ran out of time', 'only the first'), lacks(r, 'did not find'));
    });
  });
  for (const [sceneName, label] of [['vkeyed', 'keyed rows'], ['vrecycle', 'recycled rows']]) {
    await scene(sceneName, [`virtual (${label}):`], async (st) => {
      const s = await snap();
      const listRef = refExact(s, 'Invoices');
      const oldRef = refAfter(s, 'INV-3002', 'Approve');
      await check(`virtual (${label}): scroll text finds a far row, and its button acts on that row`, async () => {
        if (!listRef) return fail('no ref for the list:\n' + s);
        const r = txt(await T.scroll({ ref: listRef, find: 'INV-4500' }));
        if (!/^Found/.test(r)) return fail(r);
        const b = refAfter(r, 'INV-4500', 'Approve');
        if (!b) return fail('no Approve ref on the INV-4500 row:\n' + r);
        await T.click({ ref: b });
        return eq(st.approved, ['INV-4500']);
      });
      await check(`virtual (${label}): a ref read before the scroll never acts on another row`, async () => {
        st.approved.length = 0;
        if (!oldRef) return fail('no ref for INV-3002:\n' + s);
        const r = await throws(() => T.click({ ref: oldRef }));
        if (st.approved.length && st.approved[0] !== 'INV-3002') return fail(`approved ${st.approved[0]} with the ref read for INV-3002: ${JSON.stringify(r)}`);
        return r.ok ? has(r.msg, oldRef) : eq(st.approved, ['INV-3002']);
      });
      await check(`virtual (${label}): scrolling back, the same row can be approved by label`, async () => {
        st.approved.length = 0;
        await T.scroll({ ref: listRef, find: 'INV-3002' });
        await T.click({ target: 'Approve', near: 'INV-3002' });
        return eq(st.approved, ['INV-3002']);
      });
    });
  }
  await scene('vwindow', ['virtual (window):'], async (st) => {
    await check('virtual (window): scroll text finds a row in the middle', async () => {
      const r = txt(await T.scroll({ find: 'INV-3200' }));
      if (!/^Found/.test(r)) return fail(r);
      await T.click({ ref: refAfter(r, 'INV-3200', 'Approve') });
      return eq(st.approved, ['INV-3200']);
    });
    await check('virtual (window): scroll text finds a row in the last screenful', async () => {
      st.approved.length = 0;
      scrollTo(0, 0); await sleep(60);
      const r = txt(await T.scroll({ find: 'INV-3399' }));
      if (!/^Found/.test(r)) return fail(r);
      await T.click({ ref: refAfter(r, 'INV-3399', 'Approve') });
      return eq(st.approved, ['INV-3399']);
    });
  });
  await scene('vgrid', ['virtual grid:'], async (st) => {
    const s = await snap();
    await check('virtual grid: rows read as rows', () => has(s, `| ACC-100 | ${st.cell(0, 1)} | ${st.cell(0, 2)} |`, '| Account | Metric 1 |'));
    await check('virtual grid: a column far to the right is found by scroll text', async () => {
      const g = refExact(s, 'Metrics');
      const r = txt(await T.scroll({ ref: g, find: 'Net revenue' }));
      return /^Found/.test(r) && $('#grid').scrollLeft > 1000 ? has(r, 'Net revenue') : fail(`scrollLeft=${$('#grid').scrollLeft}\n${r}`);
    });
    await check('virtual grid: a row far down is found by scroll text', async () => {
      const g = refExact(await snap(), 'Metrics');
      const r = txt(await T.scroll({ ref: g, find: 'ACC-380' }));
      return /^Found/.test(r) ? has(r, 'ACC-380') : fail(r);
    });
  });
  await scene('feed', ['infinite feed: scroll text'], async (st) => {
    await check('infinite feed: scroll text keeps going while more posts load', async () => {
      const r = txt(await T.scroll({ find: 'churn fell' }));
      return /^Found/.test(r) ? has(r, 'Post #87') : fail(`loaded ${st.loaded} posts in ${st.loads} loads\n${r.slice(0, 400)}`);
    });
  });
  await scene('feed', ['infinite feed: scrolling to the bottom'], async (st) => {
    await check('infinite feed: scrolling to the bottom returns the posts that load, not a spinner', async () => {
      const r = txt(await T.scroll({ direction: 'bottom' }));
      return st.loaded >= 40 ? all(has(r, 'Post #21'), lacks(r, '(at bottom)')) : fail(`loaded ${st.loaded}\n${r.slice(0, 600)}`);
    });
  });
  await scene('feed', ['infinite feed: text that is not there'], { total: 60 }, async (st) => {
    await check('infinite feed: text that is not there ends with an honest miss once the feed is exhausted', async () => {
      const t0 = performance.now();
      const r = txt(await T.scroll({ find: 'no such post anywhere' }));
      return /did not find/.test(r) && st.loaded === 60 ? true : fail(`loaded ${st.loaded} in ${Math.round(performance.now() - t0)}ms\n${r.slice(0, 300)}`);
    });
  });
  await scene('loadmore', ['load more:'], async (st) => {
    await check('load more: a miss names the button that loads the rest', async () => {
      const r = txt(await T.scroll({ find: 'API key rotated' }));
      return /did not find/.test(r) ? has(r, 'Load more') : fail(r);
    });
  });
  await scene('lazy', ['lazy sections:'], async (st) => {
    await check('lazy sections: scroll text reaches a section that renders only when near', async () => {
      const r = txt(await T.scroll({ find: 'Export CSV' }));
      if (!/^Found/.test(r)) return fail(`rendered: ${st.rendered}\n${r.slice(0, 400)}`);
      await T.click({ target: 'Export CSV' });
      return eq(st.exported, 1);
    });
    await check('lazy sections: text in the last section, which renders after the bottom is reached', async () => {
      scrollTo(0, 0); await sleep(50);
      const r = txt(await T.scroll({ find: 'Retention window' }));
      return /^Found/.test(r) ? has(r, 'Retention window: 45 days') : fail(`rendered: ${st.rendered}\n${r.slice(0, 400)}`);
    });
  });
  await scene('skeleton', ['skeleton: a read'], async (st) => {
    await check('skeleton: a read waits for a busy region to fill', async () => {
      const s = await T.snapshot({ mode: 'all', wait: true });
      return has(s, 'Order 7781: 3 items, awaiting pickup', 'button "Refresh orders"');
    });
  });
  await scene('skeleton', ['skeleton: a region still loading'], { latency: 60000 }, async (st) => {
    await check('skeleton: a region still loading after the wait is reported as loading, not as empty', async () => {
      const t0 = performance.now();
      const s = await T.snapshot({ mode: 'all', wait: true });
      const ms = performance.now() - t0;
      return ms < 4500 && /loading/i.test(lines(s).slice(0, 6).join('\n')) || fail(`${Math.round(ms)}ms\n${s}`);
    });
    await check('skeleton: a second read does not pay the wait again', async () => {
      const t0 = performance.now();
      await T.snapshot({ mode: 'all', wait: true });
      const ms = performance.now() - t0;
      return ms < 900 || fail(`${Math.round(ms)}ms`);
    });
  });

  // ── Layout traps ──
  await scene('sticky', ['sticky:'], async (st) => {
    const btn = () => [...document.querySelectorAll('#scene button')].find((b) => b.dataset.n === 'Usage reports');
    await check('sticky: a target left under the sticky header is clicked, not the header', async () => {
      scrollTo(0, btn().getBoundingClientRect().top + scrollY - 20);
      await sleep(30);
      const r = txt(await T.click({ target: 'Enable usage reports' }));
      return all(eq(st.on, ['Usage reports']), lacks(r, 'covered'));
    });
    await check('sticky: the point for a trusted click is on the target under a fixed footer bar', async () => {
      const b = [...document.querySelectorAll('#scene button')].find((x) => x.dataset.n === 'Dark theme');
      scrollTo(0, b.getBoundingClientRect().top + scrollY - (innerHeight - 30));
      await sleep(30);
      const p = await T.point({ target: 'Enable dark theme' });
      T.changes();
      return (!p.covered && hitAt(p) === b) || fail(JSON.stringify(p));
    });
  });
  await scene('carousel', ['carousel:'], async (st) => {
    const s = await snap();
    await check('carousel: a slide clipped by its scroller is not listed as on screen', () => {
      const l = lines(s).find((x) => x.includes('"Choose Student"')) || '';
      return / ·off/.test(l) || fail(`line: ${l}`);
    });
    await check('carousel: a clipped slide is scrolled in and clicked (scroll-snap)', async () => {
      await T.click({ ref: ref(s, 'Choose Student') });
      return eq(st.chosen, ['s:Student']);
    });
    await check('carousel: the point for a trusted click on a far slide is on that slide', async () => {
      const p = await T.point({ target: 'Choose Lifetime' });
      T.changes();
      return hitAt(p)?.dataset?.p === 's:Lifetime' && !p.covered || fail(JSON.stringify(p));
    });
    await check('carousel: a slide outside a transform track', async () => {
      st.chosen.length = 0;
      await T.click({ target: 'Add Business pack' });
      return eq(st.chosen, ['t:Business']);
    });
  });
  await scene('nested', ['nested scrollers:'], async (st) => {
    const s = await snap();
    await check('nested scrollers: a row deep in the inner list is clicked by label', async () => {
      await T.click({ target: 'Archive entry 45' });
      return eq(st.archived, [45]);
    });
    await check('nested scrollers: the point for a trusted click is on the row', async () => {
      const p = await T.point({ target: 'Archive entry 12' });
      T.changes();
      return hitAt(p)?.dataset?.i === '12' && !p.covered || fail(JSON.stringify(p));
    });
    await check('nested scrollers: scroll text inside the named list', async () => {
      const r = txt(await T.scroll({ ref: ref(s, 'Archive candidates'), find: 'Thread 58' }));
      return /^Found/.test(r) && $('#inner').scrollTop > 1000 || fail(`inner.scrollTop=${$('#inner').scrollTop}\n${r.slice(0, 300)}`);
    });
    await check('nested scrollers: a control below the inner list, in the outer one', async () => {
      await T.click({ target: 'Empty trash folder' });
      return st.emptied === true || fail('not clicked');
    });
  });
  await scene('portal', ['portal:'], async (st) => {
    await check('portal: the menu a click opens at the end of <body> comes back with the click, and its item acts on that row', async () => {
      const r = txt(await T.click({ target: 'Row actions', near: 'Roadmap.pdf' }));
      const item = ref(r, 'Duplicate', 'menuitem');
      if (!item) return fail(r);
      await T.click({ ref: item });
      return eq(st.actions, ['Duplicate:Roadmap.pdf']);
    });
    await check('portal: a label that also appears in page prose picks the menu item', async () => {
      st.actions.length = 0;
      await T.click({ target: 'Row actions', near: 'Budget.xlsx' });
      await T.click({ target: 'Duplicate' });
      return eq(st.actions, ['Duplicate:Budget.xlsx']);
    });
  });
  await scene('modal', ['modal:'], async (st) => {
    await check('modal: the snapshot leads with the dialog and marks the page behind as blocked', async () => {
      await T.click({ target: 'Invite members' });
      const s = await snap();
      const l = lines(s).find((x) => x.includes('Delete workspace')) || '';
      return all(has(s, 'A dialog is open', 'textbox "Message"'), !l || /inert/.test(l) || fail(`background control listed as usable: ${l}`));
    });
    await check('modal: a control behind an inert page is not clicked', async () => {
      const r = await throws(() => T.click({ target: 'Delete workspace' }));
      const p = await throws(() => T.point({ target: 'Delete workspace' }));
      T.changes();
      return st.deleted === false && r.ok && p.ok ? has(r.msg, 'inert') : fail(`deleted=${st.deleted} ${JSON.stringify(r)} ${JSON.stringify(p)}`);
    });
    await check('modal: a direction scroll moves the dialog list, not the locked page', async () => {
      const r = txt(await T.scroll({ direction: 'down' }));
      return $('#mbody').scrollTop > 0 && scrollY === 0 || fail(`mbody=${$('#mbody')?.scrollTop} page=${scrollY}\n${r.slice(0, 200)}`);
    });
    await check('modal: fill and send from inside the dialog', async () => {
      await T.click({ target: 'Member 27' });
      await T.type({ target: 'Message', text: 'Welcome aboard' });
      await T.click({ target: 'Send invites' });
      return eq(st.sent, { msg: 'Welcome aboard', who: ['Member 27'] });
    });
  });
  await scene('hidden', ['hidden:', 'display contents:', 'generated content:', 'zero-size inputs:', 'transform and zoom:'], async (st) => {
    const s = await snap();
    await check('hidden: things a user cannot see are not listed (visibility, content-visibility, opacity, closed details)', () =>
      lacks(s, 'Ghost', 'Skipped', 'Transparent', '9945'));
    await check('hidden: get_text on a page with web components leaves out what is not rendered', () =>
      all(lacks(T.text(), 'Ghost text 5512', 'Skipped text 6623', '9945'), has(T.text(), 'Contents wrapper text 1177', 'Component action')));
    await check('hidden: an inert control is flagged and never clicked', async () => {
      const l = lines(s).find((x) => x.includes('Inert action')) || '';
      const r = await throws(() => T.click({ target: 'Inert action' }));
      return (!l || /inert/.test(l)) && r.ok && !st.clicks.includes('inert') || fail(`line: ${l}; ${JSON.stringify(r)}; clicks ${st.clicks}`);
    });
    await check('hidden: an aria-hidden control a user can see still works', async () => {
      await T.click({ target: 'Decorated action' });
      return st.clicks.includes('ariahidden') || fail(st.clicks);
    });
    await check('display contents: text directly inside a boxless wrapper is read', () => has(s, 'Contents wrapper text 1177'));
    await check('display contents: a boxless link and button are listed and clicked where they are drawn', async () => {
      const ok = has(s, 'link "Contents link tile', 'button "Contents button"');
      if (ok !== true) return ok;
      await T.click({ target: 'Contents button' });
      await T.click({ ref: ref(s, 'Contents link tile') });
      const p = await T.point({ target: 'Contents button' });
      T.changes();
      return st.clicks.includes('dcbtn') && st.clicks.includes('dclink') && p.x > 5 && p.y > 5 || fail(`${st.clicks} ${JSON.stringify(p)}`);
    });
    await check('display contents: grid-table rows with display:contents read as rows', () =>
      all(has(s, '| A-14 | Ines Marchetti | North |'), has(T.tableRead({}), 'Holder="Caleb Brooks"')));
    await check('generated content: a button whose only text is in ::before is named by it', async () => {
      const ok = has(s, 'button "Close panel"');
      if (ok !== true) return ok;
      await T.click({ target: 'Close panel' });
      return st.clicks.includes('pseudo') || fail(st.clicks);
    });
    await check('generated content: text drawn by ::before/::after is read (currency sign, status badge, required mark)', () =>
      all(has(s, '€49.00', 'Paid'), /Company \*/.test(s) || fail('no required mark:\n' + s)));
    await check('zero-size inputs: label-wrapped radios are controls named by their label', async () => {
      const ok = has(s, 'radio "Standard shipping"', 'radio "Express shipping"');
      if (ok !== true) return ok;
      await T.click({ target: 'Express shipping' });
      return all(eq(st.ship, 'express'), has(await snap(), 'radio "Express shipping" checked'));
    });
    await check('zero-size inputs: a switch whose label holds no text takes the hidden input\'s name', async () => {
      const l = lines(s).find((x) => /\] checkbox "Email alerts"/.test(x));
      if (!l) return fail(s);
      await T.click({ ref: l.match(/\[(e\d+)\]/)[1] });
      return eq(st.alerts, true);
    });
    await check('transform and zoom: controls in scaled, rotated and zoomed containers are hit where they are drawn', async () => {
      const a = await T.point({ target: 'Scaled action' }); T.changes();
      const onA = hitAt(a)?.dataset?.c;
      const b = await T.point({ target: 'Zoomed action' }); T.changes();
      if (onA !== 'scaled' || hitAt(b)?.dataset?.c !== 'zoomed') return fail(`${onA} ${JSON.stringify(a)} ${JSON.stringify(b)}`);
      await T.click({ target: 'Scaled action' }); await T.click({ target: 'Zoomed action' });
      return st.clicks.includes('scaled') && st.clicks.includes('zoomed') || fail(st.clicks);
    });
  });

  // ── Naming ──
  await scene('naming', ['naming:', 'table spans:', 'roles:'], async (st) => {
    const s = await snap();
    await check('naming: icon-only buttons (aria-label, title, svg title, aria-labelledby, sprite, icon font, visually hidden text)', () =>
      has(s, 'button "Bold"', 'button "Italic"', 'button "Underline"', 'button "Insert link"', 'button "[icon: trash]"', 'button "[icon: download]"', 'button "More formatting options"'));
    await check('naming: near picks the right card when the cards are plain divs in one section', async () => {
      const r = txt(await T.click({ target: 'Add to cart', near: 'Linen shirt' }));
      return eq(st.cart, ['Linen shirt']);
    });
    await check('naming: nth picks among the same label in page order', async () => {
      st.cart.length = 0;
      await T.click({ target: 'Add to cart', nth: 2 });
      return eq(st.cart, ['Flannel shirt']);
    });
    await check('naming: a link wrapping a card is one control, clicked by its title', async () => {
      const n = lines(s).filter((l) => l.includes('Lightweight shoe')).length;
      await T.click({ target: 'Trail runner' });
      return n === 1 && st.opened.includes('Trail runner') || fail(`lines=${n} opened=${st.opened}`);
    });
    await check('naming: clicking a card does not press the button that sits at its centre', async () => {
      const r = ref(s, 'Winter jacket');
      if (!r) return fail('no card ref:\n' + s);
      const p = await T.point({ ref: r }); T.changes();
      await T.click({ ref: r });
      return st.fav === 0 && st.opened.includes('Winter jacket') && !hitAt(p)?.closest?.('.fav') || fail(`fav=${st.fav} opened=${st.opened} ${JSON.stringify(p)}`);
    });
    await check('naming: clicking a table row does not follow the link in its middle cell', async () => {
      const r = ref(s, 'Dana Whitfield', 'tr');
      if (!r) return fail('no row ref:\n' + s);
      await T.click({ ref: r });
      return st.mail === 0 && eq(st.rows, ['Dana Whitfield']) === true || fail(`mail=${st.mail} rows=${st.rows}`);
    });
    await check('table spans: a row under a rowspan reads with the cell it sits beside', () =>
      has(s, '| North | Gadgets | 7 | 9 |', '| South | Gadgets | 3 | 5 |'));
    await check('table spans: the table tool puts values under the right headers (rowspan, colspan)', () => {
      const t = T.tableRead({});
      return has(t, 'Region="South"[ro] | Product="Gadgets"[ro] | Q1="3"[ro] | Q2="5"[ro]', 'Region="Total"[ro] | Product=""[ro] | Q1="24"[ro] | Q2="32"[ro]');
    });
    await check('table spans: two header rows give each column its full name', () => {
      const t = T.tableRead({});
      return has(t, 'Headers: 1:Office | 2:2024 H1 | 3:2024 H2 | 4:2025 H1 | 5:2025 H2', '2025 H2="16"');
    });
    await check('naming: a definition list keeps terms and values', () => has(s, 'Plan', 'Team, 25 seats', 'Renews', 'March 3'));
    await check('roles: role overrides are used (link as button, div heading, div image, checkbox as switch, span link)', async () => {
      const ok = has(s, 'button "Start trial"', 'h2 "Usage this month"', 'Usage chart: 62% of quota', 'switch "Beta channel"', 'link "Terms of service"');
      if (ok !== true) return ok;
      await T.click({ target: 'Beta channel' });
      await T.click({ target: 'Start trial' });
      return all(has(await snap(), 'switch "Beta channel" checked'), eq(st.trial, 1));
    });
  });

  // ── Single-page app behaviour ──
  await scene('spa', ['spa:'], async (st) => {
    const s = await snap();
    const oldSave = ref(s, 'Save', 'button');
    await check('spa: a route change with no load event brings the new page context and its refs', async () => {
      const r = txt(await T.click({ target: 'Billing' }));
      return all(has(r, '/app/settings/billing', 'textbox "Card holder"'), ref(r, 'Save', 'button') ? true : fail('no ref for the new Save:\n' + r));
    });
    await check('spa: a ref from the old route is not rebound to the new route\'s namesake', async () => {
      const r = await throws(() => T.click({ ref: oldSave }));
      return r.ok && !st.saved.length ? has(r.msg, oldSave) : fail(`saved=${JSON.stringify(st.saved)} ${JSON.stringify(r)}`);
    });
    await check('spa: the new route\'s own ref works', async () => {
      const s2 = await snap();
      await T.click({ ref: ref(s2, 'Save', 'button') });
      return eq(st.saved, ['billing']);
    });
    await check('spa: the view identity changes with the route', async () => {
      const a = T.viewMeta().url;
      await T.click({ target: 'Inbox' });
      const b = T.viewMeta().url;
      return a !== b && /\/app\/inbox$/.test(b) || fail(`${a} → ${b}`);
    });
    await check('spa: a route whose content arrives late is returned loaded, not as placeholders', async () => {
      const r = txt(await T.click({ target: 'Reports' }));
      return has(r, 'Q3 revenue', '$418,200');
    });
  });
  await scene('filterlist', ['re-render:'], async (st) => {
    const s = await snap();
    const priya = refAfter(s, 'Priya Raman', 'Open'), mei = refAfter(s, 'Mei Tanaka', 'Open');
    await check('re-render: a row ref still means its row after every node was replaced and the row moved', async () => {
      await T.type({ target: 'Filter people', text: 'ra' });
      await T.click({ ref: priya });
      return eq(st.opened, ['Priya Raman']);
    });
    await check('re-render: a ref whose row is gone stays stale', async () => {
      st.opened.length = 0;
      const r = await throws(() => T.click({ ref: mei }));
      return r.ok && !st.opened.length || fail(`opened=${st.opened} ${JSON.stringify(r)}`);
    });
  });
  await scene('indexlist', ['index-keyed list:'], async (st) => {
    const s = await snap();
    const bob = refAfter(s, 'Bob Marley', 'Remove'), carol = refAfter(s, 'Carol Diaz', 'Remove'), erin = refAfter(s, 'Erin Fox', 'Remove');
    await check('index-keyed list: after a delete shifts the rows up, another row\'s ref still removes that row', async () => {
      await T.click({ ref: bob });
      const r = await throws(() => T.click({ ref: carol }));
      if (st.deleted.length > 1 && st.deleted[1] !== 'Carol Diaz') return fail(`removed ${st.deleted[1]} with the ref read for Carol Diaz`);
      return r.ok || eq(st.deleted, ['Bob Marley', 'Carol Diaz']);
    });
    await check('index-keyed list: the last row\'s ref, whose node was dropped, still means that row', async () => {
      const before = st.deleted.length;
      const r = await throws(() => T.click({ ref: erin }));
      const got = st.deleted.slice(before);
      return got.length ? eq(got, ['Erin Fox']) : r.ok || fail('nothing happened');
    });
  });
  await scene('inplace', ['in-place:'], async (st) => {
    const s = await snap();
    await check('in-place: a row whose own text changes when acted on keeps its ref', async () => {
      const r = refAfter(s, 'Red mug', 'Add one');
      await T.click({ ref: r }); await T.click({ ref: r });
      return eq(st.qty['Red mug'], 3);
    });
    await check('in-place: rows whose numbers keep ticking keep their refs', async () => {
      const r = refAfter(s, 'GLOBEX', 'Buy');
      await sleep(450);
      await T.click({ ref: r });
      return eq(st.bought, ['GLOBEX']);
    });
  });
  await scene('transient', ['transient: an optimistic'], async (st) => {
    await check('transient: an optimistic update that is rolled back, and why, reach the model', async () => {
      const r = txt(await T.click({ target: 'Like 41' }));
      await sleep(2700);
      // Whatever the model does next, it has to hear about the rollback's message.
      const next = await snap();
      return all(has(r, 'Like 42'), has(next, 'Could not save your like', 'Like 41'));
    });
  });
  await scene('transient', ['transient: a toast'], async (st) => {
    await check('transient: a toast that came and went between two calls is reported with the next result', async () => {
      const r = txt(await T.click({ target: 'Save settings' }));
      await sleep(2100);
      const next = txt(await T.click({ target: 'Like 41' }));
      return has(r + next, 'display name is already taken');
    });
  });
  await scene('transient', ['transient: an inline error'], async (st) => {
    await check('transient: an inline error that shows after a debounce is reported, at the latest with the next result', async () => {
      const r = txt(await T.type({ target: 'Contact email', text: 'bob@' }));
      await sleep(600);
      const next = txt(await T.click({ target: 'Save settings' }));
      return has(r + next, 'Enter a valid email address');
    });
  });
  await scene('stream', ['streaming:'], async (st) => {
    await check('streaming: a result read while text is still arriving says so', async () => {
      const r = txt(await T.click({ target: 'Ask' }));
      return !st.done && /still (changing|arriving|updating)/i.test(r) ? has(r, 'word0') : fail(`done=${st.done}\n${r.slice(0, 500)}`);
    });
    await check('streaming: waiting for idle ends after the stream does', async () => {
      await T.waitFor({ idle: true, timeout: 8000 });
      return st.done && has(T.text(), 'END-OF-ANSWER') === true || fail(`done=${st.done}`);
    });
  });
  await scene('sticky', ['quiet page:'], async (st) => {
    await check('quiet page: an ordinary click says nothing about loading or still changing', async () => {
      const r = txt(await T.click({ target: 'Enable sync contacts' }));
      return lacks(r, 'still', 'loading', 'notice');
    });
  });

  // ── A very large document ──
  await scene('large', ['large:'], async (st) => {
    const count = document.querySelectorAll('*').length;
    await check('large: scrolled to the end of a 28,000-element page, the snapshot shows what is on screen', async () => {
      scrollTo(0, document.documentElement.scrollHeight); await sleep(60);
      const t0 = performance.now();
      const s = await T.snapshot({ mode: 'all' });
      const ms = Math.round(performance.now() - t0);
      const ok = has(s, 'LED-13499', 'End of ledger');
      return ok === true ? { pass: true, detail: `${count} elements, snapshot ${ms} ms, ${s.length} chars` } : ok;
    });
    await check('large: "not shown" adds up to the lines that were left out', async () => {
      const full = lines(await T.snapshot({ mode: 'all', maxChars: 50000000 }));
      const cut = lines(await T.snapshot({ mode: 'all' }));
      const body = (ls) => ls.slice(ls.indexOf('') + 1);
      const total = body(full).length;
      const shown = body(cut).filter((l) => !/^… \d+ lines? not shown/.test(l) && !/^… page too large/.test(l)).length;
      const hidden = body(cut).reduce((n, l) => n + (+(l.match(/^… (\d+) lines? not shown/)?.[1] || 0)), 0);
      if (body(full).some((l) => /not shown|too large/.test(l))) return fail(`the unbudgeted snapshot was cut: ${body(full).find((l) => /not shown|too large/.test(l))} (${total} lines)`);
      return shown + hidden === total && total > 7000 || fail(`shown ${shown} + not shown ${hidden} ≠ ${total}`);
    });
    await check('large: a ref from the budgeted snapshot acts on its row, and the change report still works', async () => {
      const s = await T.snapshot({ mode: 'all' });
      const r = refAfter(s, 'LED-13499', 'View', 2);
      if (!r) return fail('no View ref on the last row:\n' + s.slice(-1500));
      const res = txt(await T.click({ ref: r }));
      return all(eq(st.viewed, ['LED-13499']), has(res, 'Download PDF', 'Close panel'));
    });
    await check('large: when the whole-page walk runs out of time, the controls the action added are still reported', async () => {
      st.viewed.length = 0;
      const s = await T.snapshot({ mode: 'all' });
      const r = refAfter(s, 'LED-13498', 'View', 2);
      if (!r) return fail('no View ref on LED-13498');
      T.screenBudget(-1);
      try {
        const res = txt(await T.click({ ref: r }));
        return all(eq(st.viewed, ['LED-13498']), has(res, 'Posting LED-13498', 'Download PDF', 'Close panel'));
      } finally { T.screenBudget(150); }
    });
    await check('large: find and get_text query reach rows far from the viewport', () =>
      all(has(T.find({ query: 'LED-11234' }), 'LED-11234'), has(T.text({ query: 'LED-12001' }), '» LED-12001')));
    await check('large: a label far above the viewport is scrolled to and clicked', async () => {
      st.viewed.length = 0;
      await T.click({ target: 'View', near: 'LED-10007' });
      return eq(st.viewed, ['LED-10007']);
    });
  });

  out.sort((a, b) => a.pass - b.pass);
  return out;
};
