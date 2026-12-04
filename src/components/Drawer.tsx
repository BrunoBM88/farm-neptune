import { useEffect, useState } from 'react';
import { farm } from '../lib/store';
import { fmtDur, fmtEta, LABEL, TAG, type PrinterView } from '../lib/derive';
import type { PrinterSnapshot } from '../lib/types';
import { Bar, Btn, Mini, Thumb } from './ui';

interface Props {
  p: PrinterSnapshot;
  v: PrinterView;
  now: number;
  onClose: () => void;
  onAsk: (kind: 'cancel' | 'estop') => void;
  onUpload: () => void;
}

export function Drawer({ p, v, now, onClose, onAsk, onUpload }: Props) {
  const c = () => farm.conn(p.id);
  const k = (a: string) => `${p.id}:${a}`;
  const st = v.status;
  const offline = st === 'offline';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const stats: [string, string][] = [
    ['Restante', v.active && v.remaining != null ? fmtDur(v.remaining) : '—'],
    ['Término previsto', v.active && v.remaining != null ? fmtEta(v.remaining, now) : '—'],
    ['Decorrido', fmtDur(v.elapsed)],
    ['Camada', v.layer != null ? `${v.layer} / ${v.totalLayers ?? '?'}` : '—'],
    ['Altura Z', v.z != null ? `${v.z.toFixed(1)} mm` : '—'],
    ['Filamento', `${v.filamentUsed.toFixed(1)}${v.filamentTotal != null ? ` / ${v.filamentTotal.toFixed(1)}` : ''} m`],
  ];

  return (
    <>
      <div className="backdrop" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={`Detalhe de ${p.name}`}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-4)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <span style={{ fontSize: 22, fontWeight: 500 }}>{p.name}</span>
            <span className="mono muted" style={{ fontSize: 12 }}>{p.host} · Neptune 4 Max · Klipper</span>
          </div>
          <span className={TAG[st]} style={{ color: st === 'error' ? 'var(--danger)' : undefined }}>{LABEL[st]}</span>
          <button type="button" className="btn btn-icon btn-ghost" style={{ marginLeft: 'auto' }} onClick={onClose} aria-label="Fechar">
            <i className="ph ph-x" />
          </button>
        </div>

        <Thumb url={v.thumbUrl} ratio="16/10" iconSize={80} label={offline ? 'sem conexão' : v.file ? 'miniatura do G-code' : 'mesa vazia'} />

        {offline && <span className="muted">{v.offlineInfo}</span>}

        {v.file && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-4)', minWidth: 0 }}>
              <span style={{ fontSize: 40, fontWeight: 500, lineHeight: 1 }}>{Math.floor(v.progress * 100)}%</span>
              <span className="ellipsis" style={{ fontSize: 13, color: 'var(--color-neutral-300)' }}>{v.file}</span>
            </div>
            <Bar pct={v.progress} height={6} paused={st !== 'printing'} />
            <div className="stats">
              {stats.map(([key, val]) => (
                <div key={key}>
                  <span>{key}</span>
                  <span>{val}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {st === 'error' && v.error && <div className="errbox" style={{ fontSize: 13, padding: 'var(--space-4)' }}>{v.error}</div>}

        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          {st === 'printing' && <Btn icon="pause" busyKey={k('pause')} action={() => c().pause()}>Pausar</Btn>}
          {st === 'paused' && <Btn kind="primary" icon="play" busyKey={k('resume')} action={() => c().resume()}>Continuar</Btn>}
          {v.active && <Btn kind="ghost" icon="x" onClick={() => onAsk('cancel')}>Cancelar impressão</Btn>}
          {v.free && p.queue.length > 0 && (
            <Btn kind="primary" icon="play" busyKey={k('next')} action={() => c().startNext()}>
              {st === 'done' ? 'Mesa livre · próximo' : 'Iniciar próximo'}
            </Btn>
          )}
          {st === 'done' && <Btn kind="ghost" icon="check" onClick={() => c().markBedCleared()}>Mesa livre</Btn>}
          {st === 'error' && <Btn icon="arrow-clockwise" busyKey={k('restart')} action={() => c().firmwareRestart()}>FIRMWARE_RESTART</Btn>}
          <Btn kind="danger" icon="hand-palm" style={{ marginLeft: 'auto' }} onClick={() => onAsk('estop')} disabled={offline}>
            Emergência (M112)
          </Btn>
        </div>

        <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <span className="section-label">Temperaturas</span>
          <Heater id={p.id} heater="extruder" icon="thermometer-simple" label="Bico" cur={v.noz} target={v.nozT} max={300} disabled={offline || st === 'error'} />
          <Heater id={p.id} heater="heater_bed" icon="square-half-bottom" label="Mesa" cur={v.bed} target={v.bedT} max={110} disabled={offline || st === 'error'} />
        </section>

        <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <span className="section-label">
              Fila · {p.queue.length}
              {p.queueMode === 'local' && <span title="O Moonraker desta impressora não tem [job_queue]; a fila fica salva neste navegador."> · local</span>}
            </span>
            <Btn kind="ghost" icon="plus" style={{ marginLeft: 'auto' }} onClick={onUpload} disabled={offline}>Adicionar</Btn>
          </div>
          {p.queue.map((q, i) => {
            const m = p.queueMeta[q.filename];
            return (
              <div key={q.id} className="qitem">
                <Mini url={m?.thumbUrl ?? null} size={44} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
                  <span className="ellipsis" style={{ fontSize: 13 }}>{q.filename}</span>
                  <span className="muted" style={{ fontSize: 12 }}>{m?.estimated_time ? `estimado ${fmtDur(m.estimated_time)}` : 'tempo desconhecido'}</span>
                </div>
                {v.free && <Btn icon="play" busyKey={k('startq:' + q.id)} action={() => c().startQueued(q)}>Iniciar</Btn>}
                <Btn kind="ghost" iconOnly icon="arrow-up" label="Subir" disabled={i === 0} busyKey={k('up:' + q.id)} action={() => c().moveUp(i)} />
                <Btn kind="ghost" iconOnly icon="trash" label="Remover" busyKey={k('rm:' + q.id)} action={() => c().removeJob(q.id)} />
              </div>
            );
          })}
          {!p.queue.length && <span className="muted" style={{ fontSize: 13 }}>Fila vazia. Envie um .gcode para esta impressora.</span>}
        </section>
      </aside>
    </>
  );
}

function Heater(props: { id: string; heater: 'extruder' | 'heater_bed'; icon: string; label: string; cur: number; target: number; max: number; disabled: boolean }) {
  const { id, heater, icon, label, cur, target, max, disabled } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft == null) return;
    const val = Math.min(max, Math.max(0, Math.round(Number(draft) || 0)));
    setDraft(null);
    if (val !== Math.round(target)) void farm.run(`${id}:temp:${heater}`, () => farm.conn(id).setTemp(heater, val));
  };
  return (
    <div className="heater">
      <i className={`ph ph-${icon}`} style={{ fontSize: 18, color: 'var(--color-accent)' }} />
      <span style={{ width: 56 }}>{label}</span>
      <span style={{ fontSize: 20, fontWeight: 500, width: 80 }}>{disabled && !cur ? '—' : `${Math.round(cur)}°`}</span>
      <span className="muted" style={{ fontSize: 12 }}>alvo</span>
      <input
        className="input"
        type="number"
        min={0}
        max={max}
        style={{ width: 84 }}
        disabled={disabled}
        value={draft ?? String(Math.round(target))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); }
        }}
        aria-label={`Temperatura alvo ${label}`}
      />
      <span className="muted" style={{ fontSize: 12 }}>°C</span>
      <Btn kind="ghost" style={{ marginLeft: 'auto' }} disabled={disabled || !target} busyKey={`${id}:off:${heater}`} action={() => farm.conn(id).setTemp(heater, 0)}>
        Desligar
      </Btn>
    </div>
  );
}
