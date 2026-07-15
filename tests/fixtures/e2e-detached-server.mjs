import { writeFile } from "node:fs/promises";
import net from "node:net";
import { join } from "node:path";

const control = process.env.E2E_FIXTURE_CONTROL;
if (!control) throw new Error("Missing E2E fixture control path");

await writeFile(join(control, "server.pid"), `${process.pid}\n`);
const server = net.createServer();
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
const address = server.address();
if (!address || typeof address === "string") throw new Error("Missing port");
await writeFile(join(control, "port"), `${address.port}\n`);
await writeFile(join(control, "ready"), "ready\n");
if (process.env.E2E_FIXTURE_IGNORE_SIGNALS === "1") {
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => {});
  }
}
setInterval(() => {}, 1000);
