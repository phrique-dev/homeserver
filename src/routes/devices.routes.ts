import type { Express, Request } from "express";
import { attachStream, registerDevice, snapshot, updateDeviceName, type clientProfile } from "../devices.ts";
import { readString, toRecord } from "../utils.ts";

function profileFromRequest(request: Request): clientProfile {
  return {
    name: readString(request.query["name"], "Dispositivo"),
    screen: readString(request.query["screen"], "—"),
    viewport: readString(request.query["viewport"], "—"),
    language: readString(request.query["language"], "—"),
    timezone: readString(request.query["timezone"], "—"),
    platform: readString(request.query["platform"], "—"),
  };
}

export function registerDevicesRoutes(app: Express): void {
  app.get("/api/devices", (_request, response) => {
    response.json(snapshot());
  });

  // Stream em tempo real: ao conectar, o aparelho é registrado e passa a
  // receber a lista completa de dispositivos a cada mudança.
  app.get("/api/devices/stream", (request, response) => {
    const deviceId: string = readString(request.query["deviceId"], "");

    if (!deviceId) {
      response.status(400).json({ error: "deviceId é obrigatório" });
      return;
    }

    registerDevice(deviceId, request, profileFromRequest(request));
    attachStream(deviceId, response);
  });

  app.patch("/api/devices/me", (request, response) => {
    const deviceId: string = readString(request.query["deviceId"], "");
    const body: Record<string, unknown> = toRecord(request.body);
    const name: string = readString(body["name"], "").slice(0, 28);

    if (!deviceId) {
      response.status(400).json({ error: "deviceId é obrigatório" });
      return;
    }

    if (!name) {
      response.status(400).json({ error: "Escolha um nome para o aparelho" });
      return;
    }

    const device = updateDeviceName(deviceId, name);

    if (!device) {
      response.status(404).json({ error: "Dispositivo não está conectado" });
      return;
    }

    response.json({ device });
  });
}
