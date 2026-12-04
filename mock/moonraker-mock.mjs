// Simulador de Moonraker para testar o painel sem impressoras reais.
// Sobe 8 "impressoras" em 127.0.0.1:7201..7208 (a 6ª fica fora do ar de propósito,
// para testar o estado Offline; ela "liga" depois de 40 s).
// Implementa o subconjunto da API usado pelo painel: WebSocket JSON-RPC
// (printer.objects.subscribe, notify_status_update, comandos de impressão, job_queue,
// server.files.metadata) e HTTP (upload, emergency_stop, arquivos de miniatura).
// Opções: MOCK_SPEED (padrão 30 = 30 s de impressão por segundo real).
import http from 'node:http';
import { WebSocketServer } from 'ws';

const SPEED = Number(process.env.MOCK_SPEED || 30);
const BASE_PORT = Number(process.env.MOCK_BASE_PORT || 7201);
const H = 3600, M = 60;

const COLORS = ['#9184d9', '#7fc8a9', '#e3a76f', '#6fb3e3', '#d98484', '#c9d36f', '#b484d9', '#84d9c9'];
function thumbSvg(seed) {
  const c = COLORS[seed % COLORS.length];
  const k = (seed * 37) % 5;
  const shapes = [
    `<path d="M80 180 Q100 40 160 30 Q220 40 240 180 Z" fill="${c}"/>`,
    `<rect x="60" y="80" width="200" height="110" rx="8" fill="${c}"/><rect x="80" y="60" width="160" height="30" rx="6" fill="${c}" opacity=".7"/>`,
    `<circle cx="160" cy="120" r="80" fill="${c}"/><circle cx="160" cy="120" r="30" fill="#161826"/>`,
    `<polygon points="160,30 260,190 60,190" fill="${c}"/>`,
    `<rect x="70" y="50" width="180" height="140" rx="20" fill="${c}"/><rect x="100" y="80" width="120" height="20" fill="#161826" opacity=".5"/>`,
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240">${shapes[k]}</svg>`;
}

function fileMeta(name, estimated, filamentM, layers, seed, png) {
  const layer_height = 0.2;
  return {
    filename: name, size: 1_000_000 + seed * 1000, modified: Date.now() / 1000,
    slicer: 'OrcaSlicer', estimated_time: estimated, layer_height, first_layer_height: 0.2,
    object_height: +(layers * layer_height).toFixed(2), layer_count: layers,
    filament_total: filamentM * 1000,
    thumbnails: [
      { width: 32, height: 32, size: 900, relative_path: `.thumbs/${name.replace(/\.gcode$/, '')}-32x32.${png ? 'png' : 'svg'}` },
      { width: 300, height: 300, size: 9000, relative_path: `.thumbs/${name.replace(/\.gcode$/, '')}-300x300.${png ? 'png' : 'svg'}` },
    ],
    _seed: seed, _png: png || null,
  };
}

const SCENARIOS = [
  { st: 'printing', file: ['vaso_espiral_PETG.gcode', 5 * H + 20 * M, 41, 1240], pct: .62, noz: 240, bed: 80, queue: [['clip_cabo_x40.gcode', 65 * M, 6, 120]] },
  { st: 'printing', file: ['organizador_gaveta_x4.gcode', 9 * H + 10 * M, 88, 640], pct: .18, noz: 220, bed: 60, queue: [] },
  { st: 'paused', file: ['miniatura_dragao_0.12mm.gcode', 6 * H + 45 * M, 12, 1580], pct: .47, noz: 215, bed: 60, queue: [['base_dragao.gcode', 80 * M, 8, 200]] },
  { st: 'printing', file: ['engrenagem_m2_PLA.gcode', 2 * H + 30 * M, 18, 210], pct: .91, noz: 220, bed: 60, queue: [] },
  { st: 'standby', file: null, queue: [['tampa_caixa_eletrica.gcode', 3 * H + 10 * M, 22, 300], ['chaveiro_logo_x24.gcode', 2 * H + 5 * M, 9, 30]] },
  { st: 'printing', file: ['base_luminaria_PLA.gcode', 7 * H + 5 * M, 64, 900], pct: .05, noz: 220, bed: 60, queue: [], offlineFor: 40 },
  { st: 'error', file: ['suporte_monitor_PETG.gcode', 4 * H, 52, 520], pct: .33, queue: [], shutdown: "MCU 'mcu' shutdown: Timer too close\nOnce the underlying issue is corrected, use the \"FIRMWARE_RESTART\" command to reset the firmware, reload the config, and restart the host software." },
  { st: 'complete', file: ['caixa_som_painel_frontal.gcode', 3 * H + 40 * M, 30, 380], pct: 1, queue: [['caixa_som_painel_traseiro.gcode', 3 * H + 25 * M, 28, 360]] },
];

let seedCounter = 0;
let jobCounter = 1000;

class MockPrinter {
  constructor(idx, sc) {
    this.idx = idx;
    this.port = BASE_PORT + idx;
    this.clients = new Set();
    this.files = new Map();
    this.queue = [];
    this.queueState = 'paused';
    this.klippy = 'ready';
    const add = ([name, est, fil, layers]) => {
      const m = fileMeta(name, est, fil, layers, seedCounter++);
      this.files.set(name, m);
      return m;
    };
    let cur = null;
    if (sc.file) cur = add(sc.file);
    for (const q of sc.queue) { add(q); this.queue.push({ filename: q[0], job_id: String(++jobCounter), time_added: Date.now() / 1000 }); }
    const dur = cur ? cur.estimated_time * (sc.pct || 0) : 0;
    this.targets = { extruder: sc.noz || 0, heater_bed: sc.bed || 0 };
    this.s = {
      print_stats: {
        state: sc.st === 'error' ? 'printing' : sc.st, filename: cur ? cur.filename : '', print_duration: dur, total_duration: dur * 1.02,
        filament_used: cur ? (cur.filament_total * (sc.pct || 0)) : 0, message: '',
        info: { current_layer: null, total_layer: null },
      },
      virtual_sdcard: { progress: sc.pct || 0, is_active: sc.st === 'printing', file_position: 0 },
      extruder: { temperature: sc.noz || 26, target: sc.noz || 0 },
      heater_bed: { temperature: sc.bed || 25, target: sc.bed || 0 },
      webhooks: { state: 'ready', state_message: 'Printer is ready' },
      toolhead: { position: [0, 0, 0, 0] },
      gcode_move: { gcode_position: [120, 120, cur ? +(cur.object_height * (sc.pct || 0)).toFixed(2) : 0, 0] },
    };
    if (sc.shutdown) this.shutdown(sc.shutdown, false);
    this.offlineUntil = sc.offlineFor ? Date.now() + sc.offlineFor * 1000 : 0;
  }

  // ---------- comunicação ----------
  send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
  broadcast(method, params) { for (const ws of this.clients) this.send(ws, { jsonrpc: '2.0', method, params }); }
  notifyStatus(delta) { this.broadcast('notify_status_update', [delta, Date.now() / 1000]); }
  notifyQueue(action) {
    this.broadcast('notify_job_queue_changed', [{ action, updated_queue: this.queueStatus().queued_jobs, queue_state: this.queueState }]);
  }
  queueStatus() {
    const now = Date.now() / 1000;
    return { queued_jobs: this.queue.map((j) => ({ ...j, time_in_queue: now - j.time_added })), queue_state: this.queueState };
  }

  // ---------- simulação ----------
  shutdown(msg, notify = true) {
    this.s.webhooks = { state: 'shutdown', state_message: msg };
    this.targets = { extruder: 0, heater_bed: 0 };
    this.s.extruder.target = 0; this.s.heater_bed.target = 0;
    if (this.s.print_stats.state === 'printing' || this.s.print_stats.state === 'paused') {
      this.s.print_stats.state = 'error';
      this.s.print_stats.message = msg;
    }
    if (notify) {
      this.broadcast('notify_klippy_shutdown');
      this.notifyStatus({ webhooks: this.s.webhooks, print_stats: { state: this.s.print_stats.state, message: this.s.print_stats.message }, extruder: { target: 0 }, heater_bed: { target: 0 } });
    }
  }

  firmwareRestart() {
    this.klippy = 'disconnected';
    this.broadcast('notify_klippy_disconnected');
    setTimeout(() => {
      this.klippy = 'ready';
      this.s.webhooks = { state: 'ready', state_message: 'Printer is ready' };
      Object.assign(this.s.print_stats, { state: 'standby', filename: '', print_duration: 0, total_duration: 0, filament_used: 0, message: '' });
      this.s.virtual_sdcard.progress = 0;
      this.s.gcode_move.gcode_position[2] = 0;
      this.broadcast('notify_klippy_ready');
    }, 2500);
  }

  startPrint(filename) {
    if (this.s.webhooks.state !== 'ready') throw rpcError(400, 'Klippy não está pronto');
    const ps = this.s.print_stats.state;
    if (ps === 'printing' || ps === 'paused') throw rpcError(400, 'Impressão já em andamento');
    const meta = this.files.get(filename);
    if (!meta) throw rpcError(404, `Arquivo não encontrado: ${filename}`);
    Object.assign(this.s.print_stats, { state: 'printing', filename, print_duration: 0, total_duration: 0, filament_used: 0, message: '' });
    this.s.virtual_sdcard.progress = 0;
    this.s.gcode_move.gcode_position[2] = 0;
    this.targets = { extruder: 220, heater_bed: 60 };
    this.s.extruder.target = 220; this.s.heater_bed.target = 60;
    this.notifyStatus({ print_stats: { ...this.s.print_stats }, virtual_sdcard: { progress: 0 }, extruder: { target: 220 }, heater_bed: { target: 60 } });
  }

  tick() {
    if (this.klippy !== 'ready') return;
    const s = this.s, ps = s.print_stats;
    const delta = {};
    if (ps.state === 'printing' && s.webhooks.state === 'ready') {
      const meta = this.files.get(ps.filename);
      const est = meta?.estimated_time || 2 * H;
      ps.print_duration = Math.min(est, ps.print_duration + SPEED);
      ps.total_duration += SPEED;
      const p = ps.print_duration / est;
      s.virtual_sdcard.progress = p;
      ps.filament_used = (meta?.filament_total || 0) * p;
      s.gcode_move.gcode_position[2] = +((meta?.object_height || 50) * p).toFixed(2);
      delta.print_stats = { print_duration: ps.print_duration, total_duration: ps.total_duration, filament_used: ps.filament_used };
      delta.virtual_sdcard = { progress: p };
      delta.gcode_move = { gcode_position: [...s.gcode_move.gcode_position] };
      if (p >= 1) {
        ps.state = 'complete';
        delta.print_stats.state = 'complete';
        this.targets = { extruder: 0, heater_bed: 0 };
        s.extruder.target = 0; s.heater_bed.target = 0;
        delta.extruder = { target: 0 }; delta.heater_bed = { target: 0 };
      }
    } else if (ps.state === 'paused') {
      ps.total_duration += SPEED;
      delta.print_stats = { total_duration: ps.total_duration };
    }
    for (const h of ['extruder', 'heater_bed']) {
      const t = this.targets[h];
      const cur = s[h].temperature;
      const amb = h === 'extruder' ? 26 : 25;
      const next = t ? cur + (t - cur) * 0.3 + (Math.random() - 0.5) * 0.8 : cur + (amb - cur) * 0.06;
      s[h].temperature = Math.round(next * 100) / 100;
      delta[h] = { ...(delta[h] || {}), temperature: s[h].temperature };
    }
    this.notifyStatus(delta);
  }

  // ---------- RPC ----------
  async rpc(method, p = {}) {
    const needKlippy = method.startsWith('printer.');
    if (needKlippy && this.klippy !== 'ready') throw rpcError(503, 'Klippy Disconnected');
    switch (method) {
      case 'server.info':
        return { klippy_connected: this.klippy === 'ready', klippy_state: this.klippy === 'ready' ? (this.s.webhooks.state === 'ready' ? 'ready' : this.s.webhooks.state) : 'disconnected', components: ['job_queue', 'file_manager'], moonraker_version: 'mock-0.9' };
      case 'server.connection.identify':
        return { connection_id: Math.floor(Math.random() * 1e9) };
      case 'printer.objects.subscribe':
      case 'printer.objects.query': {
        const status = {};
        for (const [name, fields] of Object.entries(p.objects || {})) {
          const obj = this.s[name];
          if (!obj) continue;
          status[name] = fields ? Object.fromEntries(fields.map((f) => [f, structuredClone(obj[f])])) : structuredClone(obj);
        }
        return { eventtime: Date.now() / 1000, status };
      }
      case 'printer.print.pause':
        if (this.s.print_stats.state !== 'printing') throw rpcError(400, 'Nenhuma impressão em andamento');
        await wait(600);
        this.s.print_stats.state = 'paused'; this.notifyStatus({ print_stats: { state: 'paused' } });
        return 'ok';
      case 'printer.print.resume':
        if (this.s.print_stats.state !== 'paused') throw rpcError(400, 'Impressão não está pausada');
        await wait(600);
        this.s.print_stats.state = 'printing'; this.notifyStatus({ print_stats: { state: 'printing' } });
        return 'ok';
      case 'printer.print.cancel': {
        const st = this.s.print_stats.state;
        if (st !== 'printing' && st !== 'paused') throw rpcError(400, 'Nada para cancelar');
        await wait(800);
        this.s.print_stats.state = 'cancelled';
        this.targets = { extruder: 0, heater_bed: 0 };
        this.s.extruder.target = 0; this.s.heater_bed.target = 0;
        this.notifyStatus({ print_stats: { state: 'cancelled' }, extruder: { target: 0 }, heater_bed: { target: 0 } });
        return 'ok';
      }
      case 'printer.print.start':
        this.startPrint(p.filename);
        return 'ok';
      case 'printer.emergency_stop':
        this.shutdown('Shutdown due to M112 command');
        return 'ok';
      case 'printer.firmware_restart':
        this.firmwareRestart();
        return 'ok';
      case 'printer.gcode.script': {
        const m = /SET_HEATER_TEMPERATURE\s+HEATER=(\w+)\s+TARGET=([\d.]+)/i.exec(p.script || '');
        if (!m) throw rpcError(400, `Comando desconhecido no simulador: ${p.script}`);
        const heater = m[1], target = Number(m[2]);
        if (!(heater in this.targets)) throw rpcError(400, `Heater desconhecido: ${heater}`);
        if (this.s.webhooks.state !== 'ready') throw rpcError(400, 'Klippy em shutdown');
        this.targets[heater] = target; this.s[heater].target = target;
        this.notifyStatus({ [heater]: { target } });
        return 'ok';
      }
      case 'server.files.metadata': {
        const meta = this.files.get(p.filename);
        if (!meta) throw rpcError(404, `Metadata not available for <${p.filename}>`);
        const { _seed, _png, ...pub } = meta;
        return pub;
      }
      case 'server.job_queue.status':
        return this.queueStatus();
      case 'server.job_queue.post_job': {
        const names = Array.isArray(p.filenames) ? p.filenames : String(p.filenames || '').split(',').filter(Boolean);
        for (const n of names) {
          if (!this.files.has(n)) throw rpcError(400, `Arquivo inválido: ${n}`);
          this.queue.push({ filename: n, job_id: String(++jobCounter), time_added: Date.now() / 1000 });
        }
        this.notifyQueue('jobs_added');
        return this.queueStatus();
      }
      case 'server.job_queue.delete_job': {
        if (p.all) this.queue = [];
        else {
          const ids = Array.isArray(p.job_ids) ? p.job_ids : String(p.job_ids || '').split(',');
          this.queue = this.queue.filter((j) => !ids.includes(j.job_id));
        }
        this.notifyQueue('jobs_removed');
        return this.queueStatus();
      }
      case 'server.job_queue.start': {
        const next = this.queue[0];
        if (next) {
          this.startPrint(next.filename);
          this.queue.shift();
          this.notifyQueue('job_loaded');
        }
        return this.queueStatus();
      }
      default:
        throw rpcError(-32601, `Method not found: ${method}`);
    }
  }

  // ---------- servidores ----------
  listen() {
    if (this.offlineUntil > Date.now()) {
      setTimeout(() => this.listen(), this.offlineUntil - Date.now());
      return;
    }
    const server = http.createServer((req, res) => this.http(req, res).catch((e) => {
      res.writeHead(e.code > 0 && e.code < 600 ? e.code : 500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { code: e.code, message: e.message } }));
    }));
    const wss = new WebSocketServer({ server, path: '/websocket' });
    wss.on('connection', (ws) => {
      this.clients.add(ws);
      ws.on('close', () => this.clients.delete(ws));
      ws.on('message', async (raw) => {
        let msg;
        try { msg = JSON.parse(raw.toString()); } catch { return; }
        try {
          const result = await this.rpc(msg.method, msg.params || {});
          this.send(ws, { jsonrpc: '2.0', id: msg.id, result });
        } catch (e) {
          this.send(ws, { jsonrpc: '2.0', id: msg.id, error: { code: e.code || 500, message: e.message } });
        }
      });
    });
    server.listen(this.port, '127.0.0.1', () => console.log(`  impressora ${this.idx + 1} → http://127.0.0.1:${this.port}`));
    setInterval(() => this.tick(), 1000);
  }

  async http(req, res) {
    const url = new URL(req.url, 'http://x');
    const json = (obj) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.method === 'GET' && url.pathname.startsWith('/server/files/gcodes/')) {
      const rel = decodeURIComponent(url.pathname.slice('/server/files/gcodes/'.length));
      const m = /^\.thumbs\/(.+)-(\d+)x(\d+)\.(svg|png)$/.exec(rel);
      const meta = m && this.files.get(m[1] + '.gcode');
      if (!meta) throw rpcError(404, 'Arquivo não encontrado');
      if (m[4] === 'png' && meta._png) { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(meta._png); }
      res.writeHead(200, { 'content-type': 'image/svg+xml' });
      return res.end(thumbSvg(meta._seed));
    }
    if (req.method === 'POST' && url.pathname === '/server/files/upload') {
      const body = await readBody(req);
      const parts = parseMultipart(body, req.headers['content-type'] || '');
      const file = parts.find((p) => p.filename);
      if (!file) throw rpcError(400, 'Campo "file" ausente');
      const name = file.filename;
      const text = file.data.subarray(0, 4e6).toString('latin1');
      const tail = file.data.subarray(Math.max(0, file.data.length - 2e5)).toString('latin1');
      const est = parseTime(text + tail) || 2 * H;
      const png = parseThumb(text);
      const layers = Math.round(30 + Math.random() * 400);
      this.files.set(name, fileMeta(name, est, Math.round(est / 400), layers, seedCounter++, png));
      const print = parts.find((p) => p.name === 'print')?.data.toString() === 'true';
      if (print) this.startPrint(name);
      return json({ item: { path: name, root: 'gcodes' }, print_started: print, action: 'create_file' });
    }
    if (req.method === 'POST' && url.pathname === '/printer/emergency_stop') {
      if (this.klippy !== 'ready') throw rpcError(503, 'Klippy Disconnected');
      this.shutdown('Shutdown due to M112 command');
      return json({ result: 'ok' });
    }
    if (url.pathname === '/server/info') return json({ result: await this.rpc('server.info') });
    throw rpcError(404, 'Not Found');
  }
}

