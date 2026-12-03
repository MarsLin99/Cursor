import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const app = dirname(root);
const api = spawn(process.execPath, ["server/index.mjs"], {
  cwd: app,
  stdio: "inherit",
  env: { ...process.env, PORT: "5180" },
});
const vite = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "5179"], {
  cwd: app,
  stdio: "inherit",
});

function stop() {
  api.kill();
  vite.kill();
  process.exit(0);
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
api.on("exit", (code) => {
  if (code) process.exit(code);
});
vite.on("exit", (code) => {
  if (code) process.exit(code);
});
