// Store global: conexões com as impressoras + estado de UI compartilhado (toasts, botões ocupados).
// A UI re-renderiza no máximo a 2 Hz (as notificações do Moonraker chegam várias vezes por segundo).
import { useSyncExternalStore } from 'react';
import { MoonrakerError, PrinterConnection } from './moonraker';
import type { PrinterConfig, PrinterSnapshot } from './types';

export interface Toast {
  id: number;
  text: string;
  kind: 'error' | 'info';
}

export interface FarmState {
  loaded: boolean;
  loadError: string | null;
  configs: PrinterConfig[];
  printers: PrinterSnapshot[];
  busy: ReadonlySet<string>;
  toasts: Toast[];
  now: number;
}

const THROTTLE_MS = 500;

class FarmStore {
  private conns: PrinterConnection[] = [];
  private listeners = new Set<() => void>();
  private timer: number | undefined;
  private toastId = 0;
  private state: FarmState = { loaded: false, loadError: null, configs: [], printers: [], busy: new Set(), toasts: [], now: Date.now() };

  constructor() {
    // relógio para ETA e contagem de reconexão, mesmo sem mensagens novas
    window.setInterval(() => this.schedule(), 1000);
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  get = () => this.state;

  private emit() {
    this.timer = undefined;
    this.state = { ...this.state, printers: this.conns.map((c) => c.snapshot()), now: Date.now() };
    for (const l of this.listeners) l();
  }
  private schedule = () => {
    if (this.timer === undefined) this.timer = window.setTimeout(() => this.emit(), THROTTLE_MS);
  };
  private set(patch: Partial<FarmState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  conn(id: string) {
    const c = this.conns.find((x) => x.id === id);
    if (!c) throw new MoonrakerError('Impressora não encontrada');
    return c;
  }

  // ---------------------------------------------------------------- configuração
  async load() {
    try {
      const res = await fetch('/api/printers', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.apply(await res.json());
      this.set({ loaded: true, loadError: null });
    } catch (e) {
      this.set({ loaded: true, loadError: `Não foi possível ler printers.json pelo backend do painel (${(e as Error).message}).` });
    }
  }

  async save(configs: PrinterConfig[]) {
    const res = await fetch('/api/printers', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(configs),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
    this.apply(body);
  }

  private apply(configs: PrinterConfig[]) {
    for (const c of this.conns) c.stop();
    this.conns = configs.map((cfg) => new PrinterConnection(cfg, this.schedule));
    this.state = { ...this.state, configs };
    for (const c of this.conns) c.start();
    this.emit();
  }

  // ---------------------------------------------------------------- ações
  /** Executa uma ação com o botão em estado "ocupado" e mostra toast em caso de erro. */
  async run(key: string, fn: () => Promise<unknown>): Promise<boolean> {
    if (this.state.busy.has(key)) return false;
    this.set({ busy: new Set([...this.state.busy, key]) });
    try {
      await fn();
      return true;
    } catch (e) {
      this.toast((e as Error).message || String(e));
      return false;
    } finally {
      const b = new Set(this.state.busy);
      b.delete(key);
      this.set({ busy: b });
      this.schedule();
    }
  }

  toast(text: string, kind: Toast['kind'] = 'error') {
    const t = { id: ++this.toastId, text, kind };
    this.set({ toasts: [...this.state.toasts, t] });
    window.setTimeout(() => this.dismiss(t.id), kind === 'error' ? 8000 : 4000);
  }
  dismiss(id: number) {
    this.set({ toasts: this.state.toasts.filter((t) => t.id !== id) });
  }

  /** M112 em todas, em paralelo. */
  async estopAll() {
    const results = await Promise.allSettled(this.conns.map((c) => c.emergencyStop()));
    const failed = results
      .map((r, i) => (r.status === 'rejected' ? `${this.conns[i].cfg.name}: ${(r.reason as Error).message}` : null))
      .filter(Boolean);
    if (failed.length) this.toast(`M112 falhou em ${failed.length}: ${failed.join(' · ')}`);
    else this.toast('M112 enviado para todas as impressoras.', 'info');
  }
}

export const farm = new FarmStore();

export function useFarm(): FarmState {
  return useSyncExternalStore(farm.subscribe, farm.get);
}
