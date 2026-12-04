import { uid } from '../lib/uid';
import type { CSSProperties, ReactNode, MouseEvent } from 'react';
import { farm, useFarm } from '../lib/store';

type Kind = 'primary' | 'secondary' | 'ghost' | 'danger';

interface BtnProps {
  kind?: Kind;
  icon?: string;
  children?: ReactNode;
  /** Chave da ação: enquanto ela roda, o botão fica desabilitado com spinner. */
  busyKey?: string;
  /** Ação assíncrona; erros viram toast. */
  action?: () => Promise<unknown>;
  onClick?: () => void;
  disabled?: boolean;
  flex?: boolean;
  iconOnly?: boolean;
  label?: string;
  style?: CSSProperties;
}

const CLS: Record<Kind, string> = {
  primary: 'btn btn-primary',
  secondary: 'btn btn-secondary',
  ghost: 'btn btn-ghost',
  danger: 'btn btn-secondary btn-danger',
};

export function Btn({ kind = 'secondary', icon, children, busyKey, action, onClick, disabled, flex, iconOnly, label, style }: BtnProps) {
  const { busy } = useFarm();
  const isBusy = !!busyKey && busy.has(busyKey);
  const handle = (e: MouseEvent) => {
    e.stopPropagation(); // botões dentro do card não abrem o detalhe
    if (action) void farm.run(busyKey ?? uid(), action);
    else onClick?.();
  };
  return (
    <button
      type="button"
      className={CLS[kind] + (iconOnly ? ' btn-icon' : '')}
      style={{ ...(flex ? { flex: 1 } : null), ...style }}
      onClick={handle}
      disabled={disabled || isBusy}
      aria-label={label}
      title={label}
    >
      {isBusy ? <i className="ph ph-circle-notch spin" /> : icon ? <i className={`ph ph-${icon}`} /> : null}
      {children}
    </button>
  );
}

export function Thumb({ url, label, ratio, dim, paused, iconSize = 52 }: { url: string | null; label: string; ratio: string; dim?: boolean; paused?: boolean; iconSize?: number }) {
  return (
    <div className={'thumb' + (dim ? ' dim' : '')} style={{ aspectRatio: ratio }}>
      {url ? (
        <img src={url} alt="" draggable={false} />
      ) : (
        <div className="thumb-empty">
          <i className="ph ph-cube" style={{ fontSize: iconSize, color: 'var(--color-accent-700)' }} />
          <span>{label}</span>
        </div>
      )}
      {paused && (
        <div className="thumb-overlay">
          <i className="ph ph-pause-circle" style={{ fontSize: 56, color: 'var(--color-neutral-200)' }} />
        </div>
      )}
    </div>
  );
}

export function Mini({ url, size }: { url: string | null; size: number }) {
  return (
    <div className="mini" style={{ width: size, height: size }}>
      {url ? <img src={url} alt="" /> : <i className="ph ph-cube" style={{ fontSize: size * 0.45, color: 'var(--color-accent-600)' }} />}
    </div>
  );
}

export function Bar({ pct, height, paused }: { pct: number; height: number; paused?: boolean }) {
  return (
    <div className="bar" style={{ height }}>
      <div
        style={{
          width: `${(pct * 100).toFixed(1)}%`,
          background: paused ? 'var(--color-neutral-500)' : 'var(--color-accent)',
          boxShadow: paused ? 'none' : `0 0 ${height * 2 + 2}px var(--color-accent)`,
        }}
      />
    </div>
  );
}

export function Toasts() {
  const { toasts } = useFarm();
  if (!toasts.length) return null;
  return (
    <div className="toasts" role="status">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          <i className={`ph ${t.kind === 'error' ? 'ph-warning-circle' : 'ph-info'}`} style={{ fontSize: 18 }} />
          <span>{t.text}</span>
          <button type="button" className="btn btn-icon btn-ghost" onClick={() => farm.dismiss(t.id)} aria-label="Fechar">
            <i className="ph ph-x" />
          </button>
        </div>
      ))}
    </div>
  );
}
