// Turns dist/index.html into pending.html: adds a hash-based Content Security Policy,
// fails on any web URL that is not a W3C namespace identifier, and reports the size.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let html = readFileSync(path.join(root, 'dist/index.html'), 'utf8');

const sha = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
// Any case and `</script >` too, so no inline script can be left out of the hash list.
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/gi)].map((m) => m[1]);
const styles = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\b[^>]*>/gi)].map((m) => m[1]);
if (scripts.length === 0) throw new Error('no inline script found');
if (/<script\b[^>]*\bsrc\s*=/i.test(html) || /<link\b[^>]*rel\s*=\s*"?stylesheet/i.test(html)) throw new Error('external script or stylesheet left in the build');

// Script and style hashes instead of 'unsafe-inline'. Fonts and the logo are data: URIs; three.js
// canvas textures need nothing. No network of any kind: connect-src 'none'.
const csp = [
  "default-src 'none'",
  `script-src ${scripts.map(sha).join(' ')}`,
  `style-src ${styles.map(sha).join(' ')}`,
  'img-src data: blob:',
  'font-src data:',
  "connect-src 'none'",
  "media-src 'none'",
  "object-src 'none'",
  "worker-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
if (!html.includes('<!--CSP-->')) throw new Error('CSP placeholder missing from index.html');
html = html.replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${csp}">`);

// URL scheme check: only W3C namespace identifiers may appear.
const ALLOWED = new Set([
  'http://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xhtml',
  'http://www.w3.org/1999/xlink',
  'http://www.w3.org/1998/Math/MathML',
  'http://www.w3.org/XML/1998/namespace',
  'http://www.w3.org/2000/xmlns/',
]);
const bad = [];
for (const m of html.matchAll(/https?:\/\/[^\s"'`<>)\\]*/g)) {
  if (!ALLOWED.has(m[0])) bad.push(`${m[0]}  …${html.slice(Math.max(0, m.index - 40), m.index + 60).replace(/\s+/g, ' ')}…`);
}
if (bad.length) { console.error(`Disallowed URLs in the build:\n${bad.join('\n')}`); process.exit(1); }

// --open: the general edition (vite build --mode open). It must carry no SVG logo.
const open = process.argv.includes('--open');
if (open && /svg\+xml/.test(html)) { console.error('general edition: an SVG logo is still in the build'); process.exit(1); }
const out = path.join(root, open ? 'pending-open.html' : 'pending.html');
writeFileSync(out, html);
const bytes = Buffer.byteLength(html);
// Budget: under 3 MB.
console.log(`${path.basename(out)}: ${(bytes / 1024 / 1024).toFixed(2)} MB (${bytes} bytes); budget 3 MB`);
if (bytes > 3 * 1024 * 1024) { console.error('over the 3 MB budget'); process.exit(1); }
