import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign, verify } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { homedir, hostname, platform } from "node:os";
import { performance } from "node:perf_hooks";

// The friend-distribution build changes this literal to true. It must not expose an edition switch in its UI.
export const LICENSED_DISTRIBUTION = false;
export const LICENSED_AUTHORITY_KEY = "";
export const LICENSED_SERVER_URL = "";
export const TUOHANG_PRODUCT_ID = "tuohang" as const;
export type LicenseOperation = "crm.write" | "prospect" | "ai" | "runner" | "outreach" | "integration" | "status";
export interface LicenseClientConfig {
  productId: typeof TUOHANG_PRODUCT_ID;
  serverUrl: string; authorityKey: string; licenseId: string; deviceHash: string; privateKey: string; publicKey: string;
}
export type LicenseRuntimeState = "development" | "active" | "not_activated" | "expired" | "suspended" | "unreachable" | "invalid";
export interface LicenseRuntimeStatus {
  productId: typeof TUOHANG_PRODUCT_ID;
  required: boolean;
  state: LicenseRuntimeState;
  canRead: true;
  canExport: true;
  canWrite: boolean;
  canOutbound: boolean;
  message: string;
  expiresAt?: string;
  productLineLimit?: number;
  productLineUsed?: number;
  salesSeatLimit?: number;
}
export class LicenseError extends Error {
  readonly status = 402;
  constructor(public readonly code: string, message: string) { super(message); }
}
export function licenseRequired() {
  return LICENSED_DISTRIBUTION || process.env.TUOHANG_EDITION === "licensed" || Boolean(process.env.TUOHANG_LICENSE_CONFIG);
}
export function resolveLicenseConfigPath() {
  const configured = process.env.TUOHANG_LICENSE_CONFIG?.trim();
  if (configured) {
    if (!isAbsolute(configured)) throw new LicenseError("LICENSE_CONFIG_PATH_INVALID", "拓航授权文件必须使用绝对路径");
    return resolve(configured);
  }
  if (!LICENSED_DISTRIBUTION) return "";
  const base = platform() === "win32"
    ? process.env.LOCALAPPDATA?.trim()
    : process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config");
  if (!base || !isAbsolute(base)) throw new LicenseError("LICENSE_CONFIG_PATH_INVALID", "无法确定拓航授权文件的安全保存位置");
  return join(resolve(base), "Tuohang CRM", "license", "tuohang-license.json");
}
export function machineHash(): string {
  let identity: string;
  if (platform() === "win32") {
    const systemRoot = process.env.SystemRoot || "C:\\Windows";
    const output = execFileSync(`${systemRoot}\\System32\\reg.exe`, ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid", "/reg:64"], { encoding: "utf8", windowsHide: true, timeout: 5000 });
    const match = output.match(/MachineGuid\s+REG_SZ\s+([^\s]+)/u);
    if (!match) throw new LicenseError("DEVICE_ID_UNAVAILABLE", "无法读取本机标识，请联系管理员");
    identity = match[1]!;
  } else if (platform() === "linux") {
    identity = readFileSync("/etc/machine-id", "utf8").trim();
  } else {
    throw new LicenseError("DEVICE_UNSUPPORTED", "授权客户端目前仅支持 Windows 和 Linux");
  }
  return createHash("sha256").update(`tuohang-device-v1:${platform()}:${identity}`).digest("hex");
}
function envelope(value: unknown, privateKey: string) {
  const payload = Buffer.from(JSON.stringify(value)).toString("base64url");
  return { payload, signature: sign(null, Buffer.from(payload), privateKey).toString("base64url") };
}
export function verifiedEnvelope(value: any, key: string): any {
  try {
    if (typeof value?.payload !== "string" || value.payload.length > 16000 || !verify(null, Buffer.from(value.payload), key, Buffer.from(value.signature, "base64url"))) throw new Error();
    return JSON.parse(Buffer.from(value.payload, "base64url").toString());
  } catch { throw new LicenseError("LICENSE_SIGNATURE_INVALID", "授权服务签名验证失败，已停止执行"); }
}
export function validateServerUrl(value: string) {
  const url = new URL(value);
  const rawPath = url.pathname;
  const segments = rawPath.split("/").filter(Boolean);
  const validPath = segments.every(segment => /^[A-Za-z0-9._~-]+$/u.test(segment) && segment !== "." && segment !== "..");
  if (url.username || url.password || url.search || url.hash || !validPath || /%2f|%5c|\\/iu.test(value)
    || (url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname)))) {
    throw new LicenseError("LICENSE_SERVER_INVALID", "授权服务地址必须为不含查询参数的 HTTPS 地址；仅本机测试允许 HTTP");
  }
  return `${url.origin}${rawPath.replace(/\/+$/u, "")}`;
}
async function post(config: LicenseClientConfig, path: string, body: unknown, fetcher: typeof fetch) {
  try {
    const response = await fetcher(`${validateServerUrl(config.serverUrl)}${path}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      redirect: "error", signal: AbortSignal.timeout(8000)
    });
    const raw = await response.text();
    if (raw.length > 24000) throw new Error();
    const result = JSON.parse(raw);
    if (!response.ok) throw new LicenseError(String(result.code || "LICENSE_DENIED"), String(result.message || "拓航授权无效，请联系管理员"));
    return verifiedEnvelope(result, config.authorityKey);
  } catch (error) {
    if (error instanceof LicenseError) throw error;
    throw new LicenseError("LICENSE_UNREACHABLE", "无法核验拓航授权，已暂停自动任务；请检查网络或联系授权管理员");
  }
}
export async function requestLicensePermit(config: LicenseClientConfig, operation: LicenseOperation,
  dependencies: { fetcher?: typeof fetch; deviceHash?: string; monotonic?: () => number } = {}) {
  if (config.productId !== TUOHANG_PRODUCT_ID) throw new LicenseError("LICENSE_PRODUCT_MISMATCH", "授权不属于拓航 CRM");
  const deviceHash = dependencies.deviceHash || machineHash();
  if (deviceHash !== config.deviceHash) throw new LicenseError("LICENSE_DEVICE_MISMATCH", "授权不属于这台电脑，请联系管理员换绑");
  const nonce = randomBytes(24).toString("base64url");
  const clock = dependencies.monotonic || (() => performance.now());
  const start = clock();
  const proof = envelope({ productId: TUOHANG_PRODUCT_ID, licenseId: config.licenseId, deviceHash, nonce, operation }, config.privateKey);
  const permit = await post(config, "/api/permit", { productId: TUOHANG_PRODUCT_ID, licenseId: config.licenseId, proof }, dependencies.fetcher || fetch);
  const serverTime = Date.parse(permit.serverTime), expiresAt = Date.parse(permit.expiresAt), validUntil = Date.parse(permit.validUntil);
  const productLineLimit = Number(permit.productLineLimit);
  // Servers deployed before seat licensing did not sign this field. Fail closed to the
  // original one-seat entitlement until the authority is upgraded.
  const salesSeatLimit = permit.salesSeatLimit === undefined ? 1 : Number(permit.salesSeatLimit);
  const elapsed = clock() - start;
  if (permit.productId !== TUOHANG_PRODUCT_ID || permit.licenseId !== config.licenseId || permit.deviceHash !== deviceHash || permit.nonce !== nonce || permit.operation !== operation
    || !Number.isFinite(serverTime) || !Number.isFinite(expiresAt) || !Number.isFinite(validUntil)
    || !Number.isInteger(productLineLimit) || productLineLimit < 1 || productLineLimit > 100
    || !Number.isInteger(salesSeatLimit) || salesSeatLimit < 1 || salesSeatLimit > 100
    || validUntil <= serverTime || validUntil > expiresAt || validUntil - serverTime > 15000
    || elapsed < 0 || elapsed >= validUntil - serverTime) {
    throw new LicenseError("LICENSE_PERMIT_INVALID", "授权凭证无效或已失效，请重新操作");
  }
  return { expiresAt: permit.expiresAt as string, serverTime: permit.serverTime as string, revision: permit.revision as number, productLineLimit, salesSeatLimit };
}

interface ProductLineClaim { lineId: string; fingerprint: string; claimedAt: string }
interface ProductLineLedger {
  schema: 1;
  productId: typeof TUOHANG_PRODUCT_ID;
  licenseId: string;
  deviceHash: string;
  claims: ProductLineClaim[];
  audit: Array<{ id: string; action: "claim"; lineId: string; fingerprint: string; at: string }>;
}
function productLineLedgerPath(configPath: string) { return `${configPath}.product-lines`; }
function writeProductLineLedger(configPath: string, config: LicenseClientConfig, ledger: ProductLineLedger) {
  writeFileSync(productLineLedgerPath(configPath), JSON.stringify(envelope(ledger, config.privateKey)), { mode: 0o600 });
}
function readProductLineLedger(configPath: string, config: LicenseClientConfig): ProductLineLedger {
  let ledger: ProductLineLedger;
  try { ledger = verifiedEnvelope(JSON.parse(readFileSync(productLineLedgerPath(configPath), "utf8")), config.publicKey); }
  catch { throw new LicenseError("PRODUCT_LINE_LEDGER_INVALID", "拓航产品线授权记录缺失或损坏，请联系管理员处理"); }
  if (ledger.schema !== 1 || ledger.productId !== TUOHANG_PRODUCT_ID || ledger.licenseId !== config.licenseId || ledger.deviceHash !== config.deviceHash
    || !Array.isArray(ledger.claims) || !Array.isArray(ledger.audit)) {
    throw new LicenseError("PRODUCT_LINE_LEDGER_INVALID", "拓航产品线授权记录与当前设备不匹配");
  }
  const lineIds = new Map<string, string>();
  const fingerprints = new Set<string>();
  const claimsValid = ledger.claims.length <= 100 && ledger.claims.every(claim => {
    const valid = /^line_[a-f0-9]{32}$/u.test(claim?.lineId) && /^[a-f0-9]{64}$/u.test(claim?.fingerprint)
      && Number.isFinite(Date.parse(claim?.claimedAt));
    if (!valid || lineIds.has(claim.lineId) || fingerprints.has(claim.fingerprint)) return false;
    lineIds.set(claim.lineId, claim.fingerprint); fingerprints.add(claim.fingerprint); return true;
  });
  const auditValid = ledger.audit.length === ledger.claims.length && ledger.audit.every(entry => entry?.action === "claim"
    && typeof entry.id === "string" && lineIds.get(entry.lineId) === entry.fingerprint && Number.isFinite(Date.parse(entry.at)));
  if (!claimsValid || !auditValid) throw new LicenseError("PRODUCT_LINE_LEDGER_INVALID", "拓航产品线授权记录格式无效");
  return ledger;
}
function readClientConfig(configPath: string): LicenseClientConfig {
  let config: LicenseClientConfig;
  try { config = JSON.parse(readFileSync(configPath, "utf8")); }
  catch { throw new LicenseError("LICENSE_CONFIG_INVALID", "无法读取拓航授权，请重新激活"); }
  if (config.productId !== TUOHANG_PRODUCT_ID || !config.licenseId) throw new LicenseError("LICENSE_CONFIG_INVALID", "拓航授权尚未完成激活");
  if (LICENSED_DISTRIBUTION) { config.authorityKey = LICENSED_AUTHORITY_KEY; config.serverUrl = LICENSED_SERVER_URL; }
  return config;
}
export async function authorizeProductLine(lineId: string, fingerprint: string) {
  if (!licenseRequired()) return { lineId, productLineUsed: 0, productLineLimit: null as number | null };
  if (!/^line_[a-f0-9]{32}$/u.test(lineId) || !/^[a-f0-9]{64}$/u.test(fingerprint)) {
    throw new LicenseError("PRODUCT_LINE_IDENTITY_INVALID", "拓航产品线身份格式无效");
  }
  const configPath = resolveLicenseConfigPath();
  const config = readClientConfig(configPath);
  const permit = await requestLicensePermit(config, "crm.write");
  const ledger = readProductLineLedger(configPath, config);
  const existingById = ledger.claims.find((claim) => claim.lineId === lineId);
  if (existingById && existingById.fingerprint !== fingerprint) {
    throw new LicenseError("PRODUCT_LINE_IDENTITY_CHANGED", "该产品线与首次启用记录不一致，请联系授权管理员");
  }
  const existingByFingerprint = ledger.claims.find((claim) => claim.fingerprint === fingerprint);
  const canonicalLineId = existingById?.lineId || existingByFingerprint?.lineId;
  if (canonicalLineId) return { lineId: canonicalLineId, productLineUsed: ledger.claims.length, productLineLimit: permit.productLineLimit };
  if (ledger.claims.length >= permit.productLineLimit) {
    throw new LicenseError("PRODUCT_LINE_LIMIT_REACHED", `当前授权最多启用 ${permit.productLineLimit} 条内部业务产品线，请联系管理员增加额度`);
  }
  const at = new Date().toISOString();
  ledger.claims.push({ lineId, fingerprint, claimedAt: at });
  ledger.audit.push({ id: randomUUID(), action: "claim", lineId, fingerprint, at });
  writeProductLineLedger(configPath, config, ledger);
  return { lineId, productLineUsed: ledger.claims.length, productLineLimit: permit.productLineLimit };
}
export async function requireLicense(operation: LicenseOperation) {
  if (!licenseRequired()) return;
  const path = resolveLicenseConfigPath();
  if (!path) throw new LicenseError("LICENSE_NOT_ACTIVATED", "拓航尚未激活，请联系管理员取得授权");
  let config: LicenseClientConfig;
  try { config = JSON.parse(readFileSync(path, "utf8")); }
  catch { throw new LicenseError("LICENSE_CONFIG_INVALID", "无法读取拓航授权，请重新激活"); }
  if (LICENSED_DISTRIBUTION) {
    if (!LICENSED_AUTHORITY_KEY || !LICENSED_SERVER_URL) throw new LicenseError("LICENSE_BUILD_INVALID", "授权安装包未配置签发服务，不能运行");
    config.authorityKey = LICENSED_AUTHORITY_KEY;
    config.serverUrl = LICENSED_SERVER_URL;
  }
  return requestLicensePermit(config, operation);
}
function readPendingConfig(configPath: string, serverUrl: string, authorityKey: string): LicenseClientConfig | null {
  if (!existsSync(configPath)) return null;
  let config: LicenseClientConfig;
  try { config = JSON.parse(readFileSync(configPath, "utf8")); }
  catch { throw new LicenseError("LICENSE_CONFIG_INVALID", "无法读取拓航授权，请联系管理员协助重新激活"); }
  if (config.productId !== TUOHANG_PRODUCT_ID || config.serverUrl !== serverUrl || config.authorityKey !== authorityKey
    || typeof config.privateKey !== "string" || typeof config.publicKey !== "string" || !/^[a-f0-9]{64}$/u.test(config.deviceHash)) {
    throw new LicenseError("LICENSE_CONFIG_INVALID", "拓航授权文件与当前安装包不匹配");
  }
  if (config.licenseId) throw new LicenseError("LICENSE_ALREADY_ACTIVATED", "拓航已经激活，无需重复输入激活码");
  return config;
}
export async function activateLicense(configPath: string, serverUrl: string, authorityKey: string, activationCode: string,
  dependencies: { fetcher?: typeof fetch; deviceHash?: string } = {}) {
  if (LICENSED_DISTRIBUTION && (authorityKey !== LICENSED_AUTHORITY_KEY || validateServerUrl(serverUrl) !== LICENSED_SERVER_URL)) {
    throw new LicenseError("LICENSE_AUTHORITY_MISMATCH", "激活服务与安装包签发方不一致");
  }
  serverUrl = validateServerUrl(serverUrl);
  const code = activationCode.trim();
  if (!/^TH-[A-Za-z0-9_-]{24,80}$/u.test(code)) throw new LicenseError("ACTIVATION_CODE_INVALID", "请输入有效的拓航 CRM 激活码");
  if (!isAbsolute(configPath)) throw new LicenseError("LICENSE_CONFIG_PATH_INVALID", "拓航授权文件必须使用绝对路径");
  mkdirSync(dirname(configPath), { recursive: true, mode: 0o700 });
  let config = readPendingConfig(configPath, serverUrl, authorityKey);
  if (!config) {
    const keys = generateKeyPairSync("ed25519", { publicKeyEncoding: { format: "pem", type: "spki" }, privateKeyEncoding: { format: "pem", type: "pkcs8" } });
    config = { productId: TUOHANG_PRODUCT_ID, serverUrl, authorityKey, licenseId: "", deviceHash: dependencies.deviceHash || machineHash(), ...keys };
    // Save the device identity before the network call so a timeout can safely retry the same activation.
    writeFileSync(configPath, JSON.stringify(config), { flag: "wx", mode: 0o600 });
  }
  const activationHash = createHash("sha256").update(code).digest("hex");
  const proof = envelope({ productId: TUOHANG_PRODUCT_ID, deviceHash: config.deviceHash, activationHash }, config.privateKey);
  const activated = await post(config, "/api/activate", { productId: TUOHANG_PRODUCT_ID, activationCode: code, deviceKey: config.publicKey, proof }, dependencies.fetcher || fetch);
  if (activated.productId !== TUOHANG_PRODUCT_ID || activated.deviceHash !== config.deviceHash || activated.deviceKey !== config.publicKey || typeof activated.licenseId !== "string") {
    throw new LicenseError("LICENSE_ACTIVATION_INVALID", "激活回执无效，请联系管理员");
  }
  config.licenseId = activated.licenseId;
  writeFileSync(configPath, JSON.stringify(config), { mode: 0o600 });
  writeProductLineLedger(configPath, config, { schema: 1, productId: TUOHANG_PRODUCT_ID, licenseId: config.licenseId,
    deviceHash: config.deviceHash, claims: [], audit: [] });
  return { licenseId: config.licenseId, expiresAt: activated.expiresAt, computer: hostname() };
}

function statusForError(error: LicenseError): LicenseRuntimeState {
  if (["LICENSE_NOT_ACTIVATED", "LICENSE_CONFIG_INVALID"].includes(error.code)) return "not_activated";
  if (error.code === "LICENSE_EXPIRED") return "expired";
  if (error.code === "LICENSE_SUSPENDED") return "suspended";
  if (error.code === "LICENSE_UNREACHABLE") return "unreachable";
  return "invalid";
}
export async function inspectLicenseStatus(): Promise<LicenseRuntimeStatus> {
  if (!licenseRequired()) return { productId: TUOHANG_PRODUCT_ID, required: false, state: "development", canRead: true, canExport: true,
    canWrite: true, canOutbound: true, message: "拓航 CRM 自用开发版" };
  try {
    const path = resolveLicenseConfigPath();
    if (!path || !existsSync(path)) throw new LicenseError("LICENSE_NOT_ACTIVATED", "拓航 CRM 尚未激活");
    const config = readClientConfig(path);
    const permit = await requestLicensePermit(config, "status");
    const ledger = readProductLineLedger(path, config);
    return { productId: TUOHANG_PRODUCT_ID, required: true, state: "active", canRead: true, canExport: true,
      canWrite: true, canOutbound: true, message: "拓航 CRM 授权有效", expiresAt: permit.expiresAt,
      productLineLimit: permit.productLineLimit, productLineUsed: ledger.claims.length, salesSeatLimit: permit.salesSeatLimit };
  } catch (error) {
    const licenseError = error instanceof LicenseError ? error : new LicenseError("LICENSE_STATUS_FAILED", "拓航授权状态核验失败");
    return { productId: TUOHANG_PRODUCT_ID, required: true, state: statusForError(licenseError), canRead: true, canExport: true,
      canWrite: false, canOutbound: false, message: licenseError.message };
  }
}

export async function activateInstalledLicense(activationCode: string) {
  if (!licenseRequired()) throw new LicenseError("LICENSE_NOT_REQUIRED", "当前拓航 CRM 自用开发版不需要激活");
  const configPath = resolveLicenseConfigPath();
  const serverUrl = LICENSED_DISTRIBUTION ? LICENSED_SERVER_URL : process.env.TUOHANG_LICENSE_SERVER_URL?.trim() || "";
  const authorityKey = LICENSED_DISTRIBUTION ? LICENSED_AUTHORITY_KEY : (() => {
    const keyPath = process.env.TUOHANG_LICENSE_AUTHORITY_KEY_FILE?.trim();
    if (!keyPath || !isAbsolute(keyPath)) throw new LicenseError("LICENSE_BUILD_INVALID", "拓航测试授权公钥文件未配置");
    try { return readFileSync(keyPath, "utf8"); } catch { throw new LicenseError("LICENSE_BUILD_INVALID", "无法读取拓航测试授权公钥"); }
  })();
  if (!serverUrl || !authorityKey) throw new LicenseError("LICENSE_BUILD_INVALID", "拓航授权安装包未配置签发服务");
  return activateLicense(configPath, serverUrl, authorityKey, activationCode);
}
