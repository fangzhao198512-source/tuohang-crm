import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign, verify } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync, openSync, closeSync, fsyncSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const DAY = 86_400_000;
export const PRODUCT_ID = 'tuohang';
export const digest = value => createHash('sha256').update(value).digest('hex');
const fail = (code, message, status = 400) => { throw Object.assign(new Error(message), { code, status }); };
const text = (value, max = 200) => typeof value === 'string' ? value.trim().slice(0, max) : '';
function licenseNotes(value) {
  if (typeof value !== 'string' || value.length > 1000) fail('NOTES_INVALID', '授权备注必须是 1000 字以内的文字');
  return value.trim();
}
function entitlementProductLineLimit(value, fallback = 1) {
  const limit = value === undefined ? fallback : value;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    fail('PRODUCT_LINE_LIMIT_INVALID', '业务产品线额度必须是 1 至 100 的整数');
  }
  return limit;
}
function entitlementSalesSeatLimit(value, fallback = 1) {
  const limit = value === undefined ? fallback : value;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    fail('SALES_SEAT_LIMIT_INVALID', '业务员席位额度必须是 1 至 100 的整数');
  }
  return limit;
}
export const generateKeys = () => generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});
export function signedEnvelope(value, privateKey) {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  return { payload, signature: sign(null, Buffer.from(payload), privateKey).toString('base64url') };
}
export function readEnvelope(envelope, publicKey) {
  try {
    if (typeof envelope?.payload !== 'string' || envelope.payload.length > 16000
      || !verify(null, Buffer.from(envelope.payload), publicKey, Buffer.from(envelope.signature, 'base64url'))) throw new Error();
    return JSON.parse(Buffer.from(envelope.payload, 'base64url').toString());
  } catch { fail('SIGNATURE_INVALID', '签名无效', 403); }
}

// One authority process, atomic replace; refuse concurrent writers instead of losing renewals.
export function openStore(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const lock = join(directory, 'authority.lock');
  const lockFd = openSync(lock, 'wx', 0o600);
  const path = join(directory, 'licenses.json');
  let state;
  try { state = JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') { closeSync(lockFd); unlinkSync(lock); throw error; }
    state = { schema: 1, licenses: [], audit: [], requests: {} };
  }
  if (state.schema !== 1 || !Array.isArray(state.licenses) || !Array.isArray(state.audit) || !state.requests) {
    closeSync(lockFd); unlinkSync(lock); throw new Error('授权库结构无效，拒绝覆盖');
  }
  return {
    get state() { return state; },
    commit(next) {
      const temp = join(directory, `licenses.${randomUUID()}.tmp`);
      const fd = openSync(temp, 'wx', 0o600);
      try { writeFileSync(fd, JSON.stringify(next)); fsyncSync(fd); } finally { closeSync(fd); }
      renameSync(temp, path);
      state = next;
    },
    close() { closeSync(lockFd); unlinkSync(lock); }
  };
}

