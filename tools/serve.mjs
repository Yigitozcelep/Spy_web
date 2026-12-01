#!/usr/bin/env node
// Spy — bağımlılıksız statik dosya sunucusu (app/ klasörünü yayınlar).
// Kullanım: node tools/serve.mjs            (http://127.0.0.1:4173/)
//           PORT=8080 node tools/serve.mjs
//           HOST=0.0.0.0 node tools/serve.mjs   (aynı ağdaki telefondan denemek için)
// `npm run serve` ve Playwright'ın webServer ayarı bunu kullanır.

import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const PORT = Number.parseInt(process.env.PORT ?? '', 10) || 4173;
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

function sendText(res, status, text, extraHeaders = {}) {
  const body = Buffer.from(text + '\n', 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(res.req.method === 'HEAD' ? undefined : body);
}

/** İstek yolunu ROOT altındaki mutlak dosya yoluna çevirir; kök dışına çıkıyorsa null. */
function resolveRequestPath(rawUrl) {
  let pathname = String(rawUrl || '/');
  const cut = pathname.search(/[?#]/);
  if (cut !== -1) pathname = pathname.slice(0, cut);
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    return null; // bozuk %-kodlama
  }
  if (pathname.includes('\0') || pathname.includes('\\')) return null;
  if (!pathname.startsWith('/')) return null;
  // ".." parçası içeren her isteği reddet (normalize edilip kökte kalsa bile).
  if (pathname.split('/').includes('..')) return null;
  const abs = path.resolve(ROOT, '.' + pathname);
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) return null;
  return abs;
}

async function handle(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, '405 Method Not Allowed', { Allow: 'GET, HEAD' });
    return;
  }
  let file = resolveRequestPath(req.url);
  if (file === null) {
    sendText(res, 403, '403 Forbidden');
    return;
  }
  let info;
  try {
    info = await stat(file);
    if (info.isDirectory()) {
      file = path.join(file, 'index.html');
      info = await stat(file);
    }
  } catch {
    sendText(res, 404, '404 Not Found');
    return;
  }
  if (!info.isFile()) {
    sendText(res, 404, '404 Not Found');
    return;
  }
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': info.size,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(file);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

const server = createServer((req, res) => {
  handle(req, res).catch(() => {
    if (!res.headersSent) sendText(res, 500, '500 Internal Server Error');
    else res.destroy();
  });
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} kullanımda. Başka bir port dene: PORT=${PORT + 1} npm run serve`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' || HOST === '::' ? 'localhost' : HOST;
  console.log(`Spy: http://${shown}:${PORT}/  (kök: app/)  — durdurmak için Ctrl+C`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    server.closeAllConnections?.();
  });
}
