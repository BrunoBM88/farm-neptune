// Backend do painel, usado tanto pelo Vite (dev) quanto por server/index.mjs (produção).
//  - GET/PUT /api/printers  → lê/grava printers.json
//  - /mr/<host>/<caminho>   → proxy HTTP e WebSocket para http://<host>:7125/<caminho>
// O proxy só aceita hosts listados em printers.json e remove o cabeçalho Origin,
// então não é preciso mexer em cors_domains no moonraker.conf de cada impressora.
import fs from 'node:fs';
import path from 'node:path';
import httpProxy from 'http-proxy';

const HOST_RE = /^[A-Za-z0-9.-]+(:\d{1,5})?$/;
const DEFAULT_PORT = 7125;

export function printersFilePath() {
  return path.resolve(process.env.PRINTERS_FILE || 'printers.json');
}

function ensurePrintersFile(file) {
  if (fs.existsSync(file)) return;
  const example = path.resolve('printers.example.json');
  fs.writeFileSync(file, fs.existsSync(example) ? fs.readFileSync(example) : '[]\n');
}

function readPrinters(file) {
  try {
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function validate(list) {
  if (!Array.isArray(list)) throw new Error('Esperado um array de impressoras.');
  if (list.length > 64) throw new Error('No máximo 64 impressoras.');
  const seen = new Set();
  return list.map((p, i) => {
    const name = String(p?.name ?? '').trim();
    const host = String(p?.host ?? '').trim();
    if (!name) throw new Error(`Impressora ${i + 1}: nome vazio.`);
    if (!HOST_RE.test(host)) throw new Error(`Impressora ${i + 1}: host inválido ("${host}"). Use IP ou IP:porta.`);
    if (seen.has(host)) throw new Error(`Host repetido: ${host}`);
    seen.add(host);
    return { name, host };
  });
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

export function createFarm({ printersFile = printersFilePath() } = {}) {
  ensurePrintersFile(printersFile);

  const proxy = httpProxy.createProxyServer({ changeOrigin: true, xfwd: false });
  const stripOrigin = (proxyReq) => {
    proxyReq.removeHeader('origin');
    proxyReq.removeHeader('referer');
  };
  proxy.on('proxyReq', stripOrigin);
  proxy.on('proxyReqWs', stripOrigin);
  proxy.on('error', (err, _req, res) => {
    const msg = `Impressora inacessível (${err.code || err.message})`;
    if (res && typeof res.writeHead === 'function') {
      if (!res.headersSent) sendJson(res, 502, { error: { code: 502, message: msg } });
      else res.end();
    } else if (res && typeof res.destroy === 'function') {
      res.destroy();
    }
  });

  function resolve(url) {
    const m = /^\/mr\/([^/?]+)(.*)$/.exec(url || '');
    if (!m) return null;
    const host = decodeURIComponent(m[1]);
    const allowed = readPrinters(printersFile).some((p) => p.host === host);
    if (!allowed || !HOST_RE.test(host)) return { forbidden: true };
    const target = `http://${host.includes(':') ? host : `${host}:${DEFAULT_PORT}`}`;
    return { target, path: m[2] || '/' };
  }

  function middleware(req, res, next) {
    const url = req.url || '';
    if (url === '/api/printers' || url.startsWith('/api/printers?')) {
      if (req.method === 'GET') return sendJson(res, 200, readPrinters(printersFile));
      if (req.method === 'PUT') {
        let body = '';
        req.on('data', (c) => {
          body += c;
          if (body.length > 1e6) req.destroy();
        });
        req.on('end', () => {
          try {
            const list = validate(JSON.parse(body));
            fs.writeFileSync(printersFile, JSON.stringify(list, null, 2) + '\n');
            sendJson(res, 200, list);
          } catch (e) {
            sendJson(res, 400, { error: { message: e.message } });
          }
        });
        return;
      }
      return sendJson(res, 405, { error: { message: 'Método não suportado' } });
    }
    const r = resolve(url);
    if (!r) return next();
    if (r.forbidden) return sendJson(res, 403, { error: { message: 'Host não está em printers.json' } });
    req.url = r.path;
    proxy.web(req, res, { target: r.target });
  }

  function upgrade(req, socket, head) {
    const r = resolve(req.url);
    if (!r) return; // outro listener (ex.: HMR do Vite) cuida
    if (r.forbidden) return socket.destroy();
    req.url = r.path;
    proxy.ws(req, socket, head, { target: r.target });
  }

  return { middleware, upgrade, printersFile };
}
