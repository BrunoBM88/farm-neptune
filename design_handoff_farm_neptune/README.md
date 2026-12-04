# Handoff: Farm Neptune — painel para 8× Elegoo Neptune 4 Max (Klipper)

## Visão geral
Este é um painel web de desktop para acompanhar e controlar várias impressoras Klipper/Moonraker, no caso 8 Elegoo Neptune 4 Max, ao mesmo tempo. Para cada impressora ele mostra:
- o status;
- a miniatura do G-code em impressão;
- o progresso, o tempo restante e a hora prevista de término (ETA);
- as temperaturas do bico e da mesa;
- os botões de pausar, continuar e cancelar;
- a parada de emergência;
- a fila de arquivos.

Também é possível enviar G-code para várias impressoras de uma vez.

## Sobre os arquivos de design
`Farm Neptune.dc.html` é uma **referência de design feita em HTML**: um protótipo com dados simulados que mostra a aparência e o comportamento pretendidos. **Não é código de produção.** A tarefa é **recriar esse design numa base de código real**. Se ainda não existir uma, sugerimos **Vite + React + TypeScript**, um SPA estático que roda na rede local, e o motor deve ser implementado sobre a **API do Moonraker** (seção "Motor" abaixo).

Para abrir o protótipo: sirva esta pasta com um servidor estático (`npx serve .`) e abra `Farm Neptune.dc.html`. A lógica está na classe `Component`, dentro do `<script data-dc-script>` no fim do arquivo. Toda a simulação fica em `INIT`, `tick()`, `startJob()`, `confirm()` e `doUpload()`, que são justamente as partes a substituir por chamadas reais. A função `parseGcode()` já lê a miniatura e o tempo estimado de um arquivo .gcode local e pode ser reaproveitada.

## Fidelidade
**Alta fidelidade.** Cores, tipografia, espaçamento e interações são finais. O design segue o design system **Nocturne**: o stylesheet `_ds/.../styles.css` traz todos os tokens e as classes `.btn`, `.tag`, `.nav`, `.dialog`, `.input`. Copie esse CSS para o projeto e use as mesmas classes e variáveis.

---

## Telas / Views

### 1. Painel (grade de impressoras)
**Cabeçalho** (classe `.nav`). É uma linha flex com wrap, padding de `--space-6` × `--space-8`. Da esquerda para a direita:
- **Bloco do título:**
  - "Farm · Neptune 4 Max" em 16px/500;
  - abaixo, o subtítulo "8 impressoras · Klipper / Moonraker · sincronizado agora" em 12px, `--color-neutral-500`.
- **Tags de resumo:**
  - `tag tag-accent` com "N imprimindo";
  - `tag tag-outline` com "N pausada";
  - `tag tag-neutral` com "N livre" (soma de ociosas e concluídas);
  - `tag tag-outline` com cor coral e o texto "N erro".
- **Texto "Próxima a terminar"** em 12px, `--color-neutral-400`, no formato "Próxima a terminar: Max 04 em 22m".
- **À direita** (margin-left:auto):
  - `btn btn-primary` com o ícone `ph-upload-simple` e o texto "Enviar G-code";
  - `btn btn-secondary` coral com o ícone `ph-hand-palm` e o texto "Parar todas".

**Grade.** Padding de `--space-8` e gap de `--space-6`. Usa `repeat(auto-fill, minmax(max(300px, (100% − (cols−1)·gap)/cols), 1fr))`, onde `cols` vale 4 por padrão (o tweak permite 4, 3 ou 2). As colunas nunca ficam abaixo de 300px.

**Card da impressora.** Fundo `--color-surface`, `--radius-lg` (14px), padding `--space-6`, coluna flex com gap de `--space-4`, cursor pointer. A borda é um box-shadow:
- normal: `--shadow-sm`;
- pausada: `0 0 0 1px --color-neutral-600`;
- erro: `0 0 0 1px oklch(0.6 0.12 28)`.

