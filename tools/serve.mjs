#!/usr/bin/env node
// Spy — bağımlılıksız statik dosya sunucusu (app/ klasörünü yayınlar).
// Kullanım: node tools/serve.mjs            (http://127.0.0.1:4173/)
//           PORT=8080 node tools/serve.mjs
//           HOST=0.0.0.0 node tools/serve.mjs   (aynı ağdaki telefondan denemek için)
// `npm run serve` ve Playwright'ın webServer ayarı bunu kullanır.
//
// Testlerden modül olarak da kullanılabilir (içe aktarınca kendiliğinden başlamaz):
//   import { startServer } from '../../tools/serve.mjs';
//   const srv = await startServer({ port: 0 });   // port 0 = boş bir port seç
//   ... srv.url ...  await srv.close();            // kapatınca "internet kesilmiş" gibi olur

import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const DEFAULT_PORT = 4173;
const DEFAULT_HOST = '127.0.0.1';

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

/** İstek yolunu kök klasör altındaki mutlak dosya yoluna çevirir; kök dışına çıkıyorsa null. */
function resolveRequestPath(root, rawUrl) {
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
  const abs = path.resolve(root, '.' + pathname);
  if (abs !== root && !abs.startsWith(root + path.sep)) return null;
  return abs;
}

/** GitHub Pages / Netlify / Cloudflare Pages gibi: bulunamayan adreste kökteki 404.html (varsa) 404 koduyla gönderilir. */
async function sendNotFound(root, req, res) {
  const page = path.join(root, '404.html');
  try {
    const info = await stat(page);
    if (info.isFile()) {
      res.writeHead(404, {
        'Content-Type': MIME['.html'],
        'Content-Length': info.size,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = createReadStream(page);
      stream.on('error', () => res.destroy());
      stream.pipe(res);
      return;
    }
  } catch {
    /* 404.html yok */
  }
  sendText(res, 404, '404 Not Found');
}

async function handle(root, req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, '405 Method Not Allowed', { Allow: 'GET, HEAD' });
    return;
  }
  let file = resolveRequestPath(root, req.url);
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
    await sendNotFound(root, req, res);
    return;
  }
  if (!info.isFile()) {
    await sendNotFound(root, req, res);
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

/**
 * Sunucuyu başlatır.
 * @param {{ port?: number, host?: string, root?: string }} [options]
 * @returns {Promise<{ server: import('node:http').Server, port: number, host: string, url: string, close(): Promise<void> }>}
 */
export function startServer({ port = DEFAULT_PORT, host = DEFAULT_HOST, root = DEFAULT_ROOT } = {}) {
  const rootDir = path.resolve(root);
  const server = createServer((req, res) => {
    handle(rootDir, req, res).catch(() => {
      if (!res.headersSent) sendText(res, 500, '500 Internal Server Error');
      else res.destroy();
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      const actualPort = server.address().port;
      const shownHost = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
      resolve({
        server,
        port: actualPort,
        host,
        url: `http://${shownHost}:${actualPort}/`,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
            server.closeAllConnections?.(); // açık keep-alive bağlantıları da kes
          }),
      });
    });
  });
}

const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const port = Number.parseInt(process.env.PORT ?? '', 10) || DEFAULT_PORT;
  const host = process.env.HOST || DEFAULT_HOST;
  try {
    const running = await startServer({ port, host });
    console.log(`Spy: ${running.url}  (kök: app/)  — durdurmak için Ctrl+C`);
    for (const sig of ['SIGINT', 'SIGTERM']) {
      process.on(sig, () => {
        running.close().then(() => process.exit(0));
      });
    }
  } catch (err) {
    if (err && err.code === 'EADDRINUSE') {
      console.error(`Port ${port} kullanımda. Başka bir port dene: PORT=${port + 1} npm run serve`);
    } else {
      console.error(err);
    }
    process.exit(1);
  }
}