function rpcError(code, message) { const e = new Error(message); e.code = code; return e; }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function parseMultipart(buf, ctype) {
  const b = /boundary=(?:"([^"]+)"|([^;]+))/.exec(ctype);
  if (!b) return [];
  const boundary = Buffer.from('--' + (b[1] || b[2]));
  const parts = [];
  let pos = buf.indexOf(boundary);
  while (pos !== -1) {
    const start = pos + boundary.length + 2;
    const next = buf.indexOf(boundary, start);
    if (next === -1) break;
    const part = buf.subarray(start, next - 2);
    const headEnd = part.indexOf('\r\n\r\n');
    const head = part.subarray(0, headEnd).toString();
    const name = /name="([^"]*)"/.exec(head)?.[1];
    const filename = /filename="([^"]*)"/.exec(head)?.[1];
    parts.push({ name, filename, data: part.subarray(headEnd + 4) });
    pos = next;
  }
  return parts;
}
function parseTime(txt) {
  const t1 = /;TIME:(\d+)/.exec(txt);
  if (t1) return +t1[1];
  const t2 = /estimated printing time[^=]*=\s*([^\n]+)/.exec(txt);
  if (!t2) return 0;
  const g = (u) => +((new RegExp('(\\d+)' + u).exec(t2[1]) || [0, 0])[1]);
  return g('d') * 86400 + g('h') * H + g('m') * M + g('s');
}
function parseThumb(txt) {
  const re = /; ?(?:thumbnail|thumbnail_PNG|png) begin (\d+)[x ](\d+)[^\n]*\n([\s\S]*?); ?(?:thumbnail|thumbnail_PNG|png) end/g;
  let m, best = 0, out = null;
  while ((m = re.exec(txt))) {
    const a = +m[1] * +m[2];
    if (a > best) { best = a; out = Buffer.from(m[3].replace(/[;\s]/g, ''), 'base64'); }
  }
  return out;
}

console.log(`Simulador de Moonraker (velocidade ${SPEED}x):`);
SCENARIOS.forEach((sc, i) => new MockPrinter(i, sc).listen());
