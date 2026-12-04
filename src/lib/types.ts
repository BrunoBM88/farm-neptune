export interface PrinterConfig {
  name: string;
  host: string;
}

export type UiStatus = 'printing' | 'paused' | 'idle' | 'done' | 'error' | 'offline';

export interface Thumb {
  width: number;
  height: number;
  relative_path: string;
}

export interface FileMeta {
  filename: string;
  estimated_time?: number;
  layer_height?: number;
  first_layer_height?: number;
  object_height?: number;
  layer_count?: number;
  filament_total?: number; // mm
  thumbUrl: string | null;
}

export interface QueueItem {
  id: string;
  filename: string;
}

/** Objetos do Klipper que assinamos (todos parciais: chegam como deltas). */
export interface KlipperObjects {
  print_stats?: {
    state?: string;
    filename?: string;
    print_duration?: number;
    total_duration?: number;
    filament_used?: number;
    message?: string;
    info?: { current_layer?: number | null; total_layer?: number | null };
  };
  virtual_sdcard?: { progress?: number };
  extruder?: { temperature?: number; target?: number };
  heater_bed?: { temperature?: number; target?: number };
  webhooks?: { state?: string; state_message?: string };
  gcode_move?: { gcode_position?: number[] };
}

export type ConnState = 'connecting' | 'open' | 'closed';

/** Instantâneo imutável do estado de uma impressora, lido pela UI. */
export interface PrinterSnapshot {
  id: string;
  name: string;
  host: string;
  conn: ConnState;
  /** server.info.klippy_state ou 'disconnected' */
  klippy: string;
  objects: KlipperObjects;
  meta: FileMeta | null;
  queue: QueueItem[];
  queueMode: 'server' | 'local';
  queueMeta: Record<string, FileMeta | null>;
  bedCleared: boolean;
  reconnectAt: number | null;
  lastError: string | null;
}
