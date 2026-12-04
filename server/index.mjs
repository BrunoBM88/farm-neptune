// Servidor de produção: serve dist/ e o backend (proxy + /api/printers).
// Uso: npm run build && npm start   (PORT=8080 por padrão)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createFarm } from './farm.mjs';

const PORT = Number(process.env.PORT || 8080);
const DIST = path.resolve(process.env.DIST || 'dist');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.ttf': 'font/ttf', '.json': 'application/json', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/ não encontrado. Rode "npm run build" antes de "npm start".');
  process.exit(1);
}

const farm = createFarm();

function serveStatic(req, res) {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  let file = path.normalize(path.join(DIST, urlPath));
  if (!file.startsWith(DIST)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer((req, res) => farm.middleware(req, res, () => serveStatic(req, res)));
server.on('upgrade', farm.upgrade);
server.listen(PORT, () => {
  console.log(`Farm Neptune em http://localhost:${PORT}  (impressoras: ${farm.printersFile})`);
});
