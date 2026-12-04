// Sobe o simulador de Moonraker + o Vite apontando para mock/printers.mock.json.
import { spawn } from 'node:child_process';
import path from 'node:path';

const env = { ...process.env, PRINTERS_FILE: path.resolve('mock/printers.mock.json') };
const procs = [
  spawn(process.execPath, ['mock/moonraker-mock.mjs'], { stdio: 'inherit', env }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit', env }),
];
const stop = () => { for (const p of procs) p.kill(); process.exit(); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', (code) => { if (code) stop(); });
