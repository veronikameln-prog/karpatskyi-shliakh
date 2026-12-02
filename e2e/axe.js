// Перевірка доступності (axe-core) за правилами WCAG 2.1 рівнів A і AA.
// Знайдені порушення друкуються зрозумілим списком: правило, що не так і які саме елементи.
import AxeBuilder from '@axe-core/playwright';
import { expect } from './fixtures.js';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** Тема сайту, як її запам'ятовує src/js/theme.js; ставити до першого переходу на сторінку. */
export async function useTheme(page, theme) {
  await page.addInitScript((value) => localStorage.setItem('ks-theme', value), theme);
}

function describe(violations) {
  return violations
    .map((v) => {
      const nodes = v.nodes.map((n) => `    - ${n.target.join(' ')}\n      ${n.failureSummary.replace(/\n/g, '\n      ')}`).join('\n');
      return `• ${v.id} (${v.impact}): ${v.help}\n  ${v.helpUrl}\n${nodes}`;
    })
    .join('\n\n');
}

/**
 * Запускає axe на поточному стані сторінки. include — перевірити лише частину сторінки (наприклад, відкритий діалог).
 * Сторінка має бути «готова»: дані з API завантажені, анімації появи завершені.
 */
export async function expectNoA11yViolations(page, label, { include } = {}) {
  // Дані з API встигають прийти за кілька секунд; «тиші» в мережі може й не бути — карта довантажує тайли OpenStreetMap
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  // Поки картки «виринають» (data-reveal), текст напівпрозорий — axe порахував би хибно низький контраст
  await page.evaluate(async () => {
    await document.fonts.ready;
    const finite = document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity);
    // Не довше 3 с: анімація на прихованому чи призупиненому елементі може так і не завершитися
    const done = Promise.all(finite.map((a) => a.finished.catch(() => {})));
    await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 3000))]);
  });
  let builder = new AxeBuilder({ page }).withTags(TAGS);
  if (include) builder = builder.include(include);
  const { violations } = await builder.analyze();
  expect(violations.length, `${label}: порушення доступності\n\n${describe(violations)}\n`).toBe(0);
}
