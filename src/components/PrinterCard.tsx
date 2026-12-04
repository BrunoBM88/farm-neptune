import { farm } from '../lib/store';
import { fmtDur, fmtEta, LABEL, TAG, type PrinterView } from '../lib/derive';
import type { PrinterSnapshot } from '../lib/types';
import { Bar, Btn, Thumb } from './ui';

interface Props {
  p: PrinterSnapshot;
  v: PrinterView;
  now: number;
  onOpen: () => void;
  onAskCancel: () => void;
  onUpload: () => void;
}

export function PrinterCard({ p, v, now, onOpen, onAskCancel, onUpload }: Props) {
  const c = () => farm.conn(p.id);
  const k = (a: string) => `${p.id}:${a}`;
  const st = v.status;
  const offline = st === 'offline';
  const cls = 'card-p' + (st === 'paused' ? ' is-paused' : st === 'error' ? ' is-error' : offline ? ' is-offline' : '');

  return (
    <div
      className={cls}
      onClick={onOpen}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && (e.preventDefault(), onOpen())}
      tabIndex={0}
      role="button"
      aria-label={`${p.name}: ${LABEL[st]}`}
    >
      <div className="card-in">
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-3)' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span style={{ fontSize: 16, fontWeight: 500 }}>{p.name}</span>
          <span className="mono muted ellipsis" style={{ fontSize: 12 }}>{p.host}</span>
        </div>
        <span className={TAG[st]} style={{ marginLeft: 'auto', color: st === 'error' ? 'var(--danger)' : undefined }}>{LABEL[st]}</span>
      </div>

      <Thumb
        url={v.thumbUrl}
        ratio="4/3"
        label={offline ? 'sem conexão' : v.file ? 'miniatura do G-code' : 'mesa vazia'}
        dim={st === 'paused' || st === 'error'}
        paused={st === 'paused'}
      />

      {v.file && <span className="ellipsis" style={{ fontSize: 13, color: 'var(--color-neutral-300)' }}>{v.file}</span>}

      {v.active && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Bar pct={v.progress} height={4} paused={st === 'paused'} />
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-3)' }}>
            <span className="pct" style={{ fontSize: 24, fontWeight: 500 }}>{Math.floor(v.progress * 100)}%</span>
            <div style={{ marginLeft: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 1 }}>
              <span style={{ fontSize: 13 }}>{v.remaining != null ? `restam ${fmtDur(v.remaining)}` : 'calculando…'}</span>
              <span className="muted" style={{ fontSize: 12 }}>{v.remaining != null ? `término ${fmtEta(v.remaining, now)}` : ' '}</span>
            </div>
          </div>
        </div>
      )}

      {st === 'idle' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 13 }}>Pronta para imprimir</span>
          <span className="muted ellipsis" style={{ fontSize: 12 }}>{p.queue.length ? `Próximo: ${p.queue[0].filename}` : 'Fila vazia'}</span>
        </div>
      )}
      {st === 'done' && (
        <span style={{ fontSize: 13, color: 'var(--color-accent-300)' }}>
          <i className="ph ph-check-circle" /> Concluída — retire a peça da mesa
        </span>
      )}
      {st === 'error' && v.error && <div className="errbox">{v.error}</div>}
      {offline && <span className="muted" style={{ fontSize: 13 }}>{v.offlineInfo}</span>}

      <div className="temps">
        <span><i className="ph ph-thermometer-simple" /> Bico <b>{offline ? '—' : `${Math.round(v.noz)}° / ${Math.round(v.nozT)}°`}</b></span>
        <span><i className="ph ph-square-half-bottom" /> Mesa <b>{offline ? '—' : `${Math.round(v.bed)}° / ${Math.round(v.bedT)}°`}</b></span>
      </div>

      <div className="actions">
        {st === 'printing' && <Btn kind="secondary" icon="pause" flex busyKey={k('pause')} action={() => c().pause()}>Pausar</Btn>}
        {st === 'paused' && <Btn kind="primary" icon="play" flex busyKey={k('resume')} action={() => c().resume()}>Continuar</Btn>}
        {v.active && <Btn kind="ghost" icon="x" onClick={onAskCancel}>Cancelar</Btn>}
        {v.free && p.queue.length > 0 && (
          <Btn kind="primary" icon="play" flex busyKey={k('next')} action={() => c().startNext()}>
            {st === 'done' ? 'Mesa livre · próximo' : 'Iniciar próximo'}
          </Btn>
        )}
        {v.free && !p.queue.length && <Btn kind="secondary" icon="upload-simple" flex onClick={onUpload}>Enviar arquivo</Btn>}
        {st === 'done' && !p.queue.length && <Btn kind="ghost" icon="check" onClick={() => c().markBedCleared()}>Mesa livre</Btn>}
        {st === 'error' && <Btn kind="secondary" icon="arrow-clockwise" flex busyKey={k('restart')} action={() => c().firmwareRestart()}>FIRMWARE_RESTART</Btn>}
      </div>
      </div>
    </div>
  );
}
