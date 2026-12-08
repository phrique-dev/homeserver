import type { Express, Request } from "express";
import { broadcastEvent, getDevice, sendEvent } from "../devices.ts";
import {
  acknowledgeTransfer,
  createTransfers,
  deleteFile,
  filePath,
  getFile,
  listFiles,
  listInbox,
  saveUpload,
  type StoredFile,
} from "../files.ts";
import { readString, readStringArray, toRecord } from "../utils.ts";

function deviceIdFrom(request: Request): string {
  return readString(request.headers["x-device-id"], "");
}

export function registerFilesRoutes(app: Express): void {
  app.get("/api/files", (_request, response) => {
    response.json({ files: listFiles() });
  });

  app.get("/api/files/inbox", (request, response) => {
    const deviceId: string = readString(request.query["deviceId"], "");

    if (!deviceId) {
      response.status(400).json({ error: "deviceId é obrigatório" });
      return;
    }

    response.json({ items: listInbox(deviceId) });
  });

  // Upload em streaming: o corpo da requisição é o próprio arquivo.
  app.put("/api/files/upload", async (request, response) => {
    const ownerId: string = deviceIdFrom(request);
    const owner = getDevice(ownerId);
    const name: string = readString(request.query["name"], "arquivo");
    const mimeType: string = readString(request.headers["x-file-type"], "application/octet-stream");

    try {
      const file: StoredFile = await saveUpload(request, {
        name,
        mimeType,
        ownerId: owner ? owner.id : "desconhecido",
        ownerName: owner ? owner.client.name : "Dispositivo desconhecido",
      });

      broadcastEvent("notify", {
        type: "files",
        message: `${file.ownerName} enviou "${file.name}"`,
      });

      response.status(201).json({ file });
    } catch {
      response.status(400).json({ error: "Não foi possível salvar o arquivo" });
    }
  });

  app.get("/api/files/:id/download", (request, response) => {
    const file: StoredFile | undefined = getFile(readString(request.params["id"], ""));

    if (!file) {
      response.status(404).json({ error: "Arquivo não encontrado" });
      return;
    }

    response.setHeader("Content-Type", file.mimeType);
    response.download(filePath(file), file.name);
  });

  app.delete("/api/files/:id", (request, response) => {
    const file: StoredFile | undefined = getFile(readString(request.params["id"], ""));
    const deviceId: string = deviceIdFrom(request);

    if (!file) {
      response.status(404).json({ error: "Arquivo não encontrado" });
      return;
    }

    if (file.ownerId !== deviceId) {
      response.status(403).json({ error: "Somente quem enviou pode remover o arquivo" });
      return;
    }

    deleteFile(file.id);
    broadcastEvent("notify", { type: "files", message: `"${file.name}" foi removido` });
    response.json({ ok: true });
  });

  // Envio entre aparelhos: cria uma transferência na caixa de entrada do alvo.
  app.post("/api/files/:id/transfer", (request, response) => {
    const file: StoredFile | undefined = getFile(readString(request.params["id"], ""));
    const body: Record<string, unknown> = toRecord(request.body);
    const targets: string[] = readStringArray(body["targets"]);

    if (!file) {
      response.status(404).json({ error: "Arquivo não encontrado" });
      return;
    }

    if (targets.length === 0) {
      response.status(400).json({ error: "Escolha pelo menos um aparelho" });
      return;
    }

    const fromId: string = deviceIdFrom(request);
    const from = getDevice(fromId);
    const fromName: string = from ? from.client.name : readString(request.headers["x-device-name"], "Alguém");
    const transfers = createTransfers(file.id, targets, fromId, fromName);

    for (const transfer of transfers) {
      sendEvent(transfer.toDeviceId, "notify", {
        type: "transfer",
        message: `${fromName} enviou "${file.name}"`,
      });
    }

    response.status(201).json({ transfers });
  });

  app.post("/api/files/transfers/:id/received", (request, response) => {
    const deviceId: string = readString(request.query["deviceId"], "");
    const acknowledged: boolean = acknowledgeTransfer(readString(request.params["id"], ""), deviceId);

    if (!acknowledged) {
      response.status(404).json({ error: "Transferência não encontrada" });
      return;
    }

    response.json({ ok: true });
  });
}
