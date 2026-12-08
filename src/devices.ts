import type { Request, Response } from "express";
import { readString } from "./utils.ts";

export type DeviceType = "desktop" | "mobile" | "tablet" | "unknown";

/**
 * Informações que o próprio aparelho envia sobre si mesmo.
 */
export interface clientProfile {
  name: string;
  screen: string;
  viewport: string;
  language: string;
  timezone: string;
  platform: string;
}

/**
 * Visão do servidor sobre um aparelho conectado.
 */
export interface DeviceInfo {
  id: string;
  ip: string;
  userAgent: string;
  browser: string;
  os: string;
  deviceType: DeviceType;
  client: clientProfile;
  path: string;
  connectedAt: number;
  lastSeenAt: number;
}

export interface DeviceSnapshot {
  serverTime: number;
  devices: DeviceInfo[];
}

interface ParsedAgent {
  browser: string;
  os: string;
  deviceType: DeviceType;
}

const devices: Map<string, DeviceInfo> = new Map();
const streams: Map<string, Set<Response>> = new Map();
const staleAfterMs: number = 60_000;

function detectUserAgent(userAgent: string): ParsedAgent {
  const ua: string = userAgent.toLowerCase();

  let os: string = "Desconhecido";
  let deviceType: DeviceType = "unknown";

  if (ua.includes("windows nt")) {
    os = "Windows";
    deviceType = "desktop";
  } else if (ua.includes("android")) {
    os = "Android";
    deviceType = ua.includes("mobile") ? "mobile" : "tablet";
  } else if (ua.includes("iphone") || ua.includes("ipod")) {
    os = "iOS";
    deviceType = "mobile";
  } else if (ua.includes("ipad")) {
    os = "iPadOS";
    deviceType = "tablet";
  } else if (ua.includes("cros")) {
    os = "ChromeOS";
    deviceType = "desktop";
  } else if (ua.includes("mac os x") || ua.includes("macintosh")) {
    os = "macOS";
    deviceType = "desktop";
  } else if (ua.includes("linux")) {
    os = "Linux";
    deviceType = "desktop";
  }

  let browser: string = "Navegador";

  if (ua.includes("edg/")) browser = "Edge";
  else if (ua.includes("opr/") || ua.includes("opera")) browser = "Opera";
  else if (ua.includes("samsungbrowser")) browser = "Samsung Internet";
  else if (ua.includes("firefox") || ua.includes("fxios")) browser = "Firefox";
  else if (ua.includes("chrome") || ua.includes("crios")) browser = "Chrome";
  else if (ua.includes("safari")) browser = "Safari";
  else if (ua.includes("curl")) browser = "Terminal";

  return { browser, os, deviceType };
}

/**
 * IP do visitante, considerando proxies locais.
 */
export function getClientIp(request: Request): string {
  const forwarded: unknown = request.headers["x-forwarded-for"];
  const forwardedValue: string | undefined =
    typeof forwarded === "string" ? forwarded.split(",")[0]?.trim() : undefined;
  const raw: string = forwardedValue ?? request.socket.remoteAddress ?? "desconhecido";
  return raw.startsWith("::ffff:") ? raw.slice(7) : raw;
}

export function registerDevice(deviceId: string, request: Request, profile: clientProfile): DeviceInfo {
  const existing: DeviceInfo | undefined = devices.get(deviceId);
  const userAgent: string = readString(request.headers["user-agent"], "");
  const agent: ParsedAgent = detectUserAgent(userAgent);
  const now: number = Date.now();

  const device: DeviceInfo = {
    id: deviceId,
    ip: getClientIp(request),
    userAgent,
    browser: agent.browser,
    os: agent.os,
    deviceType: agent.deviceType,
    client: profile,
    path: existing ? existing.path : "/",
    connectedAt: existing ? existing.connectedAt : now,
    lastSeenAt: now,
  };

  devices.set(deviceId, device);
  broadcastSnapshot();

  return device;
}

export function getDevice(deviceId: string): DeviceInfo | undefined {
  return devices.get(deviceId);
}

export function listDevices(): DeviceInfo[] {
  return [...devices.values()].sort((a: DeviceInfo, b: DeviceInfo) => a.connectedAt - b.connectedAt);
}

export function updateDeviceName(deviceId: string, name: string): DeviceInfo | undefined {
  const device: DeviceInfo | undefined = devices.get(deviceId);
  if (!device) return undefined;

  device.client.name = name;
  device.lastSeenAt = Date.now();
  broadcastSnapshot();

  return device;
}

export function snapshot(): DeviceSnapshot {
  return { serverTime: Date.now(), devices: listDevices() };
}

export function attachStream(deviceId: string, response: Response): void {
  response.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
  });
  response.flushHeaders();

  const existing: Set<Response> | undefined = streams.get(deviceId);
  if (existing) existing.add(response);
  else streams.set(deviceId, new Set<Response>([response]));

  writeEvent(response, "message", snapshot());

  response.on("close", () => detachStream(deviceId, response));
}

function detachStream(deviceId: string, response: Response): void {
  const streamSet: Set<Response> | undefined = streams.get(deviceId);
  if (!streamSet) return;

  streamSet.delete(response);
  if (streamSet.size > 0) return;

  streams.delete(deviceId);

  // Pequena carência: recarregar a página ou reconectar não faz o aparelho
  // "desaparecer" para os outros dispositivos.
  setTimeout(() => {
    if (streams.has(deviceId)) return;
    devices.delete(deviceId);
    broadcastSnapshot();
  }, 1500);
}

function writeEvent(response: Response, event: string, data: unknown): void {
  try {
    response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // O aparelho pode ter desconectado no meio do envio.
  }
}

function broadcastSnapshot(): void {
  broadcastEvent("message", snapshot());
}

export function broadcastEvent(event: string, data: unknown): void {
  for (const streamSet of streams.values()) {
    for (const response of streamSet) writeEvent(response, event, data);
  }
}

export function sendEvent(deviceId: string, event: string, data: unknown): void {
  const streamSet: Set<Response> | undefined = streams.get(deviceId);
  if (!streamSet) return;

  for (const response of streamSet) writeEvent(response, event, data);
}

function pruneStaleDevices(): void {
  const now: number = Date.now();
  let changed: boolean = false;

  for (const [deviceId, device] of devices) {
    const isConnected: boolean = streams.has(deviceId);
    if (!isConnected && now - device.lastSeenAt > staleAfterMs) {
      devices.delete(deviceId);
      changed = true;
    }
  }

  if (changed) broadcastSnapshot();
}

setInterval(() => {
  pruneStaleDevices();

  for (const streamSet of streams.values()) {
    for (const response of streamSet) {
      try {
        response.write(": ping\n\n");
      } catch {
        // Conexão morta: o evento de close limpa o registro.
      }
    }
  }
}, 15_000);
