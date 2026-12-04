import { uid } from './uid';
// Lê a miniatura e o tempo estimado de um .gcode local (reaproveitado do protótipo).
export interface LocalGcode {
  key: string;
  file: File;
  name: string;
  total: number | null; // s
  thumb: string | null; // data URL
}

const H = 3600;

export async function parseGcode(file: File): Promise<LocalGcode> {
  const txt = await file.slice(0, 4e6).text();
  let thumb: string | null = null;
  let best = 0;
  const re = /; ?(?:thumbnail|thumbnail_PNG|png) begin (\d+)[x ](\d+)[^\n]*\n([\s\S]*?); ?(?:thumbnail|thumbnail_PNG|png) end/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(txt))) {
    const a = +m[1] * +m[2];
    if (a > best) {
      best = a;
      thumb = 'data:image/png;base64,' + m[3].replace(/[;\s]/g, '');
    }
  }
  let total = 0;
  const t1 = txt.match(/;TIME:(\d+)/);
  if (t1) total = +t1[1];
  else {
    const tail = await file.slice(Math.max(0, file.size - 2e5)).text();
    const t2 = (txt + tail).match(/estimated printing time[^=]*=\s*([^\n]+)/);
    if (t2) {
      const g = (u: string) => +((t2[1].match(new RegExp('(\\d+)' + u)) || [0, 0])[1]);
      total = g('d') * 86400 + g('h') * H + g('m') * 60 + g('s');
    }
  }
  return { key: uid(), file, name: file.name, total: total || null, thumb };
}
