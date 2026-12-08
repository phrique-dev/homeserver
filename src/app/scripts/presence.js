import { el, formatRelative, icons } from "./utils.js";

const idKey = "homeserver.deviceId";
const nameKey = "homeserver.deviceName";
const refreshMs = 5000;

/**
 * @typedef {"desktop" | "mobile" | "tablet" | "unknown"} DeviceType
 * @typedef {{ name: string, screen: string, viewport: string, language: string, timezone: string, platform: string }} ClientProfile
 * @typedef {{ id: string, ip: string, userAgent: string, browser: string, os: string, deviceType: DeviceType, client: ClientProfile, path: string, connectedAt: number, lastSeenAt: number }} DeviceInfo
 * @typedef {{ serverTime: number, devices: DeviceInfo[] }} DeviceSnapshot
 */

/** Identidade local do aparelho. */
export const identity = {
  /** @type {string} */
  id: "",
  /** @type {string} */
  name: "",
};

/** @type {DeviceSnapshot | null} */
let snapshot = null;

/** @type {EventSource | null} */
let source = null;

/** @type {((snapshot: DeviceSnapshot) => void) | null} */
let snapshotHandler = null;

/** @type {((payload: any) => void) | null} */
let notifyHandler = null;

/**
 * Nome amigável padrão para um aparelho novo.
 * @returns {string}
 */
function defaultDeviceName() {
  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  const touchPoints = navigator.maxTouchPoints || 0;

  if (/win/i.test(platform)) return "PC Windows";
  if (/ipad/i.test(platform) || (/mac/i.test(platform) && touchPoints > 1)) return "iPad";
  if (/iphone|ipod/i.test(platform)) return "iPhone";
  if (/mac/i.test(platform)) return "Mac";
  if (/android/i.test(platform)) return "Android";
  if (/linux/i.test(platform)) return "PC Linux";

  return "Dispositivo";
}

/**
 * Gera um id estável para o aparelho.
 *
 * `crypto.randomUUID` só existe em contexto seguro (HTTPS ou localhost); como
 * a casa acessa pelo IP da rede via HTTP, precisamos de alternativas.
 * @returns {string}
 */
function createId() {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }

    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    }
  } catch {
    // Contexto restrito: cai no fallback abaixo.
  }

  return `aparelho-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * @param {string} key
 * @returns {string | null}
 */
function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * @param {string} key
 * @param {string} value
 */
function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Sem localStorage o aparelho funciona só nesta sessão.
  }
}

/**
 * Identifica o aparelho no localStorage (id estável + nome editável).
 */
export function initIdentity() {
  let id = readStorage(idKey);

  if (!id) {
    id = createId();
    writeStorage(idKey, id);
  }

  let name = readStorage(nameKey);

  if (!name) {
    name = defaultDeviceName();
    writeStorage(nameKey, name);
  }

  identity.id = id;
  identity.name = name;

  const input = /** @type {HTMLInputElement | null} */ (document.getElementById("device-name"));
  if (input) input.value = name;
}

/**
 * Perfil que o aparelho relata sobre si mesmo.
 * @returns {clientProfile}
 */
function clientProfile() {
  return {
    name: identity.name,
    screen: `${screen.width}×${screen.height}`,
    viewport: `${window.innerWidth}×${window.innerHeight}`,
    language: navigator.language || "—",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "—",
    platform: navigator.userAgentData?.platform || navigator.platform || "—",
  };
}

/**
 * Indicador de conexão ao vivo no topo.
 * @param {boolean} online
 */
function setLive(online) {
  const pill = document.getElementById("live-pill");
  const label = document.getElementById("live-label");
  if (!pill || !label) return;

  pill.classList.toggle("pill--offline", !online);
  label.textContent = online ? "Ao vivo" : "Reconectando";
}

function connect() {
  if (source) source.close();

  const params = new URLSearchParams({
    deviceId: identity.id,
    ...clientProfile(),
    path: window.location.pathname,
  });

  source = new EventSource(`/api/devices/stream?${params.toString()}`);

  source.onopen = () => setLive(true);
  source.onerror = () => setLive(false);

  source.onmessage = (event) => {
    /** @type {DeviceSnapshot} */
    const incoming = JSON.parse(event.data);
    snapshot = incoming;
    if (snapshotHandler) snapshotHandler(incoming);
  };

  source.addEventListener("notify", (event) => {
    /** @type {any} */
    const payload = JSON.parse(/** @type {MessageEvent} */ (event).data);
    if (notifyHandler) notifyHandler(payload);
  });
}

/**
 * Inicia o acompanhamento de dispositivos em tempo real.
 * @param {{ onSnapshot?: (snapshot: DeviceSnapshot) => void, onNotify?: (payload: any) => void }} handlers
 */
export function startPresence(handlers) {
  initIdentity();
  snapshotHandler = handlers.onSnapshot || null;
  notifyHandler = handlers.onNotify || null;

  connect();

  window.setInterval(() => {
    if (snapshot && snapshotHandler) snapshotHandler(snapshot);
  }, refreshMs);
}

/**
 * Lista atual de aparelhos conectados.
 * @returns {DeviceInfo[]}
 */
export function currentDevices() {
  return snapshot ? snapshot.devices : [];
}

/**
 * Altera o nome exibido para os outros aparelhos.
 * @param {string} name
 * @returns {Promise<boolean>}
 */
export async function renameDevice(name) {
  const trimmed = name.trim().slice(0, 28);
  if (!trimmed) return false;

  identity.name = trimmed;
  writeStorage(nameKey, trimmed);

  await fetch(`/api/devices/me?deviceId=${encodeURIComponent(identity.id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: trimmed }),
  });

  connect();

  return true;
}

