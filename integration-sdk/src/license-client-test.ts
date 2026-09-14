import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  activateLicense,
  authorizeProductLine,
  machineHash,
  requestLicensePermit,
  resolveLicenseConfigPath,
  TUOHANG_PRODUCT_ID,
  validateServerUrl,
  type LicenseClientConfig
} from "./license-client.js";

assert.equal(validateServerUrl("https://license.example.com/tuohang-license"), "https://license.example.com/tuohang-license");
assert.equal(validateServerUrl("https://license.example.com/tuohang-license/"), "https://license.example.com/tuohang-license");
assert.equal(validateServerUrl("http://localhost:4196/"), "http://localhost:4196");
assert.throws(() => validateServerUrl("https://license.example.com/a%2Fb"), /不含查询参数/);
assert.throws(() => validateServerUrl("https://license.example.com/tuohang-license?x=1"), /不含查询参数/);

const authority = generateKeyPairSync("ed25519", {
  publicKeyEncoding: { format: "pem", type: "spki" },
  privateKeyEncoding: { format: "pem", type: "pkcs8" }
});
function responseEnvelope(value: unknown) {
  const payload = Buffer.from(JSON.stringify(value)).toString("base64url");
  return { payload, signature: sign(null, Buffer.from(payload), authority.privateKey).toString("base64url") };
}
const deviceHash = machineHash();
const code = `TH-${"A".repeat(32)}`;
const folder = mkdtempSync(join(tmpdir(), "tuohang-client-license-"));
const configPath = join(folder, "license", "tuohang-license.json");
let activationCalls = 0;
try {
  await assert.rejects(activateLicense(configPath, "http://127.0.0.1:4196", authority.publicKey, code, {
    deviceHash,
    fetcher: async () => { activationCalls += 1; throw new Error("simulated timeout"); }
  }), /无法核验/);
  assert.equal(activationCalls, 1);
  const pending = JSON.parse(readFileSync(configPath, "utf8")) as LicenseClientConfig;
  assert.equal(pending.productId, TUOHANG_PRODUCT_ID);
  assert.equal(pending.licenseId, "");

  const activated = await activateLicense(configPath, "http://127.0.0.1:4196", authority.publicKey, code, {
    deviceHash,
    fetcher: async (_url, init) => {
      activationCalls += 1;
      const body = JSON.parse(String(init?.body));
      assert.equal(body.productId, TUOHANG_PRODUCT_ID);
      return new Response(JSON.stringify(responseEnvelope({ productId: TUOHANG_PRODUCT_ID, licenseId: "license-test", deviceHash,
        deviceKey: pending.publicKey, expiresAt: "2026-10-14T08:00:00.000Z" })));
    }
  });
  assert.equal(activated.licenseId, "license-test");
  assert.equal(activationCalls, 2);
  const config = JSON.parse(readFileSync(configPath, "utf8")) as LicenseClientConfig;
  assert.equal(config.productId, TUOHANG_PRODUCT_ID);

  const permit = await requestLicensePermit(config, "outreach", {
    deviceHash,
    fetcher: async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.productId, TUOHANG_PRODUCT_ID);
      const proof = JSON.parse(Buffer.from(body.proof.payload, "base64url").toString());
      const serverTime = Date.now();
      return new Response(JSON.stringify(responseEnvelope({ ...proof, productId: TUOHANG_PRODUCT_ID,
        revision: 2, serverTime: new Date(serverTime).toISOString(), expiresAt: new Date(serverTime + 60_000).toISOString(),
        validUntil: new Date(serverTime + 10_000).toISOString(), productLineLimit: 1, salesSeatLimit: 1 })));
    }
  });
  assert.equal(permit.revision, 2);
  assert.equal(permit.productLineLimit, 1);
  assert.equal(permit.salesSeatLimit, 1);
  assert.ok(readFileSync(`${configPath}.product-lines`, "utf8").includes("signature"));

  const previousConfigPath = process.env.TUOHANG_LICENSE_CONFIG;
  const previousFetch = globalThis.fetch;
  process.env.TUOHANG_LICENSE_CONFIG = configPath;
  try {
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      const proof = JSON.parse(Buffer.from(body.proof.payload, "base64url").toString());
      const serverTime = Date.now();
      return new Response(JSON.stringify(responseEnvelope({ ...proof, productId: TUOHANG_PRODUCT_ID,
        revision: 3, serverTime: new Date(serverTime).toISOString(), expiresAt: new Date(serverTime + 60_000).toISOString(),
        validUntil: new Date(serverTime + 10_000).toISOString(), productLineLimit: 1, salesSeatLimit: 1 })));
    }) as typeof fetch;
    const firstLine = await authorizeProductLine(`line_${"b".repeat(32)}`, "c".repeat(64));
    assert.equal(firstLine.productLineUsed, 1);
    assert.equal(firstLine.productLineLimit, 1);
    const renamedId = await authorizeProductLine(`line_${"d".repeat(32)}`, "c".repeat(64));
    assert.equal(renamedId.lineId, firstLine.lineId, "同一业务产品线换 ID 后必须回到原始额度记录");
    await assert.rejects(authorizeProductLine(`line_${"e".repeat(32)}`, "f".repeat(64)), /最多启用 1 条/);
    rmSync(`${configPath}.product-lines`);
    await assert.rejects(authorizeProductLine(firstLine.lineId, "c".repeat(64)), /缺失或损坏/);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousConfigPath === undefined) delete process.env.TUOHANG_LICENSE_CONFIG;
    else process.env.TUOHANG_LICENSE_CONFIG = previousConfigPath;
  }
  await assert.rejects(requestLicensePermit({ ...config, productId: "other" as "tuohang" }, "outreach", { deviceHash }), /不属于拓航 CRM/);
  await assert.rejects(activateLicense(configPath, "http://localhost:4196", authority.publicKey, code, { deviceHash }), /安装包不匹配|已经激活/);

  const previous = process.env.TUOHANG_LICENSE_CONFIG;
  process.env.TUOHANG_LICENSE_CONFIG = "relative-license.json";
  assert.throws(() => resolveLicenseConfigPath(), /绝对路径/);
  if (previous === undefined) delete process.env.TUOHANG_LICENSE_CONFIG; else process.env.TUOHANG_LICENSE_CONFIG = previous;
} finally {
  rmSync(folder, { recursive: true, force: true });
}

console.log("license client tests passed");
