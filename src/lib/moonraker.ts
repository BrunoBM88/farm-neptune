// Conexão com uma impressora Moonraker (um WebSocket JSON-RPC por impressora).
// Tudo passa pelo proxy do próprio painel em /mr/<host>/..., então o navegador
// nunca fala direto com a impressora (sem problemas de CORS).
import { uid } from './uid';
import type { ConnState, FileMeta, KlipperObjects, PrinterConfig, PrinterSnapshot, QueueItem } from './types';

const SUBSCRIBE = {
  print_stats: null,
  virtual_sdcard: ['progress'],
  extruder: ['temperature', 'target'],
  heater_bed: ['temperature', 'target'],
  webhooks: null,
  gcode_move: ['gcode_position'],
};

const BACKOFF = [1, 2, 4, 8, 15, 30];
const RPC_TIMEOUT = 120_000;

export class MoonrakerError extends Error {
  constructor(message: string, public code?: number) {
    super(message);
  }
}

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; timer: number };

function isObj(v: unknown): v is Record<string, any> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function deepMerge(target: Record<string, any>, src: Record<string, any>) {
  for (const [k, v] of Object.entries(src)) {
    if (isObj(v) && isObj(target[k])) deepMerge(target[k], v);
    else target[k] = isObj(v) ? structuredClone(v) : v;
  }
}
const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export class PrinterConnection {
  readonly id: string;
  readonly base: string;
  private ws: WebSocket | null = null;
  private rpcId = 0;
  private pending = new Map<number, Pending>();
  private attempt = 0;
  private stopped = false;
  private retryTimer: number | undefined;
  private pollTimer: number | undefined;
  private metaCache = new Map<string, Promise<FileMeta | null>>();

  // estado mutável; a UI só vê cópias via snapshot()
  private conn: ConnState = 'connecting';
  private klippy = 'disconnected';
  private objects: KlipperObjects = {};
  private meta: FileMeta | null = null;
  private queue: QueueItem[] = [];
  private queueMode: 'server' | 'local' = 'server';
  private queueMeta: Record<string, FileMeta | null> = {};
  private bedCleared = false;
  private reconnectAt: number | null = null;
  private lastError: string | null = null;

  constructor(public readonly cfg: PrinterConfig, private onChange: () => void) {
    this.id = cfg.host;
    this.base = `/mr/${encodeURIComponent(cfg.host)}`;
  }

  // ------------------------------------------------------------------ ciclo de vida
  start() {
    this.stopped = false;
    this.connect();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearInterval(this.pollTimer);
    this.ws?.close();
    this.ws = null;
  }

  private connect() {
    if (this.stopped) return;
    this.conn = 'connecting';
    this.reconnectAt = null;
    this.changed();
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}${this.base}/websocket`);
    this.ws = ws;
    ws.onopen = () => {
      this.attempt = 0;
      this.conn = 'open';
      this.lastError = null;
      this.changed();
      void this.init();
    };
    ws.onmessage = (ev) => this.onMessage(ev.data);
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.conn = 'closed';
      this.klippy = 'disconnected';
      clearInterval(this.pollTimer);
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new MoonrakerError('Conexão com a impressora caiu'));
      }
      this.pending.clear();
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect() {
    if (this.stopped) return;
    const delay = BACKOFF[Math.min(this.attempt, BACKOFF.length - 1)] * 1000;
    this.attempt++;
    this.reconnectAt = Date.now() + delay;
    this.changed();
    this.retryTimer = window.setTimeout(() => this.connect(), delay);
  }

  private async init() {
    await this.refreshQueue(true);
    await this.checkKlippy();
  }

  /** Lê server.info; se o Klippy estiver conectado, assina os objetos. Senão, tenta de novo a cada 2 s. */
  private async checkKlippy() {
    clearInterval(this.pollTimer);
    try {
      const info = await this.rpc('server.info');
      this.klippy = info.klippy_connected ? info.klippy_state : 'disconnected';
      this.changed();
      if (info.klippy_connected && info.klippy_state !== 'startup') {
        await this.subscribe();
        return;
      }
    } catch {
      /* cai no poll abaixo */
    }
    if (this.conn === 'open') this.pollTimer = window.setInterval(() => void this.checkKlippy(), 2000);
  }

  private async subscribe() {
    const res = await this.rpc('printer.objects.subscribe', { objects: SUBSCRIBE });
    this.objects = structuredClone(res.status ?? {});
    if (this.klippy === 'disconnected' || this.klippy === 'startup') this.klippy = 'ready';
    this.changed();
    void this.loadCurrentMeta();
  }

  // ------------------------------------------------------------------ mensagens
  private onMessage(data: string) {
    let msg: any;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (msg.id != null && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id)!;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new MoonrakerError(msg.error.message ?? 'Erro do Moonraker', msg.error.code));
      else p.resolve(msg.result);
      return;
    }
    switch (msg.method) {
      case 'notify_status_update': {
        const prevState = this.objects.print_stats?.state;
        const prevFile = this.objects.print_stats?.filename;
        deepMerge(this.objects as Record<string, any>, msg.params?.[0] ?? {});
        const ps = this.objects.print_stats;
        if (ps?.state !== prevState) this.bedCleared = false;
        if (ps?.filename !== prevFile) void this.loadCurrentMeta();
        this.changed();
        break;
      }
      case 'notify_klippy_ready':
        this.klippy = 'ready';
        void this.subscribe().catch(() => this.checkKlippy());
        break;
      case 'notify_klippy_shutdown':
        this.klippy = 'shutdown';
        // os objetos chegam por notify_status_update; reconsultamos por garantia
        void this.rpc('printer.objects.query', { objects: { webhooks: null, print_stats: null } })
          .then((r) => {
            deepMerge(this.objects as Record<string, any>, r.status ?? {});
            this.changed();
          })
          .catch(() => {});
        this.changed();
        break;
      case 'notify_klippy_disconnected':
        this.klippy = 'disconnected';
        this.changed();
        clearInterval(this.pollTimer);
        this.pollTimer = window.setInterval(() => void this.checkKlippy(), 2000);
        break;
      case 'notify_job_queue_changed':
        void this.refreshQueue(false);
        break;
    }
  }

  rpc(method: string, params?: Record<string, unknown>, timeout = RPC_TIMEOUT): Promise<any> {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.reject(new MoonrakerError('Impressora offline'));
    const id = ++this.rpcId;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new MoonrakerError(`Sem resposta da impressora (${method})`));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ jsonrpc: '2.0', method, params: params ?? {}, id }));
    });
  }

  private async http(method: string, path: string): Promise<any> {
    let res: Response;
    try {
      res = await fetch(this.base + path, { method });
    } catch {
      throw new MoonrakerError('Sem conexão com o painel');
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new MoonrakerError(body?.error?.message ?? `HTTP ${res.status}`, res.status);
    return body.result ?? body;
  }

  // ------------------------------------------------------------------ metadata e miniaturas
  fileMeta(filename: string): Promise<FileMeta | null> {
    let p = this.metaCache.get(filename);
    if (!p) {
      p = this.rpc('server.files.metadata', { filename })
        .then((m: any): FileMeta => {
          const thumbs: { width: number; height: number; relative_path: string }[] = m.thumbnails ?? [];
          const best = thumbs.reduce<(typeof thumbs)[number] | null>(
            (a, t) => (!a || t.width * t.height > a.width * a.height ? t : a),
            null,
          );
          const dir = filename.includes('/') ? filename.slice(0, filename.lastIndexOf('/') + 1) : '';
          return {
            filename,
            estimated_time: m.estimated_time,
            layer_height: m.layer_height,
            first_layer_height: m.first_layer_height,
            object_height: m.object_height,
            layer_count: m.layer_count,
            filament_total: m.filament_total,
            thumbUrl: best ? `${this.base}/server/files/gcodes/${encodePath(dir + best.relative_path)}` : null,
          };
        })
        .catch(() => {
          this.metaCache.delete(filename); // tenta de novo numa próxima vez
          return null;
        });
      this.metaCache.set(filename, p);
    }
    return p;
  }

  private async loadCurrentMeta() {
    const fn = this.objects.print_stats?.filename;
    if (!fn) {
      this.meta = null;
      this.changed();
      return;
    }
    const m = await this.fileMeta(fn);
    if (this.objects.print_stats?.filename === fn) {
      this.meta = m;
      this.changed();
    }
  }

  // ------------------------------------------------------------------ fila
  private localKey() {
    return `farm.queue.${this.cfg.host}`;
  }
  private saveLocal() {
    try {
      localStorage.setItem(this.localKey(), JSON.stringify(this.queue));
    } catch {
      /* ignora */
    }
  }

  private async refreshQueue(detect: boolean) {
    if (detect || this.queueMode === 'server') {
      try {
        const st = await this.rpc('server.job_queue.status');
        this.queueMode = 'server';
        this.queue = (st.queued_jobs ?? []).map((j: any) => ({ id: String(j.job_id), filename: j.filename }));
      } catch (e) {
        if (!detect) throw e;
        // Moonraker sem [job_queue]: fila mantida no navegador
        this.queueMode = 'local';
        try {
          this.queue = JSON.parse(localStorage.getItem(this.localKey()) ?? '[]');
        } catch {
          this.queue = [];
        }
      }
    }
    this.changed();
    for (const q of this.queue) {
      if (!(q.filename in this.queueMeta)) {
        this.queueMeta[q.filename] = null;
        void this.fileMeta(q.filename).then((m) => {
          this.queueMeta = { ...this.queueMeta, [q.filename]: m };
          this.changed();
        });
      }
    }
  }

  async enqueue(filenames: string[]) {
    if (!filenames.length) return;
    if (this.queueMode === 'server') {
      await this.rpc('server.job_queue.post_job', { filenames });
      await this.refreshQueue(false);
    } else {
      this.queue = [...this.queue, ...filenames.map((f) => ({ id: uid(), filename: f }))];
      this.saveLocal();
      await this.refreshQueue(false);
    }
  }

  async removeJob(id: string) {
    if (this.queueMode === 'server') {
      await this.rpc('server.job_queue.delete_job', { job_ids: [id] });
      await this.refreshQueue(false);
    } else {
      this.queue = this.queue.filter((q) => q.id !== id);
      this.saveLocal();
      this.changed();
    }
  }

  /** A API não reordena: remove tudo e readiciona na nova ordem. */
  async moveUp(index: number) {
    if (index <= 0 || index >= this.queue.length) return;
    const order = this.queue.map((q) => q.filename);
    [order[index - 1], order[index]] = [order[index], order[index - 1]];
    if (this.queueMode === 'server') {
      await this.rpc('server.job_queue.delete_job', { all: true });
      await this.rpc('server.job_queue.post_job', { filenames: order });
      await this.refreshQueue(false);
    } else {
      const a = [...this.queue];
      [a[index - 1], a[index]] = [a[index], a[index - 1]];
      this.queue = a;
      this.saveLocal();
      this.changed();
    }
  }

  async startNext() {
    const first = this.queue[0];
    if (!first) throw new MoonrakerError('Fila vazia');
    if (this.queueMode === 'server') {
      await this.rpc('server.job_queue.start');
      await this.refreshQueue(false);
    } else {
      await this.startQueued(first);
    }
    this.bedCleared = false;
  }

  async startQueued(item: QueueItem) {
    await this.startFile(item.filename);
    await this.removeJob(item.id);
  }

  // ------------------------------------------------------------------ comandos
  pause() {
    return this.rpc('printer.print.pause');
  }
  resume() {
    return this.rpc('printer.print.resume');
  }
  cancel() {
    return this.rpc('printer.print.cancel');
  }
  startFile(filename: string) {
    return this.rpc('printer.print.start', { filename });
  }
  firmwareRestart() {
    return this.rpc('printer.firmware_restart');
  }
  setTemp(heater: 'extruder' | 'heater_bed', target: number) {
    return this.rpc('printer.gcode.script', { script: `SET_HEATER_TEMPERATURE HEATER=${heater} TARGET=${Math.round(target)}` });
  }
  /** M112 por HTTP: não depende do WebSocket estar de pé. */
  emergencyStop() {
    return this.http('POST', '/printer/emergency_stop');
  }

  markBedCleared() {
    this.bedCleared = true;
    this.changed();
  }

  upload(file: File, opts: { print?: boolean; onProgress?: (loaded: number, total: number) => void } = {}): Promise<void> {
    return new Promise((resolve, reject) => {
      const form = new FormData();
      form.append('root', 'gcodes');
      if (opts.print) form.append('print', 'true');
      form.append('file', file, file.name);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${this.base}/server/files/upload`);
      xhr.upload.onprogress = (e) => opts.onProgress?.(e.loaded, e.total);
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          this.metaCache.delete(file.name);
          delete this.queueMeta[file.name];
          resolve();
        } else {
          let msg = `HTTP ${xhr.status}`;
          try {
            msg = JSON.parse(xhr.responseText)?.error?.message ?? msg;
          } catch {
            /* mantém */
          }
          reject(new MoonrakerError(`Upload falhou em ${this.cfg.name}: ${msg}`));
        }
      };
      xhr.onerror = () => reject(new MoonrakerError(`Upload falhou em ${this.cfg.name}: sem conexão`));
      xhr.send(form);
    });
  }

  // ------------------------------------------------------------------ snapshot
  private changed() {
    this.onChange();
  }

  snapshot(): PrinterSnapshot {
    return {
      id: this.id,
      name: this.cfg.name,
      host: this.cfg.host,
      conn: this.conn,
      klippy: this.klippy,
      objects: structuredClone(this.objects),
      meta: this.meta,
      queue: [...this.queue],
      queueMode: this.queueMode,
      queueMeta: { ...this.queueMeta },
      bedCleared: this.bedCleared,
      reconnectAt: this.reconnectAt,
      lastError: this.lastError,
    };
  }
}
