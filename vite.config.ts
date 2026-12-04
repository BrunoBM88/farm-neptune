import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-ignore - módulo JS compartilhado com o servidor de produção
import { createFarm } from './server/farm.mjs';

// Em desenvolvimento, o próprio Vite faz o papel do backend:
// /api/printers (lê/grava printers.json) e /mr/<host>/... (proxy HTTP + WebSocket para o Moonraker).
function farmBackend(): Plugin {
  return {
    name: 'farm-backend',
    configureServer(server) {
      const farm = createFarm();
      server.middlewares.use(farm.middleware);
      server.httpServer?.on('upgrade', farm.upgrade);
    },
  };
}

export default defineConfig({
  plugins: [react(), farmBackend()],
  server: { host: true, port: 5173 },
});
