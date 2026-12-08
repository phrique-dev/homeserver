import { el, fetchJson, toast } from "./utils.js";
import { initIdentity, renameDevice, renderDevices, startPresence } from "./presence.js";
import { handleNotify, initFiles, openPanel } from "./files.js";

function startClock() {
  const clock = () => {
    const now = new Date();
    const time = document.getElementById("stat-clock");
    const date = document.getElementById("stat-date");

    if (time) {
      time.textContent = now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    }

    if (date) {
      date.textContent = now.toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "short",
      });
    }
  };

  clock();
  window.setInterval(clock, 1000);
}

async function loadServerInfo() {
  try {
    /** @type {any} */
    const info = await fetchJson("/api/info");
    const address = document.getElementById("server-address");
    if (address) address.textContent = `${info.ip}:${info.port}`;
  } catch {
    // O servidor pode estar reiniciando; a conexão ao vivo avisa o usuário.
  }
}

function wireServices() {
  const buttons = document.querySelectorAll("[data-panel]");

  for (const button of buttons) {
    button.addEventListener("click", () => {
      const panel = button.getAttribute("data-panel");
      const destination = button.getAttribute("data-destination") || undefined;

      if (panel === "files" || panel === "inbox") {
        openPanel(panel);
        return;
      }

      openPanel("upload", destination ? { destination } : {});
    });
  }
}

function wireRename() {
  const form = document.getElementById("rename-form");
  const input = /** @type {HTMLInputElement | null} */ (document.getElementById("device-name"));
  if (!form || !input) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    try {
      const renamed = await renameDevice(input.value);

      if (!renamed) {
        toast("Digite um nome para o aparelho", "error");
        return;
      }

      toast("Nome do aparelho atualizado", "success");
    } catch (error) {
      toast(error.message, "error");
    }
  });
}

function boot() {
  initIdentity();
  initFiles();
  wireServices();
  wireRename();
  startClock();
  void loadServerInfo();

  startPresence({ onSnapshot: renderDevices, onNotify: handleNotify });
}

try {
  boot();
} catch (error) {
  console.error("[homeserver] falha ao iniciar o painel", error);

  const devices = document.getElementById("device-list");
  if (devices) {
    devices.innerHTML = "";
    devices.append(el("li", "devices__empty", "Não foi possível iniciar o painel. Recarregue a página."));
  }

  toast("Falha ao iniciar o painel. Recarregue a página.", "error");
}
