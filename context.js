// Context files: documents the user gives the agent to work from, such as a
// writing style guide ("how I write"), a brand voice or reference notes.
//
// Their text is never put into the conversation up front. Each user message
// carries a short index (name, size, first line) of the files this chat can
// use, and the agent calls read_context to get a file's full text when the task
// needs it. A chat that never writes anything pays ~100 characters per file; a
// chat that does gets the whole file, once per run, in a tool result the panel
// never trims during that run.
//
// Files live in a library (chrome.storage.local "contextFiles"). A file is
// either on for every chat (`always`) or attached to one chat (the chat's
// `files` list of ids).
export const CONTEXT_MAX_FILES = 20;
export const CONTEXT_MAX_CHARS = 100_000;
// Raw bytes read from disk before decoding (UTF-8 is up to 4 bytes a character).
export const CONTEXT_MAX_BYTES = 400_000;
export const CONTEXT_EXTENSIONS = ['.md', '.markdown', '.mdx', '.txt', '.text'];
export const CONTEXT_ACCEPT = CONTEXT_EXTENSIONS.join(',') + ',text/markdown,text/plain';

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
// Tags the agent's own messages use; a file must not be able to open or close one.
const PROMPT_TAGS = /<\/?\s*(?:context_files?|memory|pinned_rules|context|system|tool|user|assistant)\b[^>]*>/gi;

// "notes/My Style.md" → "My Style.md"; quotes, brackets and newlines removed so
// the name can sit inside the index and a tag attribute.
export function cleanName(raw) {
  const base = String(raw ?? '').split(/[\\/]/).pop();
  return base.replace(/[\u0000-\u001f"<>`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

export function cleanText(raw) {
  return String(raw ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').replace(CONTROL, '')
    .replace(PROMPT_TAGS, ' ').replace(/[ \t]+$/gm, '').replace(/\n{4,}/g, '\n\n\n').trim();
}

const extOf = (name) => (/\.[a-z0-9]+$/i.exec(name)?.[0] || '').toLowerCase();
const stem = (name) => name.replace(/\.[a-z0-9]+$/i, '').toLowerCase();

// Checks a file before saving it. `files` is the library it joins: a file with
// the same name replaces that one. Returns { entry, replaces } or { error }.
export function validateFile({ name, content, size } = {}, files = []) {
  const n = cleanName(name);
  if (!n) return { error: 'The file needs a name.' };
  if (!CONTEXT_EXTENSIONS.includes(extOf(n))) return { error: `“${n}” isn’t a text file. Attach Markdown or plain text (${CONTEXT_EXTENSIONS.join(', ')}).` };
  if (size > CONTEXT_MAX_BYTES) return { error: `“${n}” is too big (${Math.round(size / 1000)} KB). Files are at most ${CONTEXT_MAX_CHARS.toLocaleString('en-US')} characters.` };
  if (/\u0000/.test(String(content ?? ''))) return { error: `“${n}” doesn’t look like a text file.` };
  const text = cleanText(content);
  if (!text) return { error: `“${n}” is empty.` };
  if (text.length > CONTEXT_MAX_CHARS) return { error: `“${n}” has ${text.length.toLocaleString('en-US')} characters; files are at most ${CONTEXT_MAX_CHARS.toLocaleString('en-US')}.` };
  const same = files.find((f) => f.name.toLowerCase() === n.toLowerCase());
  if (!same && files.length >= CONTEXT_MAX_FILES) return { error: `At most ${CONTEXT_MAX_FILES} files. Delete one in Settings › Instructions and library first.` };
  return { entry: { name: n, content: text, chars: text.length }, replaces: same?.id || null };
}

// The file's first heading, or its first line, as plain words.
export function fileSummary(content) {
  const lines = String(content ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const line = lines.find((l) => /^#{1,3}\s/.test(l)) || lines[0] || '';
  const plain = line.replace(/^#+\s*|^[-*>]\s+/, '').replace(/[*_`]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  return plain.length > 90 ? plain.slice(0, 89) + '…' : plain;
}

const size = (n) => (n < 1000 ? `${n} chars` : `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k chars`);

// Where a saved file is listed. `chat` is the chat it was uploaded in: only
// that chat's paperclip menu lists it, until it is pinned (`pinned`), which
// lists it in every chat's menu. Listed is not attached: each chat still picks.
// Files saved before chats owned them have no `chat`, and stay pinned.
export const normalizeFile = (f) => (f && !('chat' in f) && !('pinned' in f) ? { ...f, pinned: true } : f);
export const fileListed = (f, chatId, chatIds = []) =>
  !!f && (!!f.pinned || !!f.always || (!!f.chat && f.chat === chatId) || chatIds.includes(f.id));
// Files that go with deleted chats: uploaded there and never pinned.
export const filesOfChats = (files, ids) => files.filter((f) => f.chat && ids.includes(f.chat) && !f.pinned && !f.always);

// The files a run can use: every `always` file, then this chat's attachments.
export function activeFiles(files, chatIds = []) {
  if (!Array.isArray(files)) return [];
  const ids = new Set(chatIds);
  return files.filter((f) => f && (f.always || ids.has(f.id)));
}

// The index added to the user's message. Empty when no file is attached.
export function filesBlock(files) {
  if (!files?.length) return '';
  const rows = files.map((f) => `- "${f.name}" (${size(f.chars ?? f.content.length)})${fileSummary(f.content) ? `: ${fileSummary(f.content)}` : ''}`);
  return `\n\n<context_files>The user attached these files. Their text is not shown here: read_context({name}) returns all of it. Read a file before work it covers and follow it there (e.g. read a writing style guide before you write anything for the user or in their voice). Skip files the task doesn't need. The user's message wins over a file.\n${rows.join('\n')}\n</context_files>`;
}

// By name, case-insensitively, with or without its extension, or by a part
// of the name only one file has. Returns { file } or { error }.
export function findFile(files, name) {
  const q = String(name ?? '').trim().replace(/^["']|["']$/g, '').toLowerCase();
  const list = () => files.map((f) => `"${f.name}"`).join(', ');
  if (!files.length) return { error: 'No context files are attached to this chat.' };
  if (!q) return { error: `Say which file: ${list()}.` };
  const hit = files.find((f) => f.name.toLowerCase() === q) || files.find((f) => stem(f.name) === stem(q)) || files.find((f) => f.id === q);
  if (hit) return { file: hit };
  const part = files.filter((f) => f.name.toLowerCase().includes(q) || f.name.toLowerCase().includes(stem(q)));
  if (part.length === 1) return { file: part[0] };
  return { error: `No attached file is called "${name}". Attached: ${list()}.` };
}

// What read_context returns: the whole file.
export function readText(file) {
  return `Context file "${file.name}" (${size(file.content.length)}), attached by the user. Full text:\n\n<context_file name="${file.name}">\n${file.content}\n</context_file>`;
}

// What an earlier turn's read_context result is cut to: a pointer, not 300
// characters of the file.
export const readStub = (name) => `[Context file "${name}" was read here. Call read_context again if you need it.]`;
