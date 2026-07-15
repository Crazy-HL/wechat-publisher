import { spawn } from "node:child_process";
const child = spawn("npm", ["exec", "--", "next", "dev", "-H", "127.0.0.1"], { stdio: "inherit", shell: false });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 1));
