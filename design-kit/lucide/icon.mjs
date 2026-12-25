#!/usr/bin/env node
// Prints a Lucide icon as an inline SVG, ready to paste into a page.
//   node design-kit/lucide/icon.mjs stethoscope
//   node design-kit/lucide/icon.mjs stethoscope --size 20 --stroke 1.75 --class ico
//   node design-kit/lucide/icon.mjs --find heart        (lists icon names that match a word)
//   node design-kit/lucide/icon.mjs --js stethoscope pill (prints a JS object of SVG strings)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const { icons } = JSON.parse(fs.readFileSync(path.join(here, 'icons.json'), 'utf8'));

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf('--' + name);
  if (i === -1) return fallback;
  const value = args[i + 1];
  args.splice(i, 2);
  return value;
};
const safe = (v, re, fallback) => (re.test(String(v)) ? String(v) : fallback);

const size = safe(flag('size', '24'), /^\d+(\.\d+)?(px|em|rem)?$/, '24');
const stroke = safe(flag('stroke', '2'), /^\d+(\.\d+)?$/, '2');
const cls = safe(flag('class', ''), /^[\w\- ]*$/, '');
const label = flag('label', '');

export function svg(name) {
  const body = icons[name];
  if (!body) return null;
  const a11y = label
    ? `role="img" aria-label="${label.replace(/[<>&"]/g, '')}"`
    : 'aria-hidden="true" focusable="false"';
  const c = ['lucide', 'lucide-' + name, cls].filter(Boolean).join(' ');
  return `<svg class="${c}" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" ${a11y}>${body}</svg>`;
}

const findAt = args.indexOf('--find');
if (findAt !== -1) {
  const word = String(args[findAt + 1] || '').toLowerCase();
  const tags = JSON.parse(fs.readFileSync(path.join(here, 'tags.json'), 'utf8'));
  const hits = Object.keys(icons).filter(n => n.includes(word) || (tags[n] || '').includes(word));
  console.log(hits.length ? hits.join('\n') : 'No icon matches "' + word + '".');
} else if (args[0] === '--js') {
  const out = {};
  for (const name of args.slice(1)) {
    const s = svg(name);
    if (!s) { console.error('No icon named "' + name + '". Try --find.'); process.exitCode = 1; continue; }
    out[name] = s;
  }
  console.log('const ICONS = ' + JSON.stringify(out, null, 2) + ';');
} else if (args.length) {
  for (const name of args) {
    const s = svg(name);
    if (!s) { console.error('No icon named "' + name + '". Try: node icon.mjs --find ' + name); process.exitCode = 1; continue; }
    console.log(s);
  }
} else {
  console.log('Usage: node icon.mjs <name> [--size 24] [--stroke 2] [--class x] [--label "text"] | --find <word> | --js <names...>');
}
