import type { Request } from "express";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1"]);

function normalizedRemoteAddress(value = "") {
  const address = value.trim().toLowerCase();
  return address.startsWith("::ffff:") ? address.slice("::ffff:".length) : address;
}

export function localDesktopAutoLoginEnabled(env: NodeJS.ProcessEnv = process.env) {
  const backendHost = (env.BACKEND_HOST || "127.0.0.1").trim().toLowerCase();
  return env.LOCAL_DESKTOP_AUTO_LOGIN === "true"
    && env.CONTAINER_NETWORK_BIND !== "true"
    && LOOPBACK_HOSTS.has(backendHost);
}

export function localDesktopSessionRequestAllowed(req: Request, env: NodeJS.ProcessEnv = process.env) {
  if (!localDesktopAutoLoginEnabled(env)) return false;
  if (!LOOPBACK_HOSTS.has(normalizedRemoteAddress(req.socket.remoteAddress))) return false;
  if (req.get("x-goodjob-local-session") !== "1") return false;

  const origin = String(req.headers.origin || "").trim();
  const host = String(req.get("host") || "").trim().toLowerCase();
  if (!origin || !host) return false;
  try {
    const parsed = new URL(origin);
    return ["http:", "https:"].includes(parsed.protocol)
      && parsed.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

export function localDesktopUserEmail(env: NodeJS.ProcessEnv = process.env) {
  return (env.LOCAL_DESKTOP_USER_EMAIL || env.INITIAL_ADMIN_EMAIL || "").trim().toLowerCase();
}

