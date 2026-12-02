// Наскрізні тести (Playwright): справжній браузер проходить сайт так, як людина.
// Сайт піднімається тут же (scripts/serve.mjs на 5173), а API має вже працювати на http://localhost:3001 —
// локально це npm run dev у репозиторії karpatskyi-shliakh-api, у CI його збирає й запускає workflow.
// Браузер — встановлений Chrome (channel: 'chrome'), тож окремо завантажувати Chromium не потрібно.
import { defineConfig } from '@playwright/test';

const CI = Boolean(process.env.CI);
// Порт сайту для тестів: за замовчуванням 5173; інший — якщо 5173 уже зайнятий (E2E_PORT=5174 npm run test:e2e).
// API пускає запити лише з адрес у своєму CORS_ORIGINS, тож новий порт треба додати й туди.
const PORT = Number(process.env.E2E_PORT) || 5173;

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.js',
  fullyParallel: false,
  workers: 1, // спільна база й ліміти API на одну адресу — тести йдуть по черзі
  retries: CI ? 1 : 0,
  forbidOnly: CI,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: 'chrome',
    locale: 'uk-UA',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `node scripts/serve.mjs . ${PORT}`,
    url: `http://localhost:${PORT}/index.html`,
    reuseExistingServer: !CI,
    timeout: 30_000,
  },
});
