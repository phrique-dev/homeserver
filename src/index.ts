import { getMachineIp, runApp } from "./server.ts";

const port: number = 8080;
const address: string = "0.0.0.0";
const ip: string | undefined = getMachineIp();

runApp(port, address);

console.log("[homeserver] servidor iniciado");
console.log(`[homeserver] local: http://localhost:${port}/`);
if (ip) {
  console.log(`[homeserver] rede:  http://${ip}:${port}/`);
}
