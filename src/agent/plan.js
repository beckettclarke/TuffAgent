// Plan / checklist state with revisions, blocked reasons, user_input_needed,
// open-item removal acknowledgement, and reminder/nudge budgets.
// Backward-compatible with TuffAgent's existing checklist({set, done, failed, note}).

export const PLAN_LIMITS = Object.freeze({
  maxItems: 40,
  staleAfterActivities: 6,
  maxStaleReminders: 2,
  maxCompletionNudges: 2,
  maxStaleRemindersLifetime: 12,
  maxCompletionNudgesLifetime: 12,
  // Successful edits with no checklist change, while it has open items, before
  // the model is asked to tick what they finished (once per such stretch).
  editsBeforeTick: 6,
  maxTickNudges: 2,
});

const MARK = { todo: '○', in_progress: '◐', done: '✓', failed: '✗', blocked: '⊘' };

function parseItem(x, i) {
  if (typeof x !== 'string') {
    const id = String(x?.id ?? i + 1);
    const text = String(x?.text ?? x?.content ?? x?.id ?? '');
    const status = ['todo', 'in_progress', 'done', 'failed', 'blocked'].includes(x?.status)
      ? x.status
      : x?.status === 'pending' ? 'todo'
      : x?.status === 'completed' ? 'done'
      : 'todo';
    const note = String(x?.reason ?? x?.note ?? '');
    return { id, text, status, note };
  }
  const m = x.match(/^\s*([\w.-]{1,24})\s*:\s*(.+)$/);
  return { id: m ? m[1] : String(i + 1), text: m ? m[2] : x, status: 'todo', note: '' };
}

// Extract an enumerated requirement list from a prompt so multi-item tasks
// ("done when all N are complete", or 4–40 sequentially numbered items) get an
// active checklist even if the model skips calling checklist on round 1.
const REQUIREMENT_CUE = /\b(?:done when|all \d+|every (?:item|requirement|step)|each (?:item|requirement)|requirements?\s*:|must include|checklist|complete (?:all|each|every|the following))\b/i;

export function deriveChecklistFromTask(task) {
  const s = String(task || '').trim();
  if (!s) return [];
  const lines = s.split(/\r?\n/);
  // Pass 1: longest sequentially numbered list starting at 1 (1., 2., … or 1), 2), …).
  let best = [], cur = [];
  for (const raw of lines) {
    const m = raw.match(/^\s*(?:\*{0,2})(\d{1,2})(?:\*{0,2})[.)]\s+(.+)$/);
    if (!m) continue;
    const num = +m[1];
    const text = m[2].replace(/^\*{1,2}|\*{1,2}$/g, '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (num === cur.length + 1) {
      cur.push({ id: String(num), text: text.length > 120 ? text.slice(0, 119) + '…' : text });
      if (cur.length > best.length) best = cur;
    } else if (num === 1) {
      cur = [{ id: '1', text: text.length > 120 ? text.slice(0, 119) + '…' : text }];
      if (cur.length > best.length) best = cur;
    }
  }
  if (best.length >= 4 && best.length <= PLAN_LIMITS.maxItems) return best;

  // Pass 2: bulleted list only when paired with an explicit requirement/completion cue.
  if (REQUIREMENT_CUE.test(s)) {
    const bullets = [];
    for (const raw of lines) {
      const m = raw.match(/^\s*(?:[-*•]|-\s*\[[ xX]\])\s+(.+)$/);
      if (!m) continue;
      const text = m[1].replace(/^\*{1,2}|\*{1,2}$/g, '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      bullets.push({ id: String(bullets.length + 1), text: text.length > 120 ? text.slice(0, 119) + '…' : text });
    }
    if (bullets.length >= 4 && bullets.length <= PLAN_LIMITS.maxItems) return bullets;
  }
  return [];
}

export class PlanStore {
  constructor() {
    this.reset();
  }

  reset() {
    this.items = [];
    this.revision = 0;
    this.autoSeeded = false;
    this.userInputNeeded = false;
    this.userInputReason = '';
    this.activitiesSinceRevision = 0;
    this.staleReminders = 0;
    this.completionNudges = 0;
    this.staleRemindersLifetime = 0;
    this.completionNudgesLifetime = 0;
    this.editsSinceRevision = 0;
    this.editNames = [];
    this.tickNudged = false;
    this.tickNudges = 0;
  }

  // Seed from an enumerated prompt when no checklist is active yet.
  seedFromTask(task) {
    if (this.items.length) return 0;
    const derived = deriveChecklistFromTask(task);
    if (!derived.length) return 0;
    this.items = derived.map((x) => ({ id: x.id, text: x.text, status: 'todo', note: '' }));
    this.revision = 1;
    this.autoSeeded = true;
    this.activitiesSinceRevision = 0;
    this.editsSinceRevision = 0;
    this.editNames = [];
    this.tickNudged = false;
    return this.items.length;
  }