/**
 * Monta a linha de um aparelho.
 * @param {DeviceInfo} device
 * @returns {HTMLLIElement}
 */
function deviceRow(device) {
  const item = el("li", "device");
  if (device.id === identity.id) item.classList.add("device--self");

  const icon = el("span", `device__icon device__icon--${device.deviceType}`);
  icon.innerHTML = icons[device.deviceType] || icons.unknown;

  const info = el("div", "device__info");
  const title = el("strong", "device__name", device.client.name || "Aparelho sem nome");

  if (device.id === identity.id) title.append(el("span", "tag", "você"));

  const meta = el(
    "span",
    "device__meta",
    [device.os, device.browser, device.ip].filter((value) => value.length > 0).join(" · "),
  );

  info.append(title, meta);

  const time = el("span", "device__time", formatRelative(device.connectedAt));
  time.title = `Conectado desde ${new Date(device.connectedAt).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;

  item.append(icon, info, time);

  return item;
}

/**
 * Preenche uma lista chave/valor.
 * @param {HTMLElement} container
 * @param {Array<[string, string]>} entries
 */
function fillKv(container, entries) {
  container.replaceChildren(
    ...entries.map(([key, value]) => {
      const row = el("div", "kv__row");
      row.append(el("dt", "kv__key", key), el("dd", "kv__value", value));
      return row;
    }),
  );
}

/**
 * Atualiza os cards "sua visão" e "visão dos outros".
 * @param {DeviceInfo | null} self
 */
function renderSelf(self) {
  const local = document.getElementById("self-local");
  const remote = document.getElementById("self-remote");
  if (!local || !remote) return;

  fillKv(local, [
    ["Aparelho", navigator.userAgentData?.platform || navigator.platform || "—"],
    ["Tela", `${screen.width}×${screen.height}`],
    ["Janela", `${window.innerWidth}×${window.innerHeight}`],
    ["Idioma", navigator.language || "—"],
    ["Fuso", Intl.DateTimeFormat().resolvedOptions().timeZone || "—"],
    ["Nome local", identity.name],
  ]);

  fillKv(remote, [
    ["Nome exibido", self ? self.client.name : "aguardando conexão"],
    ["Endereço IP", self ? self.ip : "—"],
    ["Sistema", self ? self.os : "—"],
    ["Navegador", self ? self.browser : "—"],
    ["Conectado", self ? formatRelative(self.connectedAt) : "—"],
    ["Página", self ? self.path : "—"],
  ]);

  const input = /** @type {HTMLInputElement | null} */ (document.getElementById("device-name"));
  if (input && document.activeElement !== input) {
    input.value = self ? self.client.name : identity.name;
  }
}

/**
 * Renderiza o painel de dispositivos.
 * @param {DeviceSnapshot} snapshot
 */
export function renderDevices(snapshot) {
  const list = document.getElementById("device-list");
  if (!list) return;

  const devices = [...snapshot.devices].sort((a, b) => {
    if (a.id === identity.id) return -1;
    if (b.id === identity.id) return 1;
    return a.connectedAt - b.connectedAt;
  });

  const count = document.getElementById("device-count");
  const stat = document.getElementById("stat-devices");
  if (count) count.textContent = `${devices.length} online`;
  if (stat) stat.textContent = String(devices.length);

  if (devices.length === 0) {
    list.replaceChildren(el("li", "devices__empty", "Nenhum aparelho conectado no momento."));
  } else {
    list.replaceChildren(...devices.map(deviceRow));
  }

  const self = devices.find((device) => device.id === identity.id) || null;
  renderSelf(self);
}