O conteúdo do card, de cima para baixo:
1. **Topo:**
   - nome ("Max 01") em 16px/500;
   - IP em JetBrains Mono 12px, `--color-neutral-500`;
   - tag de status à direita.
2. **Miniatura:**
   - aspect-ratio 4/3, `--radius-md`;
   - fundo `radial-gradient(ellipse at 50% 70%, --color-accent-900, --color-bg 75%)`;
   - a imagem fica centralizada em 80%, com `contain`;
   - sem miniatura, mostra o ícone `ph-cube` (52px, `--color-accent-700`) e a legenda mono 11px "miniatura do G-code", ou "mesa vazia" quando não há arquivo;
   - pausada ou em erro, a opacidade cai para 0.45; pausada, também aparece o ícone `ph-pause-circle` (56px) sobreposto.
3. **Nome do arquivo** em 13px, `--color-neutral-300`, com reticências.
4. **Imprimindo ou pausada:**
   - barra de 4px com trilho `--color-neutral-800`;
   - preenchimento `--color-accent` com glow `0 0 10px --color-accent` (quando pausada, o preenchimento é `--color-neutral-500`);
   - abaixo da barra, a % em 24px/500 à esquerda;
   - à direita, "restam 2h 14m" em 13px e "término 18:42" em 12px neutral-500. Se o término cair no dia seguinte, o texto vira "término amanhã 03:10".
5. **Por estado:**
   - ociosa: "Pronta para imprimir" e "Próximo: arquivo.gcode", ou "Fila vazia";
   - concluída: ícone check + "Concluída — retire a peça da mesa" em `--color-accent-300`;
   - erro: caixa com fundo coral a 14%, texto mono 12px `oklch(0.82 0.08 28)` com a mensagem do Klipper.
6. **Temperaturas** em 12px, neutral-400, com os valores em `--color-text`:
   - "Bico 219° / 220°";
   - "Mesa 60° / 60°".
7. **Ações** (linha flex com wrap, margin-top:auto):

   | Estado | Botões |
   |---|---|
   | Imprimindo | "Pausar" (`btn-secondary`, flex:1) e "Cancelar" (`btn-ghost`) |
   | Pausada | "Continuar" (`btn-primary`, flex:1) e "Cancelar" (`btn-ghost`) |
   | Ociosa, com fila | "Iniciar próximo" (`btn-primary`) |
   | Concluída, com fila | "Mesa livre · próximo" (`btn-primary`) |
   | Livre, fila vazia | "Enviar arquivo" |
   | Erro | "FIRMWARE_RESTART" |

   Os cliques nos botões não abrem o detalhe (`stopPropagation`).

### 2. Detalhe (drawer à direita)
Abre ao clicar no card.
- **Backdrop:** `--color-bg` a 70%; clicar nele fecha o drawer.
- **Drawer:**
  - `aside` fixo à direita, largura `min(580px, 100vw)`;
  - fundo `--color-surface`, `--shadow-lg`, padding `--space-8`;
  - **display:grid com `grid-auto-rows:max-content`** (no flex os filhos encolhiam), gap de `--space-8`, overflow auto.
- **Conteúdo, de cima para baixo:**
  1. Nome em 22px/500, a linha "IP · Neptune 4 Max · Klipper" em mono 12px, a tag de status e o botão de fechar (`btn btn-icon btn-ghost`, ícone `ph-x`).
  2. Miniatura grande, aspect 16/10, com o mesmo gradiente do card.
  3. A % em 40px/500 e o nome do arquivo; barra de 6px.
  4. Grade de 3 colunas com rótulo em 12px neutral-500 e valor em 16px/500:
     - Restante;
     - Término previsto;
     - Decorrido;
     - Camada (ex.: "142 / 380");
     - Altura Z;
     - Filamento (m usados / total).
  5. Caixa de erro, quando houver.
  6. **Ações:**
     - Pausar, Continuar, "Cancelar impressão", Iniciar próximo ou FIRMWARE_RESTART, conforme o estado;
     - "Emergência (M112)" coral, sempre visível, alinhado à direita.
  7. **Temperaturas** (rótulo em caixa alta 12px, letter-spacing .06em). Uma linha para o Bico e uma para a Mesa:
     - ícone em accent;
     - temperatura atual em 20px/500;
     - "alvo" + `input.input` numérico com 84px de largura (máximo de 300 °C no bico e 110 °C na mesa);
     - "Desligar" (`btn-ghost`), que leva o alvo a 0.
  8. **Fila · N:**
     - botão "+ Adicionar", que abre o envio já com esta impressora pré-selecionada;
     - cada item fica numa linha com fundo `--color-bg`: miniatura 44px, nome, "estimado 3h 10m", "Iniciar" (só quando a impressora está livre), ↑ subir e lixeira.

