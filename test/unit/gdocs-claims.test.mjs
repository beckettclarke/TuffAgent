// gdocs_read verify: claim strings and which runs a claimed text covers (sites/gdocs.js).
// The DOM parts (verifyDocClaims on an export) are in test/gdocs-verify-checks.js.
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.chrome = { tabs: { get: async () => ({ id: 7, url: 'https://docs.google.com/document/d/abc123/edit' }) } };
const { parseClaimString, runsCovering } = await import('../../sites/gdocs.js');

test('claim strings split at the last colon followed by attribute words', () => {
  assert.deepEqual(parseClaimString('Deadline: Friday: bold'), { text: 'Deadline: Friday', bold: true, _raw: 'Deadline: Friday: bold' });
  assert.deepEqual(parseClaimString('Note: see below: not bold, italic'), { text: 'Note: see below', bold: false, italic: true, _raw: 'Note: see below: not bold, italic' });
  assert.equal(parseClaimString('Step 2: Install: Heading 2').style, 'Heading 2');
  // Colons in times and URLs are not the split.
  assert.deepEqual(parseClaimString('Meet at 10:30: bold'), { text: 'Meet at 10:30', bold: true, _raw: 'Meet at 10:30: bold' });
  const l = parseClaimString('Our site: link https://x.com/a');
  assert.equal(l.text, 'Our site');
  assert.equal(l.link, 'https://x.com/a');
  // Unchanged: one colon, font names, special keys.
  assert.deepEqual(parseClaimString('Feature Test Document: Playfair Display 36'), { text: 'Feature Test Document', font: 'Playfair Display', size: 36, _raw: 'Feature Test Document: Playfair Display 36' });
  assert.deepEqual(parseClaimString('Header: Page 1: draft'), { header: 'Page 1: draft', _raw: 'Header: Page 1: draft' });
  assert.equal(parseClaimString('Blue:#1155cc').color, '#1155cc');
});

test('runsCovering finds the runs a text overlaps across run borders', () => {
  const runs = [{ raw: 'Hello ', b: 1 }, { raw: 'World', b: 2 }, { raw: ' and Hello', b: 3 }, { raw: ' World', b: 4 }];
  assert.deepEqual(runsCovering(runs, 'hello world').map((s) => s.map((r) => r.b)), [[1, 2], [3, 4]]);
  assert.deepEqual(runsCovering(runs, 'World').map((s) => s.map((r) => r.b)), [[2], [4]]);
  // A run that only adds the space between words is not part of the match.
  assert.deepEqual(runsCovering([{ raw: 'Same' }, { raw: ' ' }, { raw: 'font' }], 'Same font').map((s) => s.length), [2]);
  assert.deepEqual(runsCovering(runs, 'absent'), []);
});
