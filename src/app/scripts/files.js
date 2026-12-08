import { el, fetchJson, formatBytes, formatRelative, icons, toast } from "./utils.js";
import { currentDevices, identity } from "./presence.js";

const viewMeta = {
  upload: {
    title: "Enviar arquivo",
    subtitle: "Escolha os arquivos e para onde eles vão",
    icon: icons.upload,
  },
  files: {
    title: "Arquivos no servidor",
    subtitle: "Tudo o que está guardado na máquina da casa",
    icon: icons.file,
  },
  inbox: {
    title: "Caixa de entrada",
    subtitle: "Arquivos recebidos de outros aparelhos",
    icon: icons.inbox,
  },
};

/** @type {File[]} */
let pending = [];

/** @type {any[]} */
let files = [];

/** @type {any[]} */
let inbox = [];

let selectedDestination = "server";
let busy = false;
let wired = false;

/**
 * @returns {HTMLDialogElement | null}
 */
function modal() {
  return /** @type {HTMLDialogElement | null} */ (document.getElementById("modal"));
}

/**
 * @param {string} id
 * @param {string} text
 */
function setText(id, text) {
  const element = document.getElementById(id);
  if (element) element.textContent = text;
}

/**
 * Aparelhos diferentes do atual.
 * @returns {any[]}
 */
function otherDevices() {
  return currentDevices().filter((device) => device.id !== identity.id);
}

/**
 * Abre o painel modal em uma das funções do app.
 * @param {"upload" | "files" | "inbox"} view
 * @param {{ destination?: string }} [options]
 */
export function openPanel(view, options = {}) {
  const dialog = modal();
  if (!dialog) return;

  const meta = viewMeta[view] || viewMeta.upload;

  setText("modal-title", meta.title);
  setText("modal-subtitle", meta.subtitle);

  const icon = document.getElementById("modal-icon");
  if (icon) icon.innerHTML = meta.icon;

  document.getElementById("view-upload")?.toggleAttribute("hidden", view !== "upload");
  document.getElementById("view-files")?.toggleAttribute("hidden", view !== "files");
  document.getElementById("view-inbox")?.toggleAttribute("hidden", view !== "inbox");

  if (view === "upload") {
    setUploadDestination(options.destination || "server");
    renderDestination();
    renderQueue();

    if (options.destination === "device" && otherDevices().length === 0) {
      toast("Nenhum outro aparelho conectado — o arquivo será guardado no servidor.", "info");
    }
  }

  if (!dialog.open) dialog.showModal();

  if (view === "files") void loadFiles(true);
  if (view === "inbox") void loadInbox(true);
}

export function closePanel() {
  const dialog = modal();
  if (dialog?.open) dialog.close();
}

function resetUpload() {
  pending = [];
  renderQueue();

  const progress = document.getElementById("progress");
  const bar = document.getElementById("progress-bar");
  const error = document.getElementById("upload-error");

  if (progress) progress.hidden = true;
  if (bar) bar.style.width = "0%";
  if (error) {
    error.hidden = true;
    error.textContent = "";
  }

  setBusy(false);
}

/**
 * Define o destino inicial do envio.
 * @param {string} mode "server", "device" ou o id de um aparelho
 */
function setUploadDestination(mode) {
  const devices = otherDevices();

  if (mode === "device") {
    selectedDestination = devices.length > 0 ? devices[0].id : "server";
    return;
  }

  if (mode !== "server" && devices.some((device) => device.id === mode)) {
    selectedDestination = mode;
    return;
  }

  selectedDestination = "server";
}

function renderDestination() {
  const select = /** @type {HTMLSelectElement | null} */ (document.getElementById("destination"));
  if (!select) return;

  const devices = otherDevices();
  const options = [new Option("Servidor da casa (todos os aparelhos)", "server")];

  for (const device of devices) {
    options.push(new Option(`${device.client.name} · ${device.os} · ${device.ip}`, device.id));
  }

  select.replaceChildren(...options);

  const isValid = selectedDestination === "server" || devices.some((device) => device.id === selectedDestination);
  if (!isValid) selectedDestination = "server";

  select.value = selectedDestination;
}

/**
 * @param {File[]} files
 */
function addFiles(files) {
  pending.push(...files);
  renderQueue();
}