### 3. Modal "Enviar G-code"
Usa `.dialog-backdrop` e `.dialog`, com largura `min(620px, 92vw)`.
- **Dropzone:**
  - borda tracejada `--color-neutral-700`, que fica accent no hover;
  - aceita clique e drag-and-drop;
  - texto "Arraste arquivos .gcode aqui ou clique para escolher";
  - subtítulo explicando que a miniatura e o tempo estimado são lidos do próprio arquivo.
- **Lista de arquivos escolhidos:** miniatura 40px, nome e tempo estimado.
- **"Destino":**
  - grade de 4 colunas com as 8 impressoras;
  - cada uma é um toggle com nome e status; selecionada = `btn-primary`, não selecionada = `btn-ghost`;
  - atalhos "Só as livres" e "Todas".
- **Ações:**
  - "Cancelar";
  - "Adicionar à fila";
  - "Enviar e imprimir nas livres", que inicia direto nas impressoras ociosas ou concluídas e põe na fila das demais.
- Os dois botões de envio ficam desabilitados sem arquivo ou sem destino.

### 4. Diálogo de confirmação
Usa `.dialog`, com largura `min(440px, 92vw)`. Tem título, corpo em neutral-300, "Voltar" e o botão de confirmação coral. Há três variações:

| Variação | Título | Corpo |
|---|---|---|
| Cancelar | "Cancelar impressão em Max 0X?" | "O Klipper executa CANCEL_PRINT…" |
| Emergência | "Parada de emergência em Max 0X?" | Explica o M112 e a necessidade de FIRMWARE_RESTART |
| Parar todas | "Parada de emergência em todas as 8?" | Avisa que as impressões em andamento serão perdidas |

---

## Estados da impressora (UI) ↔ Klipper
O protótipo tem 5 estados: `printing | paused | idle | done | error`. A produção deve acrescentar um sexto, **`offline`**, para quando o websocket cair: card com opacidade reduzida, tag "Offline" e reconexão automática com backoff.

| UI | Origem no Moonraker |
|---|---|
| printing | `print_stats.state == "printing"` |
| paused | `print_stats.state == "paused"` |
| done | `print_stats.state == "complete"` (o card continua "Concluída" até alguém confirmar "Mesa livre") |
| idle | `print_stats.state` igual a `standby` ou `cancelled` |
| error | `webhooks.state` igual a `shutdown` ou `error`, ou `print_stats.state == "error"`. A mensagem vem de `webhooks.state_message` ou `print_stats.message` |
| offline | websocket fechado, ou `klippy_disconnected` |

## Motor — API do Moonraker (por impressora)
Na Neptune 4, de fábrica, o Moonraker responde em `http://<IP>:7125`.

**Conexão e tempo real.** Abra o WebSocket `ws://<IP>:7125/websocket` (JSON-RPC 2.0), um por impressora. Depois de conectar, chame `printer.objects.subscribe`:
```json
{"jsonrpc":"2.0","method":"printer.objects.subscribe","id":1,"params":{"objects":{
  "print_stats":null,"virtual_sdcard":["progress"],"extruder":["temperature","target"],
  "heater_bed":["temperature","target"],"webhooks":null,"toolhead":["position"],"gcode_move":["gcode_position"]}}}
```
A resposta traz o estado inicial. Depois disso chegam deltas em `notify_status_update`, que devem ser mesclados com merge profundo. Escute também `notify_klippy_ready`, `notify_klippy_shutdown` e `notify_klippy_disconnected`.

