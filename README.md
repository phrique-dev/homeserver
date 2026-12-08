# homeserver

Servidor da casa: uma única aplicação que reúne os serviços usados na rede local.

## O que tem

- **Painel de dispositivos**: lista em tempo real (SSE) dos aparelhos acessando o site,
  com IP, sistema, navegador e tempo de conexão.
- **Como os outros te veem**: compara a visão local do seu aparelho com a visão do
  servidor (IP, sistema, navegador, nome exibido e página atual).
- **Enviar para o servidor**: upload em streaming (sem limite de tamanho, com barra de
  progresso) para a pasta `storage/`.
- **Enviar entre aparelhos**: manda um arquivo para a caixa de entrada de outro
  aparelho conectado, com notificação em tempo real.
- **Arquivos no servidor**: lista, download, envio para outro aparelho e remoção
  (apenas quem enviou pode remover).
- **Caixa de entrada**: arquivos recebidos de outros aparelhos, com confirmação de
  recebimento.

## Rodar

```bash
bun install
bun run dev
```

O servidor escuta em `0.0.0.0:8080`:

- Local: `http://localhost:8080/`
- Rede: `http://<ip-da-maquina>:8080/`

## Estrutura

```
src/
  index.ts             ponto de entrada
  server.ts            Express, rotas de info e arquivos estáticos
  devices.ts           registro de aparelhos conectados + stream SSE
  files.ts             armazenamento em disco e transferências
  routes/
    devices.routes.ts  /api/devices
    files.routes.ts    /api/files
  app/
    index.html         painel principal
    styles/            base.css, dashboard.css
    scripts/           main.js, presence.js, files.js, utils.js
storage/               arquivos enviados (ignorado pelo git)
```

## API

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/info` | IP, porta e uptime do servidor |
| GET | `/api/devices` | snapshot dos aparelhos conectados |
| GET | `/api/devices/stream` | stream SSE (registra e transmite a lista) |
| PATCH | `/api/devices/me` | renomeia o aparelho |
| GET | `/api/files` | arquivos guardados no servidor |
| GET | `/api/files/inbox` | caixa de entrada de um aparelho |
| PUT | `/api/files/upload` | upload em streaming (`?name=` + `X-Device-Id`) |
| GET | `/api/files/:id/download` | download |
| DELETE | `/api/files/:id` | remove (somente o autor) |
| POST | `/api/files/:id/transfer` | envia para outros aparelhos |
| POST | `/api/files/transfers/:id/received` | confirma recebimento |

## Tipos

```bash
bun check
```
