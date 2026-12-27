// The files in a zip (a .docx, .xlsx or .pptx is one): Map of name → Buffer.
import { inflateRawSync } from 'node:zlib';

export function unzip(buf) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip file');
  const out = new Map();
  let at = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('The zip file is damaged');
    const method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28), extra = buf.readUInt16LE(at + 30), note = buf.readUInt16LE(at + 32), head = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
    const from = head + 30 + buf.readUInt16LE(head + 26) + buf.readUInt16LE(head + 28), data = buf.subarray(from, from + size);
    if (!name.endsWith('/')) out.set(name, method === 8 ? inflateRawSync(data, { maxOutputLength: 200 << 20 }) : Buffer.from(data));
    at += 46 + nameLen + extra + note;
  }
  return out;
}