**Campos usados na UI:**
- Progresso: `virtual_sdcard.progress`, de 0 a 1.
- Decorrido: `print_stats.print_duration`, em segundos e sem contar pausas.
- Restante: o preferido é `metadata.estimated_time − print_duration`. A alternativa é `print_duration / progress − print_duration`. Combinar os dois, como o Fluidd faz, é opcional.
- ETA: `agora + restante`.
- Camada: `print_stats.info.current_layer` / `total_layer`. Esses campos exigem `SET_PRINT_STATS_INFO` no G-code do slicer; sem eles, use `gcode_position[2] / metadata.layer_height`.
- Filamento: `print_stats.filament_used` (em mm, dividir por 1000) e `metadata.filament_total`.
- Temperaturas: `extruder.temperature` / `target` e `heater_bed.temperature` / `target`.

**Miniatura.** Chame `GET /server/files/metadata?filename=<print_stats.filename>`, pegue o maior item de `thumbnails[]` e carregue `GET /server/files/gcodes/<relative_path>`, codificando o caminho. Guarde a URL em cache por arquivo.

**Comandos (HTTP POST):**

| Ação na UI | Endpoint |
|---|---|
| Pausar | `/printer/print/pause` |
| Continuar | `/printer/print/resume` |
| Cancelar | `/printer/print/cancel` |
| Iniciar arquivo | `/printer/print/start?filename=<nome>` |
| Emergência (M112) | `/printer/emergency_stop` |
| FIRMWARE_RESTART | `/printer/firmware_restart` |
| Temperatura alvo | `/printer/gcode/script?script=SET_HEATER_TEMPERATURE HEATER=extruder TARGET=220` (para a mesa, `HEATER=heater_bed`) |
| Parar todas | `emergency_stop` em paralelo para as 8 (`Promise.allSettled`) |

**Envio de arquivo.** Faça `POST /server/files/upload` em multipart com os campos `file` e `root=gcodes`. Para imprimir logo após o upload, acrescente `print=true`. Mostre o progresso do upload, usando `XMLHttpRequest.upload.onprogress`.

**Fila.** Use a fila nativa do Moonraker (`[job_queue]` no `moonraker.conf`, com `automatic_transition: false` para que a peça seja retirada antes do próximo trabalho):

| Ação | Chamada |
|---|---|
| Ler a fila | `GET /server/job_queue/status` |
| Adicionar | `POST /server/job_queue/job?filenames=a.gcode,b.gcode` |
| Remover | `DELETE /server/job_queue/job?job_ids=<id>` |
| Iniciar o próximo | `POST /server/job_queue/start` |
| Notificação de mudança | `notify_job_queue_changed` |

A API não tem reordenação, então "subir" um item é feito removendo e readicionando a fila na nova ordem. Se o Moonraker de fábrica da Elegoo não tiver o `job_queue`, mantenha a fila no cliente ou num backend pequeno.

**Configuração e rede:**
- As impressoras ficam num arquivo `printers.json` com `[{ "name": "Max 01", "host": "192.168.0.111" }, …]`, editável numa tela simples de configurações.
- **CORS:** em cada impressora, adicione a origem do painel em `moonraker.conf`, na seção `[authorization]` → `cors_domains`, e a sub-rede em `trusted_clients`. A alternativa é servir o painel por um backend Node com proxy para as 8 impressoras, o que também resolve o acesso remoto.

## Gerenciamento de estado
- Um store com `printers: Record<id, PrinterState>`, onde `PrinterState` reúne conexão, objetos do Klipper, metadata do arquivo atual, URL da miniatura e fila.
- Estado da UI:
  - `selectedId`, que controla o drawer;
  - `confirm` (`{kind, printerId}`);
  - `upload` (`{files, targets[], progress}`).
