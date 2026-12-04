// Service worker mínimo: só existe para o navegador permitir "Instalar app".
// Não guarda nada em cache (o painel é sempre ao vivo).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
