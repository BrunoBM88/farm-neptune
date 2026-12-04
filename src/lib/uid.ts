// Identificador único local. Não usa crypto.randomUUID(), que só existe em contexto seguro
// (localhost ou HTTPS) e quebraria o painel aberto pelo IP da rede (http://192.168.x.x:8080).
let counter = 0;
export function uid(): string {
  counter = (counter + 1) % 1e9;
  return `${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
