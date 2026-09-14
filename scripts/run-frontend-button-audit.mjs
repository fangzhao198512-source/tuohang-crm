import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const children = [];

function start(args, env) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  child.stdout.on("data", (chunk) => process.stdout.write(chunk));
  child.stderr.on("data", (chunk) => process.stderr.write(chunk));
  children.push(child);
  return child;
}

async function waitFor(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: root,
      env: process.env,
      stdio: "inherit",
      windowsHide: true
    });
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
}

try {
  start(["node_modules/tsx/dist/cli.mjs", "backend/src/server.ts"], {
    NODE_ENV: "e2e",
    CRM_STORE: "memory",
    PORT: "4288",
    JWT_SECRET: "tuohang-e2e-jwt-secret-at-least-32-characters"
  });
  start(["node_modules/vite/bin/vite.js", "frontend", "--host", "127.0.0.1", "--port", "5288"], {
    VITE_API_TARGET: "http://127.0.0.1:4288"
  });
  await Promise.all([
    waitFor("http://127.0.0.1:4288/api/health"),
    waitFor("http://127.0.0.1:5288/")
  ]);
  const code = await run([
    "node_modules/@playwright/test/cli.js",
    "test",
    "--config",
    "frontend/playwright.running.config.ts",
    ...process.argv.slice(2)
  ]);
  process.exitCode = code;
} finally {
  for (const child of children) {
    if (!child.killed) child.kill();
  }
}