function renderQueue() {
  const queue = document.getElementById("queue");
  const submit = /** @type {HTMLButtonElement | null} */ (document.getElementById("upload-submit"));
  if (!queue) return;

  queue.replaceChildren(
    ...pending.map((file, index) => {
      const item = el("li", "queue__item");
      const name = el("span", "queue__name", file.name);
      const size = el("span", "queue__size", formatBytes(file.size));
      const remove = el("button", "queue__remove");
      remove.type = "button";
      remove.title = "Remover da lista";
      remove.innerHTML = icons.close;
      remove.addEventListener("click", () => {
        pending.splice(index, 1);
        renderQueue();
      });

      item.append(name, size, remove);
      return item;
    }),
  );

  if (submit) submit.disabled = pending.length === 0 || busy;
}

/**
 * @param {boolean} busy
 */
function setBusy(busy) {
  busy = busy;

  const submit = /** @type {HTMLButtonElement | null} */ (document.getElementById("upload-submit"));
  const cancel = /** @type {HTMLButtonElement | null} */ (document.getElementById("upload-cancel"));

  if (submit) {
    submit.disabled = busy || pending.length === 0;
    submit.textContent = busy ? "Enviando..." : "Enviar";
  }

  if (cancel) cancel.disabled = busy;
}

/**
 * Envia um arquivo em streaming com progresso.
 * @param {File} file
 * @param {(fraction: number) => void} onProgress
 * @returns {Promise<any>}
 */