  // Called at the start of a new turn/run to reset per-run nudge budgets while
  // keeping items carried across turns intact.
  beginTurn() {
    this.userInputNeeded = false;
    this.userInputReason = '';
    this.activitiesSinceRevision = 0;
    this.staleReminders = 0;
    this.completionNudges = 0;
    this.staleRemindersLifetime = 0;
    this.completionNudgesLifetime = 0;
    this.editsSinceRevision = 0;
    this.editNames = [];
    this.tickNudged = false;
    this.tickNudges = 0;
  }

  noteActivity() {
    if (this.items.length) this.activitiesSinceRevision++;
  }

  // A successful edit (converge.js callKind) while the checklist has open items.
  noteEdit(name = '') {
    if (!this.openItems().length) return;
    this.editsSinceRevision++;
    if (name) this.editNames.push(String(name));
    if (this.editNames.length > 40) this.editNames.shift();
  }

  // C5: the text asking the model to tick what its edits finished, once per
  // stretch of editsBeforeTick edits with no checklist change; '' otherwise.
  // In Docs 1.25.0 and 1.23.1 the list was set once and never ticked, so the
  // plan bar read 0/N all run and the finished state was never visible.
  tickNudge() {
    const open = this.openItems();
    if (!open.length || this.userInputNeeded || this.tickNudged) return '';
    if (this.editsSinceRevision < PLAN_LIMITS.editsBeforeTick || this.tickNudges >= PLAN_LIMITS.maxTickNudges) return '';
    this.tickNudged = true;
    this.tickNudges++;
    const counts = new Map();
    for (const n of this.editNames) counts.set(n, (counts.get(n) || 0) + 1);
    const what = [...counts].map(([n, k]) => (k > 1 ? `${n} ×${k}` : n)).join(', ');
    const ids = open.slice(0, 12).map((x) => x.id).join(', ') + (open.length > 12 ? ', …' : '');
    return `\n\n<plan_reminder>${this.editsSinceRevision} edits have landed since the checklist (rev ${this.revision}) last changed (${what}), and it still shows ${open.length} open: ${ids}. With your next calls, mark done the items those edits finished (checklist done:[ids]), so what is left stays visible.</plan_reminder>`;
  }

  openItems() {
    return this.items.filter((x) => x.status === 'todo' || x.status === 'in_progress');
  }

  shouldRemindStale() {
    if (!this.openItems().length) return false;
    if (this.activitiesSinceRevision < PLAN_LIMITS.staleAfterActivities) return false;
    if (this.staleReminders >= PLAN_LIMITS.maxStaleReminders) return false;
    if (this.staleRemindersLifetime >= PLAN_LIMITS.maxStaleRemindersLifetime) return false;
    this.staleReminders++;
    this.staleRemindersLifetime++;
    this.activitiesSinceRevision = 0;
    return true;
  }

  canCompletionNudge() {
    if (this.userInputNeeded) return false;
    if (!this.openItems().length) return false;
    if (this.completionNudges >= PLAN_LIMITS.maxCompletionNudges) return false;
    if (this.completionNudgesLifetime >= PLAN_LIMITS.maxCompletionNudgesLifetime) return false;
    return true;
  }

  consumeCompletionNudge() {
    this.completionNudges++;
    this.completionNudgesLifetime++;
  }

