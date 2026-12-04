// Escolhe colunas × linhas para que todos os cards caibam na área visível, sem rolagem.
import { useEffect, useRef, useState } from 'react';

/** Altura aproximada do conteúdo do card fora a miniatura (topo, nome, progresso, temperaturas, botões, paddings). */
const CARD_CHROME = 250;
const MIN_COL_WIDTH = 215;
/** Abaixo desta largura a tela é de celular: volta para a grade com rolagem. */
export const FIT_MIN_WIDTH = 700;

export interface Fit {
  cols: number;
  rows: number;
}

export function chooseFit(n: number, w: number, h: number, gap: number, fixedCols: number | null): Fit {
  if (n <= 0) return { cols: 1, rows: 1 };
  const evaluate = (c: number) => {
    const r = Math.ceil(n / c);
    const cw = (w - (c - 1) * gap) / c;
    const ch = (h - (r - 1) * gap) / r;
    // tamanho que a miniatura (4:3) consegue ter dentro do card
    const thumb = Math.min((cw - 34) * 0.75, ch - CARD_CHROME);
    return { c, r, cw, ch, thumb };
  };
  if (fixedCols) {
    const c = Math.min(fixedCols, n);
    return { cols: c, rows: Math.ceil(n / c) };
  }
  let best: ReturnType<typeof evaluate> | null = null;
  for (let c = 1; c <= n; c++) {
    const e = evaluate(c);
    if (e.cw < MIN_COL_WIDTH && c > 1) break;
    const better =
      !best ||
      e.thumb > best.thumb + 1 ||
      // empate: menos células vazias
      (Math.abs(e.thumb - best.thumb) <= 1 && e.c * e.r - n < best.c * best.r - n);
    if (better) best = e;
  }
  // nenhuma configuração deixa espaço para a miniatura: maximiza o menor lado do card
  if (best && best.thumb <= 0) {
    let alt = best;
    for (let c = 1; c <= n; c++) {
      const e = evaluate(c);
      if (e.cw < MIN_COL_WIDTH && c > 1) break;
      if (Math.min(e.cw, e.ch * 1.4) > Math.min(alt.cw, alt.ch * 1.4)) alt = e;
    }
    best = alt;
  }
  return { cols: best!.c, rows: best!.r };
}

/** Mede o elemento (ResizeObserver) e devolve largura/altura internas. */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const cs = getComputedStyle(el);
      const w = e.contentRect.width;
      const h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      setSize((s) => (Math.abs(s.w - w) < 1 && Math.abs(s.h - h) < 1 ? s : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}