export class Authority {
  constructor(store, keys, now = Date.now) { this.store = store; this.keys = keys; this.now = now; }
  publicLicense(item) {
    const { activationHash, consumedActivationHash, deviceKey, ...safe } = item;
    const now = this.now();
    return { ...safe, notes: item.notes ?? '', productLineLimit: entitlementProductLineLimit(item.productLineLimit),
      salesSeatLimit: entitlementSalesSeatLimit(item.salesSeatLimit),
      status: item.suspended ? 'suspended' : Date.parse(item.expiresAt) <= now ? 'expired' : item.deviceHash ? 'active' : 'unbound',
      remainingDays: Math.max(0, Math.ceil((Date.parse(item.expiresAt) - now) / DAY)) };
  }
  list() { return { serverTime: new Date(this.now()).toISOString(), licenses: this.store.state.licenses.map(item => this.publicLicense(item)) }; }
  mutate(operation, id, input) {
    const requestId = text(input.requestId, 100);
    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(requestId)) fail('REQUEST_ID_REQUIRED', '缺少有效操作编号');
    const fingerprint = digest(JSON.stringify({ operation, id, input }));
    const previous = this.store.state.requests[requestId];
    if (previous) {
      if (previous.fingerprint !== fingerprint) fail('REQUEST_REUSED', '操作编号已用于其他内容', 409);
      return { ...previous.response, replayed: true };
    }
    const state = structuredClone(this.store.state);
    const now = this.now();
    const at = new Date(now).toISOString();
    const reason = text(input.reason, 500);
    if (!reason) fail('REASON_REQUIRED', '请填写开通或变更原因');
    const days = input.days;
    if (['create', 'extend'].includes(operation) && (!Number.isInteger(days) || days < 1 || days > 3650)) {
      fail('DAYS_INVALID', '授权天数必须是 1 至 3650 的整数');
    }
    let item = state.licenses.find(row => row.id === id);
    let activationCode;
    const before = item ? this.publicLicense(item) : null;
    if (operation === 'create') {
      const name = text(input.name, 120);
      if (!name) fail('NAME_REQUIRED', '请填写朋友或公司名称');
      const notes = input.notes === undefined ? '' : licenseNotes(input.notes);
      const productLineLimit = entitlementProductLineLimit(input.productLineLimit);
      const salesSeatLimit = entitlementSalesSeatLimit(input.salesSeatLimit);
      item = { id: randomUUID(), productId: PRODUCT_ID, name, notes, productLineLimit, salesSeatLimit,
        expiresAt: new Date(now + days * DAY).toISOString(), suspended: false,
        deviceHash: '', deviceKey: '', activationHash: '', consumedActivationHash: '', revision: 1, createdAt: at, updatedAt: at };
      state.licenses.push(item);
    } else {
      if (!item) fail('NOT_FOUND', '授权不存在', 404);
      if (input.revision !== item.revision) fail('REVISION_CONFLICT', '授权已经变化，请刷新后重试', 409);
      if (operation === 'extend') item.expiresAt = new Date(Math.max(now, Date.parse(item.expiresAt)) + days * DAY).toISOString();
      else if (operation === 'suspend') item.suspended = true;
      else if (operation === 'resume') item.suspended = false; // Never grants more days.
      else if (operation === 'notes') item.notes = licenseNotes(input.notes);
      else if (operation === 'product-lines') item.productLineLimit = entitlementProductLineLimit(input.productLineLimit);
      else if (operation === 'sales-seats') item.salesSeatLimit = entitlementSalesSeatLimit(input.salesSeatLimit);
      else if (operation !== 'rebind') fail('ACTION_INVALID', '不支持此操作');
      item.revision += 1;
      item.updatedAt = at;
    }
    if (operation === 'create' || operation === 'rebind') {
      activationCode = `TH-${randomBytes(24).toString('base64url')}`;
      item.activationHash = digest(activationCode);
      item.consumedActivationHash = '';
      item.deviceHash = ''; item.deviceKey = '';
    }
    const response = { license: this.publicLicense(item) };
    state.audit.push({ id: randomUUID(), requestId, operation, licenseId: item.id, reason, at, before, after: response.license });
    // Activation secrets are shown once, never saved as plaintext in audit/idempotency records.
    state.requests[requestId] = { fingerprint, response };
    this.store.commit(state);
    return { ...response, ...(activationCode ? { activationCode } : {}) };
  }
  activate(input) {
    const state = structuredClone(this.store.state);
    if (input.productId !== PRODUCT_ID) fail('PRODUCT_MISMATCH', '激活码不属于拓航 CRM', 403);
    const activationHash = digest(text(input.activationCode, 160));
    const item = state.licenses.find(row => row.productId === PRODUCT_ID
      && (row.activationHash === activationHash || row.consumedActivationHash === activationHash));
    if (!item) fail('ACTIVATION_INVALID', '激活码无效或已使用，请联系授权管理员', 403);
    this.requireActive(item);
    const publicKey = text(input.deviceKey, 1000);
    const proof = readEnvelope(input.proof, publicKey);
    if (proof.productId !== PRODUCT_ID || !/^[a-f0-9]{64}$/.test(proof.deviceHash) || proof.activationHash !== activationHash) {
      fail('DEVICE_INVALID', '电脑激活验证失败', 403);
    }
    if (item.consumedActivationHash === activationHash) {
      if (item.deviceHash !== proof.deviceHash || item.deviceKey !== publicKey) fail('ACTIVATION_INVALID', '激活码无效或已使用，请联系授权管理员', 403);
      return signedEnvelope({ productId: PRODUCT_ID, licenseId: item.id, deviceHash: item.deviceHash, deviceKey: publicKey,
        expiresAt: item.expiresAt, productLineLimit: entitlementProductLineLimit(item.productLineLimit),
        salesSeatLimit: entitlementSalesSeatLimit(item.salesSeatLimit) }, this.keys.privateKey);
    }
    item.deviceHash = proof.deviceHash; item.deviceKey = publicKey;
    item.consumedActivationHash = item.activationHash; item.activationHash = '';
    item.revision += 1; item.updatedAt = new Date(this.now()).toISOString();
    state.audit.push({ id: randomUUID(), operation: 'activate', licenseId: item.id, at: item.updatedAt, deviceHash: item.deviceHash });
    this.store.commit(state);
    return signedEnvelope({ productId: PRODUCT_ID, licenseId: item.id, deviceHash: item.deviceHash, deviceKey: publicKey,
      expiresAt: item.expiresAt, productLineLimit: entitlementProductLineLimit(item.productLineLimit),
      salesSeatLimit: entitlementSalesSeatLimit(item.salesSeatLimit) }, this.keys.privateKey);
  }
  requireActive(item) {
    if (item.suspended) fail('LICENSE_SUSPENDED', '拓航授权已暂停，请联系授权管理员', 403);
    if (Date.parse(item.expiresAt) <= this.now()) fail('LICENSE_EXPIRED', '拓航授权已到期，请联系授权管理员续期', 403);
  }
  permit(input) {
    if (input.productId !== PRODUCT_ID) fail('PRODUCT_MISMATCH', '授权不属于拓航 CRM', 403);
    const item = this.store.state.licenses.find(row => row.productId === PRODUCT_ID && row.id === input.licenseId);
    if (!item?.deviceKey) fail('LICENSE_UNBOUND', '拓航尚未激活或已解除电脑绑定', 403);
    this.requireActive(item);
    const proof = readEnvelope(input.proof, item.deviceKey);
    if (proof.productId !== PRODUCT_ID || proof.licenseId !== item.id || proof.deviceHash !== item.deviceHash || !/^[a-zA-Z0-9_-]{24,100}$/.test(proof.nonce)
      || !['crm.write', 'prospect', 'ai', 'runner', 'outreach', 'integration', 'status'].includes(proof.operation)) fail('PERMIT_INVALID', '授权请求无效', 403);
    const now = this.now();
    return signedEnvelope({ ...proof, productId: PRODUCT_ID, productLineLimit: entitlementProductLineLimit(item.productLineLimit),
      salesSeatLimit: entitlementSalesSeatLimit(item.salesSeatLimit),
      revision: item.revision, serverTime: new Date(now).toISOString(),
      expiresAt: item.expiresAt, validUntil: new Date(Math.min(now + 15000, Date.parse(item.expiresAt))).toISOString() }, this.keys.privateKey);
  }
}
