# Farm Neptune

Painel web para acompanhar e controlar várias Elegoo Neptune 4 Max (Klipper/Moonraker) ao mesmo tempo.
Recriado a partir do protótipo em `design_handoff_farm_neptune/` (Vite + React + TypeScript, design system Nocturne).

## Rodar

```powershell
npm install
```

**Testar sem impressoras (simulador):** sobe 8 Moonrakers falsos em `127.0.0.1:7201..7208` e o painel em http://localhost:5173

```powershell
npm run dev:mock
```

A Max 06 começa fora do ar e volta após 40 s (para testar o estado Offline). A Max 07 começa em erro.
A impressão corre a 30× a velocidade real (`$env:MOCK_SPEED=60` muda isso).

**Com as impressoras reais (desenvolvimento):**

```powershell
npm run dev
```

**Produção (servidor fixo na rede, porta 8080):**

```powershell
npm run build; npm start
```

## Tela cheia / webapp

- No desktop os cards se ajustam para caber todos na tela, sem rolagem (colunas em "Auto" nas configurações, ou fixas em 4/3/2).
  Em telas pequenas o card compacta e, se preciso, esconde a miniatura. No celular volta a rolar normalmente.
- O botão ⛶ no cabeçalho liga e desliga a tela cheia (F11 também funciona).
- `abrir-painel.cmd` abre o painel numa janela de app do Edge, em tela cheia e sem barra de endereço. Dá para criar um atalho
  dele na área de trabalho ou na pasta Inicializar do Windows. Para outro endereço: `abrir-painel.cmd http://192.168.0.50:8080`.
- "Instalar app" (PWA) pelo menu do Chrome/Edge funciona quando o painel é aberto em `localhost` ou por HTTPS
  (por IP na rede o navegador não oferece a instalação; use o `abrir-painel.cmd`).

## Configurar as impressoras

Clique na engrenagem no canto superior direito e preencha nome + IP de cada uma (porta 7125 é o padrão; use `IP:porta` se for outra).
Isso grava `printers.json` na raiz do projeto. Se o arquivo não existir, ele é criado a partir de `printers.example.json`.

## Como o painel fala com as impressoras

O navegador nunca acessa as impressoras diretamente: tudo passa pelo backend do painel
(`server/farm.mjs`, usado pelo Vite em dev e por `server/index.mjs` em produção):

- `/mr/<host>/...` → proxy HTTP e WebSocket para `http://<host>:7125/...` (só hosts que estão em `printers.json`);
- `/api/printers` → lê/grava `printers.json`.

Como o proxy remove o cabeçalho `Origin`, **não é preciso mexer em `cors_domains`**. Mas o IP da máquina que roda o painel
precisa estar em `trusted_clients` no `moonraker.conf` de cada impressora (o padrão da Elegoo costuma já liberar `192.168.0.0/16`).

Tempo real: um WebSocket JSON-RPC por impressora (`printer.objects.subscribe` + `notify_status_update`), com reconexão
automática (1 s → 30 s). A fila usa o `[job_queue]` nativo do Moonraker; se a impressora não tiver, a fila fica salva no navegador
(aparece "· local" no título da fila).

## Para conferir quando tiver acesso às impressoras

1. `server.info` responde em `http://<IP>:7125/server/info`?
2. O `moonraker.conf` tem `[job_queue]`? (recomendado: `automatic_transition: false`)
3. A miniatura aparece? Depende do slicer gravar thumbnails no G-code.
4. A camada atual aparece? Sem `SET_PRINT_STATS_INFO` no G-code, ela é estimada pela altura Z.

## Estrutura

```
src/lib/moonraker.ts   conexão com uma impressora (WebSocket, comandos, fila, upload)
src/lib/store.ts       store global, throttling a 2 Hz, toasts, botões ocupados
src/lib/derive.ts      status da UI, %, restante, ETA, camada
src/components/        card, drawer de detalhe, diálogos (envio, confirmação, configurações)
server/                backend (proxy + printers.json)
mock/                  simulador de Moonraker
```
