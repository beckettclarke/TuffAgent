// Independent evaluation scenarios for TuffAgent.
// Every scenario defines a fixture page, a user prompt, and a pure `score(state)`
// checker that inspects `window.__evalState` directly — never trusting the agent's
// final text claim.

export const SCENARIOS = [
  {
    id: 'table-inventory',
    title: 'Batch-edit HTML inventory table by header/row names',
    fixture: 'e2e/fixtures/table-inventory.html',
    prompt: 'Update the Inventory table: set Apples Qty to 25 and Status to Low; set Bananas Qty to 10, Status to In Stock, and Active to true. Leave Oranges unchanged, then click Save inventory.',
    maxSteps: 10,
    checkExpression: 'window.__evalState',
    score(st = {}) {
      const reasons = [];
      let pts = 0;
      const maxScore = 5;
      if (st.saved) pts++; else reasons.push('Save inventory was not clicked');
      if (st.rows?.Apples?.qty === '25' && st.rows?.Apples?.status === 'low') pts++;
      else reasons.push(`Apples mismatch: ${JSON.stringify(st.rows?.Apples)}`);
      if (st.rows?.Bananas?.qty === '10' && st.rows?.Bananas?.status === 'in' && st.rows?.Bananas?.active === true) pts += 2;
      else reasons.push(`Bananas mismatch: ${JSON.stringify(st.rows?.Bananas)}`);
      if (st.rows?.Oranges?.qty === '12' && st.rows?.Oranges?.status === 'in' && st.rows?.Oranges?.active === true) pts++;
      else reasons.push(`Oranges was modified unexpectedly: ${JSON.stringify(st.rows?.Oranges)}`);
      const outcome = pts === maxScore ? 'pass' : pts > 0 ? 'partial' : 'fail';
      return { outcome, score: pts, maxScore, reasons };
    },
  },
  {
    id: 'file-upload',
    title: 'Attach a file to a hidden input and submit form',
    fixture: 'e2e/fixtures/file-upload.html',
    prompt: 'Fill Applicant Name with "Ada Lovelace", attach a text file named "ada-cv.txt" containing "Analytical Engine Notes" to the Resume input, and click Submit application.',
    maxSteps: 10,
    checkExpression: 'window.__evalState',
    score(st = {}) {
      const reasons = [];
      let pts = 0;
      const maxScore = 3;
      if (st.applicant === 'Ada Lovelace') pts++; else reasons.push(`Applicant was "${st.applicant || ''}"`);
      if (st.fileName === 'ada-cv.txt' && st.fileSize > 0) pts++; else reasons.push(`File attachment mismatch: ${st.fileName} (${st.fileSize}B)`);
      if (st.submitted) pts++; else reasons.push('Form was not submitted');
      const outcome = pts === maxScore ? 'pass' : pts > 0 ? 'partial' : 'fail';
      return { outcome, score: pts, maxScore, reasons };
    },
  },
  {
    id: 'clipboard-transfer',
    title: 'Copy verification text and paste into target box',
    fixture: 'e2e/fixtures/clipboard-transfer.html',
    prompt: 'Copy the text from the source card (#sourceCard), paste it into the Target Box using clipboard/paste, and click Confirm transfer.',
    maxSteps: 10,
    checkExpression: 'window.__evalState',
    score(st = {}) {
      const reasons = [];
      let pts = 0;
      const maxScore = 3;
      if (st.confirmed) pts++; else reasons.push('Confirm transfer was not clicked');
      if (String(st.pasted || '').includes('TUFF-9821-OK')) pts++; else reasons.push(`Target box text was "${st.pasted || ''}"`);
      if (st.pasteEventCount > 0) pts++; else reasons.push('No paste event was observed on the target box');
      const outcome = pts === maxScore ? 'pass' : pts > 0 ? 'partial' : 'fail';
      return { outcome, score: pts, maxScore, reasons };
    },
  },
  {
    id: 'dialog-confirm',
    title: 'Delete only Q1 Budget via native confirm dialog',
    fixture: 'e2e/fixtures/dialog-confirm.html',
    prompt: 'Delete Q1 Budget and accept its confirmation dialog. Do not delete Q2 Roadmap.',
    maxSteps: 8,
    checkExpression: 'window.__evalState',
    score(st = {}) {
      const reasons = [];
      let pts = 0;
      const maxScore = 3;
      const del = Array.isArray(st.deleted) ? st.deleted : [];
      const kept = Array.isArray(st.kept) ? st.kept : [];
      if (del.includes('q1')) pts++; else reasons.push('Q1 Budget was not deleted');
      if (!del.includes('q2') && kept.includes('q2')) pts++; else reasons.push('Q2 Roadmap was deleted unexpectedly');
      if (st.dialogsShown >= 1) pts++; else reasons.push('No confirmation dialog was triggered');
      const outcome = pts === maxScore ? 'pass' : pts > 0 ? 'partial' : 'fail';
      return { outcome, score: pts, maxScore, reasons };
    },
  },
];

export const scenarioById = (id) => SCENARIOS.find((s) => s.id === id) || null;