function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const params = new URLSearchParams({ name: file.name });

    xhr.open("PUT", `/api/files/upload?${params.toString()}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("X-File-Type", file.type || "application/octet-stream");
    xhr.setRequestHeader("X-Device-Id", identity.id);
    xhr.setRequestHeader("X-Device-Name", identity.name);

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    });

    xhr.addEventListener("load", () => {
      /** @type {any} */
      let payload = {};
      try {
        payload = JSON.parse(xhr.responseText);
      } catch {
        payload = {};
      }

      if (xhr.status >= 200 && xhr.status < 300 && payload.file) resolve(payload.file);
      else reject(new Error(payload.error || `Falha no upload (${xhr.status})`));
    });

    xhr.addEventListener("error", () => reject(new Error("Falha de rede durante o upload")));

    xhr.send(file);
  });
}

/**
 * @param {string} fileId
 * @param {string[]} targets
 */
function sendFile(fileId, targets) {
  return fetchJson(`/api/files/${fileId}/transfer`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Device-Id": identity.id,
      "X-Device-Name": identity.name,
    },
    body: JSON.stringify({ targets }),
  });
}

async function submitUpload() {
  if (busy || pending.length === 0) return;

  const destination = selectedDestination;
  const bar = document.getElementById("progress-bar");
  const progress = document.getElementById("progress");
  const error = document.getElementById("upload-error");

  if (progress) progress.hidden = false;
  if (error) error.hidden = true;

  setBusy(true);

  try {
    /** @type {any[]} */
    const uploaded = [];

    for (const [index, file] of pending.entries()) {
      const created = await uploadFile(file, (fraction) => {
        const overall = (index + fraction) / pending.length;
        if (bar) bar.style.width = `${Math.round(overall * 100)}%`;
      });

      uploaded.push(created);
    }

    if (destination !== "server") {
      for (const file of uploaded) await sendFile(file.id, [destination]);
      toast(`${uploaded.length} arquivo(s) enviados para o aparelho`, "success");
    } else {
      toast(`${uploaded.length} arquivo(s) salvos no servidor`, "success");
    }

    await loadFiles();
    await loadInbox();
    closePanel();
  } catch (uploadError) {
    if (error) {
      error.hidden = false;
      error.textContent = uploadError.message;
    }
    toast(uploadError.message, "error");
  } finally {
    setBusy(false);
  }
}

/**
 * Linha de um arquivo da lista do servidor.
 * @param {any} file
 * @returns {HTMLLIElement}
 */
function fileRow(file) {
  const item = el("li", "file");
  const main = el("div", "file__main");

  const icon = el("span", "file__icon");
  icon.innerHTML = icons.file;

  const info = el("div", "file__info");
  info.append(
    el("strong", "file__name", file.name),
    el(
      "span",
      "file__meta",
      `${formatBytes(file.size)} · enviado por ${file.ownerName} · ${formatRelative(file.uploadedAt)}`,
    ),
  );

  const actions = el("div", "file__actions");

  const download = el("a", "icon-btn");
  download.setAttribute("href", `/api/files/${file.id}/download`);
  download.setAttribute("title", "Baixar arquivo");
  download.innerHTML = icons.download;
  actions.append(download);

  if (file.ownerId === identity.id) {
    const remove = el("button", "icon-btn icon-btn--danger");
    remove.setAttribute("type", "button");
    remove.setAttribute("title", "Remover do servidor");
    remove.innerHTML = icons.trash;
    remove.addEventListener("click", () => void removeFile(file));
    actions.append(remove);
  }

  if (otherDevices().length > 0) {
    const share = el("button", "icon-btn");
    share.setAttribute("type", "button");
    share.setAttribute("title", "Enviar para um aparelho");
    share.innerHTML = icons.send;
    share.addEventListener("click", () => toggleShare(item, file));
    actions.append(share);
  }

  main.append(icon, info, actions);
  item.append(main);

  return item;
}

/**
 * Abre/fecha a linha de envio para outro aparelho.
 * @param {HTMLElement} row
 * @param {any} file
 */
function toggleShare(row, file) {
  const existing = row.querySelector(".file__share");

  if (existing) {
    existing.remove();
    return;
  }

  const shareRow = el("div", "file__share");
  const select = el("select");
  const devices = otherDevices();

  for (const device of devices) {
    select.append(new Option(`${device.client.name} · ${device.os}`, device.id));
  }

  const send = el("button", "btn btn--primary btn--sm", "Enviar");
  send.setAttribute("type", "button");
  send.addEventListener("click", async () => {
    try {
      await sendFile(file.id, [select.value]);
      toast(`"${file.name}" enviado`, "success");
      shareRow.remove();
      await loadInbox();
    } catch (sendError) {
      toast(sendError.message, "error");
    }
  });

  shareRow.append(select, send);
  row.append(shareRow);
}

/**
 * @param {any} item
 * @returns {HTMLLIElement}
 */
function inboxRow(item) {
  const { transfer, file } = item;
  const row = el("li", "file");
  const main = el("div", "file__main");

  const icon = el("span", "file__icon");
  icon.innerHTML = icons.inbox;

  const info = el("div", "file__info");
  info.append(
    el("strong", "file__name", file ? file.name : "Arquivo removido"),
    el(
      "span",
      "file__meta",
      `${transfer.fromName} · ${formatRelative(transfer.createdAt)}${transfer.receivedAt ? " · recebido" : ""}`,
    ),
  );

  const actions = el("div", "file__actions");

  if (file) {
    const download = el("a", "icon-btn");
    download.setAttribute("href", `/api/files/${file.id}/download`);
    download.setAttribute("title", "Baixar arquivo");
    download.innerHTML = icons.download;
    actions.append(download);
  }

  if (!transfer.receivedAt) {
    const ack = el("button", "icon-btn");
    ack.setAttribute("type", "button");
    ack.setAttribute("title", "Marcar como recebido");
    ack.innerHTML = icons.check;
    ack.addEventListener("click", async () => {
      try {
        await fetchJson(
          `/api/files/transfers/${transfer.id}/received?deviceId=${encodeURIComponent(identity.id)}`,
          { method: "POST" },
        );
        await loadInbox();
      } catch (ackError) {
        toast(ackError.message, "error");
      }
    });
    actions.append(ack);
  }

  main.append(icon, info, actions);
  row.append(main);

  return row;
}

/**
 * @param {any} file
 */
async function removeFile(file) {
  if (!window.confirm(`Remover "${file.name}" do servidor?`)) return;

  try {
    await fetchJson(`/api/files/${file.id}`, {
      method: "DELETE",
      headers: { "X-Device-Id": identity.id },
    });
    toast("Arquivo removido", "success");
    await loadFiles();
  } catch (error) {
    toast(error.message, "error");
  }
}

function renderFiles() {
  const list = document.getElementById("files-list");
  if (!list) return;

  const summary = document.getElementById("files-summary");
  if (summary) summary.textContent = `${files.length} ${files.length === 1 ? "arquivo" : "arquivos"}`;

  if (files.length === 0) {
    list.replaceChildren(el("li", "empty", "Nenhum arquivo no servidor ainda."));
  } else {
    list.replaceChildren(...files.map(fileRow));
  }

  const stat = document.getElementById("stat-files");
  if (stat) stat.textContent = String(files.length);
}

function renderInbox() {
  const list = document.getElementById("inbox-list");
  const empty = document.getElementById("inbox-empty");
  if (!list) return;

  if (inbox.length === 0) {
    list.replaceChildren();
    if (empty) empty.hidden = false;
    return;
  }

  if (empty) empty.hidden = true;
  list.replaceChildren(...inbox.map(inboxRow));
}

function updateInboxBadge() {
  const badge = document.getElementById("inbox-badge");
  if (!badge) return;

  const pending = inbox.filter((item) => item.transfer.receivedAt === null && item.file).length;
  badge.hidden = pending === 0;
  badge.textContent = String(pending);
}

/**
 * Carrega a lista de arquivos do servidor.
 * @param {boolean} [showError]
 */
export async function loadFiles(showError = false) {
  try {
    const payload = await fetchJson("/api/files");
    files = Array.isArray(payload.files) ? payload.files : [];
    renderFiles();
  } catch (error) {
    if (showError) toast(error.message, "error");
  }
}

/**
 * Carrega a caixa de entrada do aparelho atual.
 * @param {boolean} [showError]
 */
export async function loadInbox(showError = false) {
  try {
    const payload = await fetchJson(`/api/files/inbox?deviceId=${encodeURIComponent(identity.id)}`);
    inbox = Array.isArray(payload.items) ? payload.items : [];
    renderInbox();
    updateInboxBadge();
  } catch (error) {
    if (showError) toast(error.message, "error");
  }
}

/**
 * Reage a notificações enviadas pelo servidor.
 * @param {any} payload
 */
export function handleNotify(payload) {
  if (!payload || typeof payload.type !== "string") return;

  if (payload.type === "files") {
    void loadFiles();
    return;
  }

  if (payload.type === "transfer") {
    void loadInbox();
    if (typeof payload.message === "string") toast(payload.message, "success");
  }
}

function wireDropzone() {
  const dropzone = document.getElementById("dropzone");
  if (!dropzone) return;

  /** @param {DragEvent} event */
  const stop = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };

  for (const name of ["dragenter", "dragover"]) {
    dropzone.addEventListener(name, (event) => {
      stop(event);
      dropzone.classList.add("dropzone--active");
    });
  }

  for (const name of ["dragleave", "dragend"]) {
    dropzone.addEventListener(name, (event) => {
      stop(event);
      dropzone.classList.remove("dropzone--active");
    });
  }

  dropzone.addEventListener("drop", (event) => {
    stop(event);
    dropzone.classList.remove("dropzone--active");

    const dropped = event.dataTransfer?.files;
    if (dropped && dropped.length > 0) addFiles([...dropped]);
  });

  window.addEventListener("dragover", (event) => event.preventDefault());
  window.addEventListener("drop", (event) => event.preventDefault());
}

/**
 * Liga os eventos da área de arquivos (executar uma única vez).
 */
export function initFiles() {
  if (wired) return;
  wired = true;

  const dialog = modal();

  dialog?.addEventListener("close", resetUpload);
  dialog?.addEventListener("click", (event) => {
    if (event.target === dialog) closePanel();
  });

  document.getElementById("modal-close")?.addEventListener("click", () => closePanel());
  document.getElementById("upload-cancel")?.addEventListener("click", () => closePanel());
  document.getElementById("upload-submit")?.addEventListener("click", () => void submitUpload());
  document.getElementById("files-refresh")?.addEventListener("click", () => void loadFiles(true));

  const input = /** @type {HTMLInputElement | null} */ (document.getElementById("file-input"));
  input?.addEventListener("change", () => {
    if (input.files && input.files.length > 0) addFiles([...input.files]);
    input.value = "";
  });

  const destination = /** @type {HTMLSelectElement | null} */ (document.getElementById("destination"));
  destination?.addEventListener("change", () => {
    selectedDestination = destination.value;
  });

  wireDropzone();
  void loadFiles();
  void loadInbox();
}
