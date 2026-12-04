import { useCallback, useEffect, useMemo, useState } from 'react';
import { farm, useFarm } from './lib/store';
import { derive, fmtDur } from './lib/derive';
import { PrinterCard } from './components/PrinterCard';
import { Drawer } from './components/Drawer';
import { ConfirmDialog, SettingsDialog, UploadDialog, type ConfirmKind } from './components/Dialogs';
import { Toasts } from './components/ui';
import { chooseFit, FIT_MIN_WIDTH, useSize } from './lib/layout';

const COLS_KEY = 'farm.cols';
function readCols() {
  try {
    const v = localStorage.getItem(COLS_KEY);
    return v && ['auto', '4', '3', '2'].includes(v) ? v : 'auto';
  } catch {
    return 'auto';
  }
}

function useFullscreen() {
  const [on, setOn] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const f = () => setOn(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => farm.toast('O navegador não permitiu tela cheia. Use F11.', 'info'));
  };
  return [on, toggle] as const;
}

export function App() {
  const s = useFarm();
  const [selId, setSelId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: ConfirmKind; id?: string } | null>(null);
  const [upload, setUpload] = useState<string[] | null>(null);
  const [settings, setSettings] = useState(false);
  const [cols, setCols] = useState(readCols);

  useEffect(() => {
    void farm.load();
  }, []);
  useEffect(() => {
    if (s.loaded && !s.loadError && !s.configs.length) setSettings(true);
  }, [s.loaded, s.loadError, s.configs.length]);

  const views = useMemo(() => s.printers.map((p) => derive(p, s.now)), [s.printers, s.now]);
  const count = (...st: string[]) => views.filter((v) => st.includes(v.status)).length;
  const next = views
    .map((v, i) => ({ v, p: s.printers[i] }))
    .filter(({ v }) => v.status === 'printing' && v.remaining != null)
    .sort((a, b) => a.v.remaining! - b.v.remaining!)[0];
  const offline = count('offline');
  const n = s.printers.length;

  const closeSel = useCallback(() => setSelId(null), []);
  const changeCols = (c: string) => {
    setCols(c);
    try {
      localStorage.setItem(COLS_KEY, c);
    } catch {
      /* ignora */
    }
  };

  const selIdx = s.printers.findIndex((p) => p.id === selId);
  const [fullscreen, toggleFullscreen] = useFullscreen();
  const [mainRef, area] = useSize<HTMLElement>();

  // Desktop: todos os cards cabem na tela (linhas e colunas calculadas pelo tamanho da área).
  // Celular / janela estreita: grade normal com rolagem.
  const fit = area.w >= FIT_MIN_WIDTH;
  const GAP = 16.8;
  const layout = chooseFit(n, area.w, area.h, GAP, cols === 'auto' ? null : Number(cols));
  const gridStyle = fit
    ? { gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${layout.rows}, minmax(0, 1fr))` }
    : { gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' };

  return (
    <div className={'app' + (fit ? ' app-fit' : '')}>
      <header className="nav header">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span className="nav-brand" style={{ fontSize: 16, fontWeight: 500 }}>Farm · Neptune 4 Max</span>
          <span className="muted" style={{ fontSize: 12 }}>
            {n} impressora{n === 1 ? '' : 's'} · Klipper / Moonraker · {offline ? `${offline} offline` : 'sincronizado agora'}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          <span className="tag tag-accent">{count('printing')} imprimindo</span>
          <span className="tag tag-outline">{count('paused')} pausada</span>
          <span className="tag tag-neutral">{count('idle', 'done')} livre</span>
          <span className="tag tag-outline" style={{ color: 'var(--danger)' }}>{count('error')} erro</span>
          {offline > 0 && <span className="tag tag-outline">{offline} offline</span>}
        </div>
        {next && (
          <span style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>
            Próxima a terminar: {next.p.name} em {fmtDur(next.v.remaining!)}
          </span>
        )}
        <div className="header-actions">
          <button type="button" className="btn btn-primary" onClick={() => setUpload([])} disabled={!n}>
            <i className="ph ph-upload-simple" />Enviar G-code
          </button>
          <button type="button" className="btn btn-secondary btn-danger" onClick={() => setConfirm({ kind: 'estopAll' })} disabled={!n}>
            <i className="ph ph-hand-palm" />Parar todas
          </button>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={toggleFullscreen}
            aria-label={fullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
            title={fullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          >
            <i className={`ph ${fullscreen ? 'ph-corners-in' : 'ph-corners-out'}`} />
          </button>
          <button type="button" className="btn btn-icon btn-ghost" onClick={() => setSettings(true)} aria-label="Configurações" title="Configurações">
            <i className="ph ph-gear-six" />
          </button>
        </div>
      </header>

      {s.loadError && <div className="banner">{s.loadError} Rode o painel com <span className="mono">npm run dev</span> ou <span className="mono">npm start</span>.</div>}

      <main ref={mainRef} className={'grid' + (fit ? ' fit' : '')} style={gridStyle}>
        {s.printers.map((p, i) => (
          <PrinterCard
            key={p.id}
            p={p}
            v={views[i]}
            now={s.now}
            onOpen={() => setSelId(p.id)}
            onAskCancel={() => setConfirm({ kind: 'cancel', id: p.id })}
            onUpload={() => setUpload([])}
          />
        ))}
      </main>

      {selIdx >= 0 && (
        <Drawer
          p={s.printers[selIdx]}
          v={views[selIdx]}
          now={s.now}
          onClose={closeSel}
          onAsk={(kind) => setConfirm({ kind, id: s.printers[selIdx].id })}
          onUpload={() => setUpload([])}
        />
      )}

      {upload && <UploadDialog printers={s.printers} views={views} initialTargets={upload} onClose={() => setUpload(null)} />}

      {confirm && (
        <ConfirmDialog kind={confirm.kind} printer={s.printers.find((p) => p.id === confirm.id)} count={n} onClose={() => setConfirm(null)} />
      )}

      {settings && <SettingsDialog configs={s.configs} cols={cols} onCols={changeCols} onClose={() => setSettings(false)} />}

      <Toasts />
    </div>
  );
}
