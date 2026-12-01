// Простий локальний сервер без залежностей: node scripts/serve.mjs [тека] [порт]
// npm run dev відкриває корінь проєкту на http://localhost:5173
// Адреси /api/* обслуговує той самий застосунок, що й Netlify Function, але дані лежать у теці .data/
// (ADMIN_TOKEN для адмін-API — зі змінної середовища, локально за замовчуванням «dev-admin-token»).
import { createServer } from 'node:http';
import { buildApp } from '../server/index.js';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, resolve, sep } from 'node:path';

const root = resolve(process.argv[2] || '.');
const port = Number(process.argv[3]) || 5173;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
};

const api = await buildApp('file', {
  ADMIN_TOKEN: process.env.ADMIN_TOKEN ?? 'dev-admin-token',
  IP_SALT: process.env.IP_SALT,
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
}, { dir: resolve('.data') });

// Node-запит → стандартний Request → застосунок → Response → Node-відповідь
async function serveApi(req, res) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const request = new Request(new URL(req.url, `http://${req.headers.host}`), {
    method: req.method,
    headers: Object.entries(req.headers).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : [[k, v]])),
    body: hasBody && chunks.length ? Buffer.concat(chunks) : undefined,
  });
  const response = await api(request, { ip: req.socket.remoteAddress });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

createServer(async (req, res) => {
  if (req.url.startsWith('/api/')) {
    serveApi(req, res).catch((error) => {
      console.error(error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    return;
  }
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  let file = resolve(join(root, pathname));
  // не віддаємо нічого поза текою сайту
  if (file !== root && !file.startsWith(root + sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    const body = await readFile(join(root, '404.html')).catch(() => 'Not found');
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(body);
  }
}).listen(port, () => console.log(`http://localhost:${port}  (${root})`));
