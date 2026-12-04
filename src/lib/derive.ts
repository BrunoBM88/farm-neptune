// Valores derivados para a UI (status, %, restante, ETA, camada...).
import type { FileMeta, PrinterSnapshot, UiStatus } from './types';

const H = 3600;

export function fmtDur(s: number): string {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / H);
  const m = Math.floor((s % H) / 60);
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

export function fmtEta(remaining: number, now: number): string {
  const d = new Date(now + remaining * 1000);
  const t = d.toTimeString().slice(0, 5);
  const today = new Date(now);
  if (d.toDateString() === today.toDateString()) return t;
  const tomorrow = new Date(now + 86_400_000);
  if (d.toDateString() === tomorrow.toDateString()) return `amanhã ${t}`;
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${t}`;
}

export const LABEL: Record<UiStatus, string> = {
  printing: 'Imprimindo',
  paused: 'Pausada',
  idle: 'Ociosa',
  done: 'Concluída',
  error: 'Erro',
  offline: 'Offline',
};

export const TAG: Record<UiStatus, string> = {
  printing: 'tag tag-accent',
  paused: 'tag tag-outline',
  idle: 'tag tag-neutral',
  done: 'tag tag-neutral',
  error: 'tag tag-outline',
  offline: 'tag tag-outline',
};

export interface PrinterView {
  status: UiStatus;
  error: string | null;
  offlineInfo: string;
  file: string | null;
  thumbUrl: string | null;
  progress: number; // 0..1
  remaining: number | null; // s
  elapsed: number;
  layer: number | null;
  totalLayers: number | null;
  z: number | null;
  filamentUsed: number; // m
  filamentTotal: number | null; // m
  noz: number;
  nozT: number;
  bed: number;
  bedT: number;
  active: boolean;
  free: boolean;
}

export function derive(p: PrinterSnapshot, now: number): PrinterView {
  const o = p.objects;
  const ps = o.print_stats ?? {};
  const wh = o.webhooks ?? {};
  let status: UiStatus;
  let error: string | null = null;

  if (p.conn !== 'open' || p.klippy === 'disconnected' || p.klippy === 'startup') status = 'offline';
  else if (wh.state === 'shutdown' || wh.state === 'error' || ps.state === 'error') {
    status = 'error';
    error = (wh.state !== 'ready' && wh.state_message) || ps.message || 'Erro no Klipper';
  } else if (ps.state === 'printing') status = 'printing';
  else if (ps.state === 'paused') status = 'paused';
  else if (ps.state === 'complete') status = p.bedCleared ? 'idle' : 'done';
  else status = 'idle';

  let offlineInfo = '';
  if (status === 'offline') {
    if (p.conn === 'open') offlineInfo = p.klippy === 'startup' ? 'Klipper iniciando…' : 'Moonraker sem conexão com o Klipper';
    else if (p.reconnectAt) offlineInfo = `Sem conexão · nova tentativa em ${Math.max(0, Math.ceil((p.reconnectAt - now) / 1000))}s`;
    else offlineInfo = 'Conectando…';
  }

  const active = status === 'printing' || status === 'paused';
  const free = status === 'idle' || status === 'done';
  const showJob = active || status === 'done' || (status === 'error' && !!ps.filename);
  const file = showJob ? ps.filename || null : null;
  const meta: FileMeta | null = p.meta && p.meta.filename === ps.filename ? p.meta : null;

  const progress = status === 'done' ? 1 : Math.min(1, Math.max(0, o.virtual_sdcard?.progress ?? 0));
  const elapsed = ps.print_duration ?? 0;
  let remaining: number | null = null;
  if (active) {
    if (meta?.estimated_time) remaining = Math.max(0, meta.estimated_time - elapsed);
    else if (progress > 0.001) remaining = elapsed / progress - elapsed;
  }

  const z = o.gcode_move?.gcode_position?.[2] ?? null;
  let layer: number | null = ps.info?.current_layer ?? null;
  let totalLayers: number | null = ps.info?.total_layer ?? null;
  if (layer == null && meta?.layer_height && z != null) {
    const first = meta.first_layer_height ?? meta.layer_height;
    layer = z <= 0 ? 0 : Math.max(1, Math.round((z - first) / meta.layer_height) + 1);
  }
  if (totalLayers == null && meta) {
    if (meta.layer_count) totalLayers = meta.layer_count;
    else if (meta.object_height && meta.layer_height) {
      const first = meta.first_layer_height ?? meta.layer_height;
      totalLayers = Math.ceil((meta.object_height - first) / meta.layer_height) + 1;
    }
  }
  if (layer != null && totalLayers != null) layer = Math.min(layer, totalLayers);

  return {
    status,
    error,
    offlineInfo,
    file,
    thumbUrl: file ? meta?.thumbUrl ?? null : null,
    progress,
    remaining,
    elapsed,
    layer,
    totalLayers,
    z,
    filamentUsed: (ps.filament_used ?? 0) / 1000,
    filamentTotal: meta?.filament_total ? meta.filament_total / 1000 : null,
    noz: o.extruder?.temperature ?? 0,
    nozT: o.extruder?.target ?? 0,
    bed: o.heater_bed?.temperature ?? 0,
    bedT: o.heater_bed?.target ?? 0,
    active,
    free,
  };
}
