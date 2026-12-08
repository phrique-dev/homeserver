import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Request } from "express";
import { sanitizeFileName } from "./utils.ts";

export const storageDir: string = path.join(import.meta.dir, "..", "storage");
const storePath: string = path.join(storageDir, "store.json");

export interface StoredFile {
  id: string;
  name: string;
  storedName: string;
  size: number;
  mimeType: string;
  uploadedAt: number;
  ownerId: string;
  ownerName: string;
}

export interface Transfer {
  id: string;
  fileId: string;
  toDeviceId: string;
  fromId: string;
  fromName: string;
  createdAt: number;
  receivedAt: number | null;
}

export interface InboxItem {
  transfer: Transfer;
  file: StoredFile | null;
}

export interface UploadOptions {
  name: string;
  mimeType: string;
  ownerId: string;
  ownerName: string;
}

interface StoreShape {
  files: StoredFile[];
  transfers: Transfer[];
}

let store: StoreShape = { files: [], transfers: [] };

/**
 * Garante que a pasta de armazenamento e o índice existam.
 */
export function ensureStorage(): void {
  if (!existsSync(storageDir)) mkdirSync(storageDir, { recursive: true });

  if (!existsSync(storePath)) {
    saveStore();
    return;
  }

  try {
    const parsed: StoreShape = JSON.parse(readFileSync(storePath, "utf8")) as StoreShape;
    store = {
      files: Array.isArray(parsed.files) ? parsed.files : [],
      transfers: Array.isArray(parsed.transfers) ? parsed.transfers : [],
    };
  } catch {
    store = { files: [], transfers: [] };
  }
}

export function saveStore(): void {
  writeFileSync(storePath, JSON.stringify(store, null, 2));
}

export function listFiles(): StoredFile[] {
  return [...store.files];
}

export function getFile(fileId: string): StoredFile | undefined {
  return store.files.find((file: StoredFile) => file.id === fileId);
}

export function filePath(file: StoredFile): string {
  return path.join(storageDir, file.storedName);
}

/**
 * Recebe o corpo da requisição em streaming e grava no disco.
 */
export function saveUpload(request: Request, options: UploadOptions): Promise<StoredFile> {
  ensureStorage();

  return new Promise<StoredFile>((resolve, reject) => {
    const id: string = randomUUID();
    const safeName: string = sanitizeFileName(options.name);
    const storedName: string = `${id}-${safeName}`;
    const tempPath: string = path.join(storageDir, `${id}.part`);
    const finalPath: string = path.join(storageDir, storedName);
    const writeStream = createWriteStream(tempPath);

    let settled: boolean = false;

    function fail(reason: string): void {
      if (settled) return;
      settled = true;

      writeStream.destroy();
      try {
        if (existsSync(tempPath)) unlinkSync(tempPath);
      } catch {
        // Arquivo temporário pode já ter sido removido.
      }

      reject(new Error(reason));
    }

    request.on("aborted", () => fail("Upload interrompido pelo cliente"));
    request.on("error", () => fail("Falha na conexão do upload"));
    writeStream.on("error", () => fail("Falha ao gravar o arquivo no disco"));

    writeStream.on("finish", () => {
      if (settled) return;

      try {
        renameSync(tempPath, finalPath);
        settled = true;

        const file: StoredFile = {
          id,
          name: safeName,
          storedName,
          size: statSync(finalPath).size,
          mimeType: options.mimeType,
          uploadedAt: Date.now(),
          ownerId: options.ownerId,
          ownerName: options.ownerName,
        };

        store.files.unshift(file);
        saveStore();
        resolve(file);
      } catch {
        fail("Falha ao finalizar o arquivo");
      }
    });

    request.pipe(writeStream);
  });
}

export function deleteFile(fileId: string): void {
  const file: StoredFile | undefined = getFile(fileId);
  if (!file) return;

  try {
    unlinkSync(filePath(file));
  } catch {
    // O arquivo físico pode já ter sido removido.
  }

  store.files = store.files.filter((item: StoredFile) => item.id !== fileId);
  store.transfers = store.transfers.filter((transfer: Transfer) => transfer.fileId !== fileId);
  saveStore();
}

export function createTransfers(
  fileId: string,
  targets: string[],
  fromId: string,
  fromName: string,
): Transfer[] {
  const uniqueTargets: Set<string> = new Set(targets.filter((target: string) => target.length > 0));
  const created: Transfer[] = [];

  for (const target of uniqueTargets) {
    const transfer: Transfer = {
      id: randomUUID(),
      fileId,
      toDeviceId: target,
      fromId,
      fromName,
      createdAt: Date.now(),
      receivedAt: null,
    };

    store.transfers.unshift(transfer);
    created.push(transfer);
  }

  if (created.length > 0) saveStore();

  return created;
}

export function listInbox(deviceId: string): InboxItem[] {
  return store.transfers
    .filter((transfer: Transfer) => transfer.toDeviceId === deviceId)
    .map((transfer: Transfer) => ({ transfer, file: getFile(transfer.fileId) ?? null }));
}

export function acknowledgeTransfer(transferId: string, deviceId: string): boolean {
  const transfer: Transfer | undefined = store.transfers.find(
    (item: Transfer) => item.id === transferId && item.toDeviceId === deviceId,
  );

  if (!transfer) return false;

  transfer.receivedAt = Date.now();
  saveStore();

  return true;
}

export function countFiles(): number {
  return store.files.length;
}
