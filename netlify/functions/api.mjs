// Netlify Function (формат v2: Web Request → Response). Обслуговує всі адреси /api/*.
// Сховище — Netlify Blobs; секрети (ADMIN_TOKEN, IP_SALT) задаються в Project configuration → Environment variables.

import { buildApp } from '../../server/index.js';

let appPromise;

export default async (request, context) => {
  // Застосунок створюємо один раз на «теплий» екземпляр функції, а не на кожен запит
  appPromise ??= buildApp('blobs', {
    ADMIN_TOKEN: Netlify.env.get('ADMIN_TOKEN'),
    IP_SALT: Netlify.env.get('IP_SALT'),
    ALLOWED_ORIGINS: Netlify.env.get('ALLOWED_ORIGINS'),
  }).catch((error) => {
    appPromise = undefined; // наступний запит спробує ще раз
    throw error;
  });
  let handle;
  try {
    handle = await appPromise;
  } catch (error) {
    console.error(JSON.stringify({ level: 'error', msg: 'storage init failed', error: error.message }));
    return Response.json(
      { error: { code: 'unavailable', message: 'Сервіс тимчасово недоступний. Спробуй трохи згодом.' } },
      { status: 503, headers: { 'Retry-After': '30', 'Cache-Control': 'no-store' } },
    );
  }
  return handle(request, { ip: context.ip });
};

export const config = {
  path: '/api/*',
};