- Um flag local por impressora, `bedCleared`, para o fluxo "Concluída → Mesa livre · próximo".
- Os valores derivados (%, restante, ETA, os contadores do cabeçalho, "próxima a terminar") são calculados com seletores. Re-renderize no máximo a 2 Hz.

## Design tokens (Nocturne — `styles.css`)

**Cores:**
- Fundo `--color-bg` #161826
- Superfície `--color-surface` #232532
- Texto `--color-text` #e9e9ed
- Accent `--color-accent` #9184d9
- Escala neutral: 300 #cfd3e5 · 400 #b2b6ca · 500 #9397ab · 600 #75798c · 700 #595d6c · 800 #3f424d · 900 #292b31
- Escala accent: 300 #d2cefd · 600 #796cbf · 700 #5d5294 · 900 #2b2741
- **Erro / emergência** (fora do DS, só para perigo):
  - texto/ícone `oklch(0.76 0.12 28)`;
  - borda `oklch(0.6 0.12 28)`;
  - texto em caixa `oklch(0.82 0.08 28)`;
  - fundo `color-mix(oklch(0.6 0.12 28) 14%, transparent)`.
- Fundo da página: `radial-gradient(1200px 500px at 0 0, --color-accent-900, transparent 70%)` sobre `--color-bg`.

**Espaçamento:** `--space-1` 2.8 · `-2` 5.6 · `-3` 8.4 · `-4` 11.2 · `-6` 16.8 · `-8` 22.4 px.

**Raios:** `--radius-sm` 4 · `-md` 8 · `-lg` 14 px.

**Sombras:**
- `--shadow-sm`: `0 0 0 1px #3f424d`
- `--shadow-md`: `0 0 0 1px #595d6c, 0 6px 18px rgba(0,0,0,.55)`
- `--shadow-lg`: `0 0 0 1px #9397ab, 0 16px 40px rgba(0,0,0,.65)`

**Tipografia:**
- Inter 400/500, com títulos no máximo em 500;
- JetBrains Mono para IPs e mensagens do Klipper;
- tamanhos: 11, 12, 13, 14 (base), 16, 20, 22, 24 e 40 px.

**Ícones:** Phosphor (`@phosphor-icons/web` ou `@phosphor-icons/react`). Usados: upload-simple, hand-palm, cube, pause-circle, pause, play, x, check-circle, thermometer-simple, square-half-bottom, arrow-clockwise, plus, arrow-up, trash, file-arrow-up.

## Interações
- Hover, foco e disabled vêm das classes do DS. O foco é `outline 2px accent`, com offset de 2px.
- Clicar no card abre o drawer. Os botões dentro do card não propagam o clique.
- Ações destrutivas (cancelar, M112, parar todas) sempre pedem confirmação. Pausar, continuar e iniciar não pedem.
- Feedback otimista: enquanto aguarda a resposta da impressora, o botão fica desabilitado com spinner. Em caso de falha, mostre um toast com o erro retornado pelo Moonraker.
- Responsivo: a grade cai de 4 para 3 e depois 2 colunas (mínimo de 300px por coluna); o cabeçalho quebra linha; o drawer ocupa 100% da largura em telas estreitas.

## Assets
Não há imagens. As miniaturas vêm do próprio G-code, pelo Moonraker. Os ícones são Phosphor.

## Arquivos
- `screenshots/`: 01-painel, 02-detalhe, 03-enviar-gcode, 04-confirmar-cancelar (capturas a ~910px de largura; em desktop largo a grade tem 4 colunas).
- `Farm Neptune.dc.html`: protótipo completo, com template, lógica e dados simulados.
- `support.js`: runtime necessário para abrir o protótipo.
- `_ds/nocturne-…/styles.css`: tokens e componentes do Nocturne (copie para o projeto).
- `_ds/nocturne-…/_ds_bundle.js`: bundle do DS usado pelo protótipo.
