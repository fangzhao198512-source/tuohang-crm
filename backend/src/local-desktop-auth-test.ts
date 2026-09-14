import assert from "node:assert/strict";
import type { Request } from "express";
import {
  localDesktopAutoLoginEnabled,
  localDesktopSessionRequestAllowed,
  localDesktopUserEmail
} from "./local-desktop-auth.js";

function requestFixture(overrides: {
  remoteAddress?: string;
  origin?: string;
  host?: string;
  marker?: string;
} = {}) {
  const headers: Record<string, string> = {
    origin: overrides.origin ?? "http://127.0.0.1:4192",
    host: overrides.host ?? "127.0.0.1:4192",
    "x-goodjob-local-session": overrides.marker ?? "1"
  };
  return {
    socket: { remoteAddress: overrides.remoteAddress ?? "127.0.0.1" },
    headers,
    get(name: string) { return headers[name.toLowerCase()]; }
  } as unknown as Request;
}

const enabledEnv = {
  LOCAL_DESKTOP_AUTO_LOGIN: "true",
  BACKEND_HOST: "127.0.0.1",
  INITIAL_ADMIN_EMAIL: "Admin@Tuohang.Local"
};

assert.equal(localDesktopAutoLoginEnabled(enabledEnv), true);
assert.equal(localDesktopAutoLoginEnabled({ ...enabledEnv, LOCAL_DESKTOP_AUTO_LOGIN: "false" }), false);
assert.equal(localDesktopAutoLoginEnabled({ ...enabledEnv, BACKEND_HOST: "0.0.0.0" }), false);
assert.equal(localDesktopSessionRequestAllowed(requestFixture(), enabledEnv), true);
assert.equal(localDesktopSessionRequestAllowed(requestFixture({ remoteAddress: "::ffff:127.0.0.1" }), enabledEnv), true);
assert.equal(localDesktopSessionRequestAllowed(requestFixture({ remoteAddress: "192.168.1.9" }), enabledEnv), false);
assert.equal(localDesktopSessionRequestAllowed(requestFixture({ origin: "https://example.com" }), enabledEnv), false);
assert.equal(localDesktopSessionRequestAllowed(requestFixture({ marker: "" }), enabledEnv), false);
assert.equal(localDesktopUserEmail(enabledEnv), "admin@tuohang.local");
assert.equal(localDesktopUserEmail({ ...enabledEnv, LOCAL_DESKTOP_USER_EMAIL: "Owner@Local.Test" }), "owner@local.test");

console.log("local desktop auth test passed");

