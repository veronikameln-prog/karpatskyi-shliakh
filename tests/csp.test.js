// Політика безпеки сторінок (scripts/csp.mjs): нічого зайвого не дозволено, нічого потрібного не заборонено.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { buildCsp } from '../scripts/csp.mjs';

const root = new URL('../', import.meta.url);
const pages = readdirSync(root).filter((f) => f.endsWith('.html')).map((f) => readFileSync(new URL(f, root), 'utf8'));
const csp = buildCsp(pages);
const scripts = csp.split('; ').find((d) => d.startsWith('script-src'));

test('CSP: чужі вбудовані скрипти заборонено', () => {
  assert.doesNotMatch(scripts, /'unsafe-inline'|'unsafe-eval'|\*/);
  assert.match(csp, /object-src 'none'/);
});

test('CSP: хеш вбудованого скрипта не залежить від переносів рядків', () => {
  assert.equal(buildCsp(['<script>a\r\nb</script>']), buildCsp(['<script>a\nb</script>']));
});

test('CSP: кожен зовнішній скрипт зі сторінок і модулів дозволено', () => {
  const modules = readdirSync(new URL('src/js/', root)).map((f) => readFileSync(new URL(`src/js/${f}`, root), 'utf8'));
  const used = [
    ...pages.flatMap((html) => [...html.matchAll(/<script src="(https:[^"]+)"/g)].map((m) => m[1])),
    ...modules.flatMap((js) => [...js.matchAll(/(?:from |import\()'(https:[^']+)'/g)].map((m) => m[1])),
  ];
  assert.ok(used.length >= 2);
  for (const url of used) assert.ok(scripts.includes(url), url);
});
