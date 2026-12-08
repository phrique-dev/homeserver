import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { countFiles, ensureStorage } from "./files.ts";
import { listDevices } from "./devices.ts";
import { registerDevicesRoutes } from "./routes/devices.routes.ts";
import { registerFilesRoutes } from "./routes/files.routes.ts";
import { toRecord } from "./utils.ts";

const appDir: string = path.join(import.meta.dir, "app");
const startedAt: number = Date.now();

export function runApp(port: number, hostname: string): Express {
  const app: Express = express();

  ensureStorage();

  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/info", (_request: Request, response: Response) => {
    response.json({
      name: "HomeServer",
      ip: getMachineIp() ?? "localhost",
      port,
      startedAt,
      uptime: Math.round((Date.now() - startedAt) / 1000),
      devices: listDevices().length,
      files: countFiles(),
    });
  });

  registerDevicesRoutes(app);
  registerFilesRoutes(app);

  app.use(express.static(appDir));

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    const record: Record<string, unknown> = toRecord(error);
    const isBodyError: boolean =
      error instanceof SyntaxError || record["type"] === "entity.parse.failed";

    if (!isBodyError) console.error("[homeserver]", error);
    if (response.headersSent) return;

    if (isBodyError) {
      response.status(400).json({ error: "Corpo da requisição inválido" });
      return;
    }

    response.status(500).json({ error: "Erro interno no servidor" });
  });

  app.listen(port, hostname, () => {
    console.log(`[homeserver] escutando em http://${hostname}:${port}`);
  });

  return app;
}

export function getMachineIp(): string | undefined {
  const redes = networkInterfaces();

  for (const rede of Object.keys(redes)) {
    const netlist = redes[rede];
    if (!netlist) continue;

    for (const net of netlist) {
      if (net.family == "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }
}
