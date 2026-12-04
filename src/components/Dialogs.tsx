import { useEffect, useRef, useState, type DragEvent } from 'react';
import { farm } from '../lib/store';
import { fmtDur, LABEL, type PrinterView } from '../lib/derive';
import { parseGcode, type LocalGcode } from '../lib/gcode';
import type { PrinterConfig, PrinterSnapshot } from '../lib/types';
import { Mini } from './ui';

function useEscape(fn: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && fn();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fn]);
}

// ------------------------------------------------------------------ confirmação
export type ConfirmKind = 'cancel' | 'estop' | 'estopAll';

export function ConfirmDialog({ kind, printer, count, onClose }: { kind: ConfirmKind; printer?: PrinterSnapshot; count: number; onClose: () => void }) {
  const [running, setRunning] = useState(false);
  useEscape(onClose);
  const name = printer?.name ?? '';
  const C = {
    cancel: {
      title: `Cancelar impressão em ${name}?`,
      body: 'O Klipper executa CANCEL_PRINT: o trabalho é encerrado e não pode ser retomado.',
      label: 'Cancelar impressão',
      run: () => farm.conn(printer!.id).cancel(),
    },
    estop: {
      title: `Parada de emergência em ${name}?`,
      body: 'Envia M112: desliga aquecedores e motores imediatamente. Será preciso FIRMWARE_RESTART para voltar.',
      label: 'Parar agora',
      run: () => farm.conn(printer!.id).emergencyStop(),
    },
    estopAll: {
      title: `Parada de emergência em todas as ${count}?`,
      body: 'Envia M112 para todas as impressoras. Todas as impressões em andamento serão perdidas.',
      label: 'Parar todas',
      run: () => farm.estopAll(),
    },
  }[kind];

  const yes = async () => {
    setRunning(true);
    await farm.run(`confirm:${kind}:${printer?.id ?? 'all'}`, C.run);
    onClose();
  };

  return (
    <div className="dialog-backdrop" style={{ zIndex: 30 }} onClick={onClose}>
      <div className="dialog" role="alertdialog" aria-modal style={{ width: 'min(440px, 92vw)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-title">{C.title}</div>
        <div className="dialog-body" style={{ color: 'var(--color-neutral-300)', lineHeight: 1.5 }}>{C.body}</div>
        <div className="dialog-actions" style={{ display: 'flex', gap: 'var(--space-3)', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-ghost" onClick={onClose} autoFocus>Voltar</button>
          <button type="button" className="btn btn-secondary btn-danger" onClick={yes} disabled={running}>
            {running && <i className="ph ph-circle-notch spin" />}
            {C.label}
          </button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ envio de G-code
export function UploadDialog({ printers, views, initialTargets, onClose }: { printers: PrinterSnapshot[]; views: PrinterView[]; initialTargets: string[]; onClose: () => void }) {
  const [files, setFiles] = useState<LocalGcode[]>([]);
  const [targets, setTargets] = useState<string[]>(initialTargets);
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const running = progress !== null;
  useEscape(() => !running && onClose());

  const statusOf = (id: string) => views[printers.findIndex((p) => p.id === id)]?.status;
  const freeIds = printers.filter((_, i) => views[i].free).map((p) => p.id);
  const readyIds = freeIds;
  const online = (id: string) => statusOf(id) !== 'offline';

  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    const ok = [...list].filter((f) => /\.(gcode|gco|g)$/i.test(f.name));
    if (ok.length < list.length) farm.toast('Só arquivos .gcode são aceitos.', 'info');
    const parsed = await Promise.all(ok.map(parseGcode));
    setFiles((f) => [...f, ...parsed.filter((p) => !f.some((x) => x.name === p.name))]);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void addFiles(e.dataTransfer.files);
  };
  const toggle = (id: string) => setTargets((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));

  const send = async (print: boolean) => {
    const dest = targets.filter(online);
    const skipped = targets.filter((id) => !online(id));
    if (!dest.length) return farm.toast('Nenhuma impressora de destino está online.');
    const totalBytes = files.reduce((s, f) => s + f.file.size, 0) * dest.length || 1;
    const loaded = new Map<string, number>();
    const report = () => setProgress([...loaded.values()].reduce((a, b) => a + b, 0) / totalBytes);
    setProgress(0);
    const freeNow = new Set(readyIds);
    const results = await Promise.allSettled(
      dest.map(async (id) => {
        const c = farm.conn(id);
        for (const f of files) {
          await c.upload(f.file, { onProgress: (l) => { loaded.set(`${id}|${f.key}`, l); report(); } });
          loaded.set(`${id}|${f.key}`, f.file.size);
          report();
        }
        const names = files.map((f) => f.name);
        if (print && freeNow.has(id)) {
          await c.startFile(names[0]);
          await c.enqueue(names.slice(1));
        } else {
          await c.enqueue(names);
        }
      }),
    );
    const errors = results.map((r, i) => (r.status === 'rejected' ? `${printers.find((p) => p.id === dest[i])?.name}: ${(r.reason as Error).message}` : null)).filter(Boolean);
    if (errors.length) farm.toast(errors.join(' · '));
    else farm.toast(`${files.length} arquivo(s) enviado(s) para ${dest.length} impressora(s).`, 'info');
    if (skipped.length) farm.toast(`Ignoradas por estarem offline: ${skipped.map((id) => printers.find((p) => p.id === id)?.name).join(', ')}`, 'info');
    setProgress(null);
    if (!errors.length) onClose();
  };

  const disabled = !files.length || !targets.length || running;

  // Selecionadas e livres (Ociosa/Concluída) começam a imprimir na hora; as ocupadas recebem o arquivo na fila.
  const nameOf = (id: string) => printers.find((p) => p.id === id)?.name ?? id;
  const startNow = targets.filter((id) => readyIds.includes(id));
  const toQueue = targets.filter((id) => !readyIds.includes(id) && online(id));
  const reason = (id: string) => {
    const st = statusOf(id);
    return st === 'error' ? 'em erro' : st ? LABEL[st].toLowerCase() : '';
  };

  return (
    <div className="dialog-backdrop" style={{ zIndex: 20 }}>
      <div className="dialog" role="dialog" aria-modal aria-label="Enviar G-code" style={{ width: 'min(620px, 92vw)', display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
        <div className="dialog-title">Enviar G-code</div>
        <input ref={fileRef} type="file" accept=".gcode,.gco,.g" multiple style={{ display: 'none' }} onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
        <div
          className={'dropzone' + (over ? ' over' : '')}
          onClick={() => !running && fileRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && fileRef.current?.click()}
        >
          <i className="ph ph-file-arrow-up" style={{ fontSize: 32, color: 'var(--color-accent)' }} />
          <span>Arraste arquivos .gcode aqui ou clique para escolher</span>
          <span className="muted" style={{ fontSize: 12 }}>A miniatura e o tempo estimado são lidos do próprio arquivo (OrcaSlicer / Cura / ElegooSlicer)</span>
        </div>

        {files.map((f) => (
          <div key={f.key} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)' }}>
            <Mini url={f.thumb} size={40} />
            <span className="ellipsis" style={{ flex: 1, fontSize: 13 }}>{f.name}</span>
            <span className="muted" style={{ fontSize: 12 }}>{f.total ? `estimado ${fmtDur(f.total)}` : 'tempo desconhecido'}</span>
            {!running && (
              <button type="button" className="btn btn-icon btn-ghost" aria-label="Remover arquivo" onClick={() => setFiles((x) => x.filter((y) => y.key !== f.key))}>
                <i className="ph ph-x" />
              </button>
            )}
          </div>
        ))}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <span className="section-label">Destino</span>
            <button type="button" className="btn btn-ghost" style={{ marginLeft: 'auto' }} onClick={() => setTargets(freeIds)} disabled={running}>Só as livres</button>
            <button type="button" className="btn btn-ghost" onClick={() => setTargets(printers.map((p) => p.id))} disabled={running}>Todas</button>
            <button type="button" className="btn btn-ghost" onClick={() => setTargets([])} disabled={running || !targets.length}>Desmarcar todas</button>
          </div>
          <div className="targets">
            {printers.map((p, i) => (
              <button key={p.id} type="button" className={targets.includes(p.id) ? 'btn btn-primary' : 'btn btn-ghost'} onClick={() => toggle(p.id)} disabled={running}>
                <span className="ellipsis">{p.name}</span>
                <span style={{ fontSize: 11, opacity: 0.7 }}>{LABEL[views[i].status]}</span>
              </button>
            ))}
          </div>
        </div>

        {!running && targets.length > 0 && (
          <div className="muted" style={{ fontSize: 12, lineHeight: 1.6 }}>
            {startNow.length > 0 && <div><i className="ph ph-play" /> Imprime agora: {startNow.map(nameOf).join(', ')}</div>}
            {toQueue.length > 0 && (
              <div><i className="ph ph-queue" /> Vai para a fila: {toQueue.map((id) => `${nameOf(id)} (${reason(id)})`).join(', ')}</div>
            )}
          </div>
        )}

        {running && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            <div className="bar" style={{ height: 4 }}><div style={{ width: `${(progress! * 100).toFixed(1)}%`, background: 'var(--color-accent)' }} /></div>
            <span className="muted" style={{ fontSize: 12 }}>Enviando… {Math.floor(progress! * 100)}%</span>
          </div>
        )}

        <div className="dialog-actions" style={{ display: 'flex', gap: 'var(--space-3)', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={running}>Cancelar</button>
          <button type="button" className="btn btn-secondary" onClick={() => send(false)} disabled={disabled}>Adicionar à fila</button>
          <button type="button" className="btn btn-primary" onClick={() => send(true)} disabled={disabled}>
            <i className="ph ph-play" />Enviar e imprimir nas selecionadas
          </button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ configurações
export function SettingsDialog({ configs, cols, onCols, onClose }: { configs: PrinterConfig[]; cols: string; onCols: (c: string) => void; onClose: () => void }) {
  const [rows, setRows] = useState<PrinterConfig[]>(configs.length ? configs : [{ name: 'Max 01', host: '' }]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEscape(onClose);

  const set = (i: number, patch: Partial<PrinterConfig>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const save = async () => {
    setSaving(true);
    setErr(null);
    try {
      await farm.save(rows.map((r) => ({ name: r.name.trim(), host: r.host.trim() })));
      farm.toast('Configuração salva em printers.json.', 'info');
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="dialog-backdrop" style={{ zIndex: 20 }}>
      <div className="dialog" role="dialog" aria-modal aria-label="Configurações" style={{ width: 'min(620px, 92vw)', display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
        <div className="dialog-title">Configurações</div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <span className="section-label">Impressoras</span>
          <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
            Host é o IP da impressora na rede (porta 7125 por padrão; use <span className="mono">IP:porta</span> se for outra). O painel conversa com
            o Moonraker pelo próprio servidor, então não é preciso alterar <span className="mono">cors_domains</span>.
          </span>
          {rows.map((r, i) => (
            <div key={i} className="settings-row">
              <input className="input" value={r.name} placeholder="Nome" onChange={(e) => set(i, { name: e.target.value })} aria-label={`Nome da impressora ${i + 1}`} />
              <input className="input mono" value={r.host} placeholder="192.168.0.111" onChange={(e) => set(i, { host: e.target.value })} aria-label={`Host da impressora ${i + 1}`} />
              <button type="button" className="btn btn-icon btn-ghost" aria-label="Remover" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>
                <i className="ph ph-trash" />
              </button>
            </div>
          ))}
          <div>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setRows((x) => [...x, { name: `Max ${String(x.length + 1).padStart(2, '0')}`, host: '' }])}
            >
              <i className="ph ph-plus" />Adicionar impressora
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)' }}>
          <span className="section-label">Colunas da grade</span>
          <div className="seg" style={{ marginLeft: 'auto' }}>
            {['auto', '4', '3', '2'].map((c) => (
              <label key={c} className="seg-opt">
                <input type="radio" name="cols" checked={cols === c} onChange={() => onCols(c)} />
                {c === 'auto' ? 'Auto' : c}
              </label>
            ))}
          </div>
        </div>

        {err && <div className="errbox">{err}</div>}

        <div className="dialog-actions" style={{ display: 'flex', gap: 'var(--space-3)', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Fechar</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>
            {saving && <i className="ph ph-circle-notch spin" />}Salvar impressoras
          </button>
        </div>
      </div>
    </div>
  );
}
