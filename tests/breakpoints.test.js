import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Межі в px не враховують розмір шрифту з налаштувань браузера: з великим шрифтом меню виїжджає за край екрана
test('межі розкладки задано в em, а не в px', () => {
  const css = readFileSync(new URL('../css/main.css', import.meta.url), 'utf8');
  assert.deepEqual(css.match(/\((?:min|max)-(?:width|height): ?[\d.]+px\)/g), null);
});
