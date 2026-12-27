// Content-Security-Policy: які скрипти, стилі й адреси дозволено сторінкам. Навіть якщо хтось підсуне в сторінку
// свій <script>, браузер його не виконає — а отже, не викраде вхід із localStorage.
// Вбудовані скрипти дозволено за хешем їхнього тексту, бібліотеки — лише за точною адресою файлу.
// Додаєш нову бібліотеку, карту чи сервіс — допиши його адресу тут.
import { createHash } from 'node:crypto';

const CDN = 'https://cdnjs.cloudflare.com/ajax/libs';
const API = 'https://karpatskyi-shliakh-api.onrender.com';
// Скрипт значка «Powered by Netlify», який Netlify сам додає на безкоштовному плані. Якщо Netlify його оновить,
// значок зникне, а в консолі буде новий хеш — заміни його тут.
const NETLIFY_BADGE = "'sha256-BkKP2XO6WOEc3kXOiLr2ZoY83hamalKjPY9xBcbXVuw='";
// Браузер рахує хеш після заміни CRLF на LF
const hash = (text) => `'sha256-${createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('base64')}'`;

/** @param {string[]} pages HTML усіх сторінок */
export function buildCsp(pages) {
  const collect = (pattern) => [...new Set(pages.flatMap((html) => [...html.matchAll(pattern)].map((m) => hash(m[1]))))];
  const inlineScripts = collect(/<script>([\s\S]*?)<\/script>/g);
  const handlers = collect(/\sonload="([^"]*)"/g);
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-hashes' ${[...inlineScripts, ...handlers, NETLIFY_BADGE].join(' ')} ${CDN}/leaflet/1.9.4/leaflet.min.js ${CDN}/three.js/0.160.0/three.module.min.js https://www.googletagmanager.com`,
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com ${CDN}/leaflet/1.9.4/leaflet.min.css`,
    "font-src 'self' https://fonts.gstatic.com",
    `img-src 'self' data: ${CDN}/leaflet/1.9.4/images/ https://*.tile.opentopomap.org https://tile.openstreetmap.org https://www.googletagmanager.com https://*.google-analytics.com`,
    `connect-src 'self' ${API} https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}
