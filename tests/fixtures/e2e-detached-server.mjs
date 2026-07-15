import { writeFile } from "node:fs/promises";
import net from "node:net";
import { join } from "node:path";
import {
  e2eProcessRegistryEnvironmentVariable,
  registerCurrentE2EProcessFromEnvironment,
} from "../e2e/process-registry.ts";
import { e2eSuiteTokenEnvironmentVariable } from "../e2e/suite-ownership.ts";

const control = process.env.E2E_FIXTURE_CONTROL;
if (!control) throw new Error("Missing E2E fixture control path");

const registration =
  process.env[e2eProcessRegistryEnvironmentVariable] &&
  process.env[e2eSuiteTokenEnvironmentVariable]
    ? registerCurrentE2EProcessFromEnvironment()
    : undefined;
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
if (process.send) process.send("registered-and-serving");
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    if (process.env.E2E_FIXTURE_IGNORE_SIGNALS === "1") return;
    server.close(() => {
      registration?.unregister();
      process.exit(0);
    });
  });
}
setInterval(() => {}, 1000);