  apply(a = {}, { replay = false } = {}) {
    // Revision check: reject stale updates when expected_revision is provided.
    if (!replay && a.expected_revision != null) {
      const exp = +a.expected_revision;
      if (!Number.isInteger(exp) || exp < 0) {
        throw Object.assign(new Error('PLAN_REVISION_INVALID: expected_revision must be a non-negative integer.'), { code: 'PLAN_REVISION_INVALID' });
      }
      if (exp !== this.revision) {
        throw Object.assign(
          new Error(`PLAN_REVISION_CONFLICT: expected_revision ${exp} does not match current revision ${this.revision}. Read the current checklist below and resend with expected_revision:${this.revision}.\n${this.format()}`),
          { code: 'PLAN_REVISION_CONFLICT', revision: this.revision },
        );
      }
    }

    // Honest stop for user input: preserves items and does not increment revision.
    if (a.user_input_needed === true) {
      this.autoSeeded = false;
      this.userInputNeeded = true;
      this.userInputReason = String(a.reason || a.note || '').trim();
      return { miss: [], userInputNeeded: true, revision: this.revision };
    }
    this.autoSeeded = false;
    this.userInputNeeded = false;
    this.userInputReason = '';

    let changed = false;

    if (Array.isArray(a.set)) {
      if (a.set.length > PLAN_LIMITS.maxItems) {
        throw Object.assign(new Error(`PLAN_TOO_MANY_ITEMS: checklist allows at most ${PLAN_LIMITS.maxItems} items (got ${a.set.length}).`), { code: 'PLAN_TOO_MANY_ITEMS' });
      }
      const next = a.set.map(parseItem);
      // Guard against silently dropping open items when replacing an existing checklist,
      // unless acknowledge_open_removal:true with a reason is supplied (or all previous
      // open items are preserved by id or text). Only enforce when expected_revision or
      // explicit acknowledge_open_removal is used OR previous checklist had open items and
      // we're not replaying an old log. Wait: to stay 100% compatible with callers that start
      // a brand-new task's checklist in the same chat, enforce open-removal protection when
      // expected_revision is passed OR when the checklist was modified in this turn (activitiesSinceRevision > 0 or revision > 0 with matching items).
      // Better: enforce whenever `a.expected_revision != null` or `a.acknowledge_open_removal === false`
      // and an existing open item is dropped/rewritten without acknowledge_open_removal:true + reason.
      const prevOpen = this.openItems();
      if (!replay && prevOpen.length && (a.expected_revision != null || a.acknowledge_open_removal === false)) {
        const nextIds = new Set(next.map((x) => x.id));
        const nextTexts = new Set(next.map((x) => x.text.toLowerCase()));
        const dropped = prevOpen.filter((p) => !nextIds.has(p.id) && !nextTexts.has(p.text.toLowerCase()));
        if (dropped.length) {
          const reason = String(a.reason || a.note || '').trim();
          if (a.acknowledge_open_removal !== true || !reason) {
            throw Object.assign(
              new Error(`PLAN_OPEN_REMOVAL: replacing the checklist would drop open item(s): ${dropped.map((x) => x.id).join(', ')}. Keep them, or pass acknowledge_open_removal:true with a non-empty reason.`),
              { code: 'PLAN_OPEN_REMOVAL' },
            );
          }
        }
      }
      this.items = next;
      changed = true;
    }

    if (Array.isArray(a.add)) {
      if (this.items.length + a.add.length > PLAN_LIMITS.maxItems) {
        throw Object.assign(new Error(`PLAN_TOO_MANY_ITEMS: checklist allows at most ${PLAN_LIMITS.maxItems} items.`), { code: 'PLAN_TOO_MANY_ITEMS' });
      }
      for (const x of a.add) this.items.push(parseItem(x, this.items.length));
      changed = true;
    }

    const reasonText = String(a.reason || a.note || '').trim();
    const noteFor = (ids, status) => {
      if (status === 'blocked') return !!reasonText;
      if (!a.note) return false;
      return ids?.length === 1 || (status === 'failed' && !a.done?.length);
    };

    const find = (k) => {
      const s = String(k).trim(), low = s.toLowerCase();
      return this.items.find((x) => x.id === s)
        || this.items.find((x) => x.text.toLowerCase() === low)
        || this.items.find((x) => x.id === s.match(/^([\w.-]{1,24})\s*:/)?.[1]);
    };

    const mark = (ids, status) => {
      const miss = [];
      for (const id of ids || []) {
        const it = find(id);
        if (it) {
          it.status = status;
          if (noteFor(ids, status)) it.note = status === 'blocked' ? reasonText : a.note;
          changed = true;
        } else miss.push(id);
      }
      return miss;
    };

    if (!replay && Array.isArray(a.blocked) && a.blocked.length && !reasonText) {
      throw Object.assign(new Error('PLAN_BLOCKED_REASON: marking items blocked requires reason (or note) explaining what is blocking them.'), { code: 'PLAN_BLOCKED_REASON' });
    }

    const miss = [
      ...mark(a.in_progress, 'in_progress'),
      ...mark(a.done, 'done'),
      ...mark(a.failed, 'failed'),
      ...mark(a.blocked, 'blocked'),
      ...mark(a.todo, 'todo'),
    ];

    if (changed) {
      this.revision++;
      this.activitiesSinceRevision = 0;
      this.staleReminders = 0;
      this.completionNudges = 0;
      this.editsSinceRevision = 0;
      this.editNames = [];
      this.tickNudged = false;
    }

    return { miss, userInputNeeded: false, revision: this.revision };
  }

  format(miss = []) {
    const n = (st) => this.items.filter((x) => x.status === st).length;
    const parts = [`${n('done')}/${this.items.length} done`];
    if (n('in_progress')) parts.push(`${n('in_progress')} in progress`);
    if (n('blocked')) parts.push(`${n('blocked')} blocked`);
    if (n('failed')) parts.push(`${n('failed')} failed`);
    if (n('todo')) parts.push(`${n('todo')} to do`);
    const head = `Checklist (rev ${this.revision}): ${parts.join(', ')}${this.userInputNeeded ? ' [waiting for user input]' : ''}`;
    const rows = this.items.map((x) => `${MARK[x.status] || '○'} ${x.id}: ${x.text}${x.note ? ` — ${x.note}` : ''}`);
    const tail = [];
    if (this.userInputNeeded) {
      tail.push(`User input requested${this.userInputReason ? `: ${this.userInputReason}` : ''}. Stop and ask the user clearly before taking further actions.`);
    }
    if (miss.length) tail.push(`Unknown ids: ${miss.join(', ')}`);
    return [head, ...rows, ...tail].join('\n');
  }
}
