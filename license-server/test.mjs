import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Authority, PRODUCT_ID, generateKeys, openStore, digest, signedEnvelope, readEnvelope } from './core.mjs';
import { createAuthorityServer } from './server.mjs';
import { requestLicensePermit, verifiedEnvelope } from '../integration-sdk/dist/license-client.js';

const DAY = 86400000;
function fixture() {
  let now = Date.parse('2026-09-14T08:00:00Z');
  const store = { state: { schema: 1, licenses: [], audit: [], requests: {} }, commit(next) { this.state = next; } };
  const keys = generateKeys();
  const authority = new Authority(store, keys, () => now);
  const create = (days = 30) => authority.mutate('create', '', { name: '测试朋友', days, reason: '测试：已确认转账', requestId: randomUUID() });
  const mutate = (id, operation, fields = {}) => authority.mutate(operation, id, { revision: store.state.licenses.find(row => row.id === id).revision,
    reason: '测试操作', requestId: randomUUID(), ...fields });
  return { authority, store, keys, create, mutate, advance: ms => { now += ms; }, now: () => now };
}
function bind(f, created) {
  const device = generateKeys(); const deviceHash = digest('test-device');
  const proof = signedEnvelope({ productId: PRODUCT_ID, deviceHash, activationHash: digest(created.activationCode) }, device.privateKey);
  const receipt = f.authority.activate({ productId: PRODUCT_ID, activationCode: created.activationCode, deviceKey: device.publicKey, proof });
  const parsed = readEnvelope(receipt, f.keys.publicKey);
  return { ...device, productId: PRODUCT_ID, licenseId: parsed.licenseId, deviceHash,
    activatedProductLineLimit: parsed.productLineLimit, activatedSalesSeatLimit: parsed.salesSeatLimit,
    authorityKey: f.keys.publicKey };
}
function permit(f, device, nonce = 'a'.repeat(32)) {
  return f.authority.permit({ productId: PRODUCT_ID, licenseId: device.licenseId,
    proof: signedEnvelope({ productId: PRODUCT_ID, licenseId: device.licenseId, deviceHash: device.deviceHash, nonce, operation: 'runner' }, device.privateKey) });
}
test('手动开通、未到期顺延、到期重算；重复请求不重复加天数', () => {
  const f = fixture(), created = f.create(), id = created.license.id;
  assert.equal(Date.parse(created.license.expiresAt), f.now() + 30 * DAY);
  f.advance(10 * DAY);
  const body = { days: 30, revision: 1, requestId: randomUUID(), reason: '确认续费' };
  const renewed = f.authority.mutate('extend', id, body);
  assert.equal(Date.parse(renewed.license.expiresAt), f.now() + 50 * DAY);
  assert.equal(f.authority.mutate('extend', id, body).replayed, true);
  assert.equal(f.store.state.audit.length, 2);
  assert.throws(() => f.authority.mutate('extend', id, { ...body, days: 90 }), /操作编号/);
  assert.throws(() => f.authority.mutate('extend', id, { ...body, requestId: randomUUID() }), /刷新/);
  f.advance(51 * DAY);
  assert.equal(Date.parse(f.mutate(id, 'extend', { days: 7 }).license.expiresAt), f.now() + 7 * DAY);
});
test('天数、原因和操作编号严格校验', () => {
  const f = fixture();
  for (const days of [0, -1, 1.5, '30', 3651, null]) assert.throws(() => f.create(days), /整数/);
  assert.throws(() => f.authority.mutate('create', '', { days: 30, name: '测试', requestId: randomUUID() }), /原因/);
  assert.throws(() => f.authority.mutate('create', '', {}), /编号/);
});
test('业务产品线额度默认 1，可由管理员调整并进入审计和签名许可；旧记录兼容为 1', () => {
  const f = fixture();
  const created = f.create();
  assert.equal(created.license.productLineLimit, 1);
  const device = bind(f, created);
  assert.equal(device.activatedProductLineLimit, 1);
  assert.equal(readEnvelope(permit(f, device), f.keys.publicKey).productLineLimit, 1);

  const adjusted = f.mutate(device.licenseId, 'product-lines', { productLineLimit: 3 });
  assert.equal(adjusted.license.productLineLimit, 3);
  assert.equal(f.store.state.audit.at(-1).operation, 'product-lines');
  assert.equal(f.store.state.audit.at(-1).before.productLineLimit, 1);
  assert.equal(f.store.state.audit.at(-1).after.productLineLimit, 3);
  assert.equal(readEnvelope(permit(f, device), f.keys.publicKey).productLineLimit, 3);

  const snapshot = JSON.stringify(f.store.state);
  for (const productLineLimit of [0, -1, 1.5, '2', 101, null]) {
    assert.throws(() => f.mutate(device.licenseId, 'product-lines', { productLineLimit }), /1 至 100/);
    assert.equal(JSON.stringify(f.store.state), snapshot);
  }

  const custom = f.authority.mutate('create', '', { name: '多产品线客户', days: 30, productLineLimit: 5,
    reason: '确认企业版收款', requestId: randomUUID() });
  assert.equal(custom.license.productLineLimit, 5);
  assert.throws(() => f.authority.mutate('create', '', { name: '无效额度', days: 30, productLineLimit: 0,
    reason: '测试', requestId: randomUUID() }), /1 至 100/);

  delete f.store.state.licenses[0].productLineLimit;
  assert.equal(f.authority.list().licenses.find(item => item.id === device.licenseId).productLineLimit, 1);
  assert.equal(readEnvelope(permit(f, device), f.keys.publicKey).productLineLimit, 1);
});
test('默认包含 1 个免费老板账号和 1 个业务员席位；席位额度可审计调整且旧授权兼容为 1', () => {
  const f = fixture();
  const created = f.create();
  assert.equal(created.license.salesSeatLimit, 1);
  const device = bind(f, created);
  assert.equal(device.activatedSalesSeatLimit, 1);
  assert.equal(readEnvelope(permit(f, device), f.keys.publicKey).salesSeatLimit, 1);

  const adjusted = f.mutate(device.licenseId, 'sales-seats', { salesSeatLimit: 3 });
  assert.equal(adjusted.license.salesSeatLimit, 3);
  assert.equal(f.store.state.audit.at(-1).operation, 'sales-seats');
  assert.equal(f.store.state.audit.at(-1).before.salesSeatLimit, 1);
  assert.equal(f.store.state.audit.at(-1).after.salesSeatLimit, 3);
  assert.equal(readEnvelope(permit(f, device), f.keys.publicKey).salesSeatLimit, 3);

  const snapshot = JSON.stringify(f.store.state);
  for (const salesSeatLimit of [0, -1, 1.5, '2', 101, null]) {
    assert.throws(() => f.mutate(device.licenseId, 'sales-seats', { salesSeatLimit }), /1 至 100/);
    assert.equal(JSON.stringify(f.store.state), snapshot);
  }

  delete f.store.state.licenses[0].salesSeatLimit;
  assert.equal(f.authority.list().licenses.find(item => item.id === device.licenseId).salesSeatLimit, 1);
  assert.equal(readEnvelope(permit(f, device), f.keys.publicKey).salesSeatLimit, 1);
});
test('备注独立保存和修改；续期、暂停、换绑保留；不改变日期或设备', () => {
  const f = fixture();
  const created = f.authority.mutate('create', '', { name: '测试朋友', days: 30, notes: '  张先生，青岛机械公司\n办公室电脑  ', reason: '确认到账', requestId: randomUUID() });
  const device = bind(f, created), id = device.licenseId;
  const before = structuredClone(f.store.state.licenses[0]);
  const input = { notes: '张先生，已电话核实', reason: '补充辨认信息', revision: before.revision, requestId: randomUUID() };
  const updated = f.authority.mutate('notes', id, input);
  assert.equal(created.license.notes, '张先生，青岛机械公司\n办公室电脑');
  assert.equal(updated.license.notes, input.notes);
  const after = f.store.state.licenses[0];
  for (const key of ['name', 'expiresAt', 'createdAt', 'deviceHash', 'deviceKey', 'activationHash', 'suspended']) assert.equal(after[key], before[key]);
  assert.equal(f.authority.mutate('notes', id, input).replayed, true);
  assert.throws(() => f.authority.mutate('notes', id, { ...input, requestId: randomUUID() }), /刷新/);
  assert.equal(f.store.state.audit.at(-1).before.notes, created.license.notes);
  assert.equal(f.store.state.audit.at(-1).after.notes, input.notes);
  assert.equal(readEnvelope(permit(f, device), f.keys.publicKey).notes, undefined);
  f.mutate(id, 'extend', { days: 7 }); f.mutate(id, 'suspend'); f.mutate(id, 'resume');
  assert.equal(f.mutate(id, 'rebind').license.notes, input.notes);
  assert.equal(f.authority.list().licenses[0].notes, input.notes);
  assert.equal(f.mutate(id, 'notes', { notes: '' }).license.notes, '');
});
test('备注兼容旧数据，拒绝超长/非法值且不丢失旧备注', () => {
  const f = fixture(), created = f.create(), id = created.license.id;
  delete f.store.state.licenses[0].notes;
  assert.equal(f.authority.list().licenses[0].notes, '');
  f.mutate(id, 'notes', { notes: '原备注' });
  const snapshot = JSON.stringify(f.store.state);
  for (const notes of [null, {}, 123, undefined, '字'.repeat(1001)]) {
    assert.throws(() => f.mutate(id, 'notes', { notes }), /1000 字/);
    assert.equal(JSON.stringify(f.store.state), snapshot);
  }
  assert.equal(f.mutate(id, 'notes', { notes: '字'.repeat(1000) }).license.notes.length, 1000);
  assert.throws(() => f.authority.mutate('create', '', { name: '测试', days: 1, notes: null, reason: '测试', requestId: randomUUID() }), /1000 字/);
});
test('首次绑定、签名、到期边界、暂停、续期不自动恢复暂停、换绑立即撤销旧设备', () => {
  const f = fixture(), created = f.create(1), device = bind(f, created), id = device.licenseId;
  assert.equal(readEnvelope(permit(f, device), f.keys.publicKey).operation, 'runner');
  assert.throws(() => bind(f, created), /激活码/);
  assert.throws(() => readEnvelope(permit(f, device), generateKeys().publicKey), /签名/);
  f.mutate(id, 'suspend'); assert.throws(() => permit(f, device), /暂停/);
  f.mutate(id, 'extend', { days: 1 }); assert.throws(() => permit(f, device), /暂停/);
  f.mutate(id, 'resume'); permit(f, device);
  f.advance(2 * DAY); assert.throws(() => permit(f, device), /到期/);
  f.mutate(id, 'resume'); assert.throws(() => permit(f, device), /到期/);
  f.mutate(id, 'extend', { days: 1 });
  const rebound = f.mutate(id, 'rebind'); assert.throws(() => permit(f, device), /解除/);
  const newDevice = bind(f, rebound); permit(f, newDevice);
  assert.throws(() => permit(f, device), /签名/);
  assert.equal(JSON.stringify(f.store.state).includes(created.activationCode), false);
  assert.equal(JSON.stringify(f.store.state).includes(newDevice.privateKey), false);
});
test('授权库原子持久化、审计、拒绝第二个写入进程', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tuohang-license-test-'));
  let store;
  try {
    store = openStore(dir);
    assert.throws(() => openStore(dir), /EEXIST/);
    const authority = new Authority(store, generateKeys());
    const created = authority.mutate('create', '', { days: 30, name: '测试', notes: '重启后仍能识别这位朋友', reason: '测试', requestId: randomUUID() });
    store.close(); store = openStore(dir);
    assert.equal(store.state.licenses[0].id, created.license.id);
    assert.equal(store.state.licenses[0].notes, created.license.notes);
    assert.equal(JSON.parse(readFileSync(join(dir, 'licenses.json'), 'utf8')).audit.length, 1);
  } finally { store?.close(); rmSync(dir, { recursive: true }); }
});
test('HTTP 鉴权、跨站限制、激活码不泄露、客户端联网签名及设备核验', async () => {
  const f = fixture();
  const server = createAuthorityServer({ authority: f.authority, adminSecret: 'test-only-secret-32-characters-long',
    origin: 'http://127.0.0.1', adminOrigins: ['https://admin.example'] });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, token = '', origin = '') => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(origin ? { origin } : {}) }, body: JSON.stringify(body) });
  try {
    assert.equal((await fetch(base + '/api/licenses')).status, 401);
    assert.equal((await post('/api/login', { password: 'wrong' })).status, 401);
    assert.equal((await post('/api/login', {}, '', 'https://hostile.example')).status, 403);
    const preflight = await fetch(base + '/api/login', { method: 'OPTIONS', headers: { origin: 'https://admin.example', 'access-control-request-method': 'POST' } });
    assert.equal(preflight.status, 200);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://admin.example');
    const login = await post('/api/login', { password: 'test-only-secret-32-characters-long' }, '', 'https://admin.example');
    assert.equal(login.headers.get('access-control-allow-origin'), 'https://admin.example');
    const { token } = await login.json();
    const body = { days: 30, name: '测试公司', notes: '朋友甲的办公室电脑', reason: '测试收款', requestId: randomUUID() };
    const created = await (await post('/api/licenses', body, token)).json();
    assert.ok(created.activationCode);
    assert.equal(created.license.notes, body.notes);
    const notesBody = { notes: '朋友甲，已确认身份', revision: created.license.revision, reason: '修改备注', requestId: randomUUID() };
    assert.equal((await post(`/api/licenses/${created.license.id}/notes`, notesBody)).status, 401);
    const updated = await (await post(`/api/licenses/${created.license.id}/notes`, notesBody, token)).json();
    assert.equal(updated.license.notes, notesBody.notes);
    assert.equal(updated.license.expiresAt, created.license.expiresAt);
    const limitBody = { productLineLimit: 2, revision: updated.license.revision, reason: '客户增加第二条业务产品线', requestId: randomUUID() };
    assert.equal((await post(`/api/licenses/${created.license.id}/product-lines`, limitBody)).status, 401);
    const limited = await (await post(`/api/licenses/${created.license.id}/product-lines`, limitBody, token)).json();
    assert.equal(limited.license.productLineLimit, 2);
    const seatsBody = { salesSeatLimit: 2, revision: limited.license.revision, reason: '客户增加第二个业务员席位', requestId: randomUUID() };
    assert.equal((await post(`/api/licenses/${created.license.id}/sales-seats`, seatsBody)).status, 401);
    const seated = await (await post(`/api/licenses/${created.license.id}/sales-seats`, seatsBody, token)).json();
    assert.equal(seated.license.salesSeatLimit, 2);
    const listed = await (await fetch(base + '/api/licenses', { headers: { authorization: `Bearer ${token}` } })).json();
    assert.equal(listed.licenses[0].notes, notesBody.notes);
    assert.equal(listed.licenses[0].productLineLimit, 2);
    assert.equal(listed.licenses[0].salesSeatLimit, 2);
    const duplicate = await (await post('/api/licenses', body, token)).json();
    assert.equal(duplicate.activationCode, undefined);
    const device = bind(f, created), config = { ...device, serverUrl: base };
    const valid = await requestLicensePermit(config, 'outreach', { deviceHash: device.deviceHash });
    assert.equal(valid.expiresAt, created.license.expiresAt);
    assert.equal(valid.salesSeatLimit, 2);
    await assert.rejects(requestLicensePermit(config, 'outreach', { deviceHash: digest('other') }), /不属于/);
    await assert.rejects(requestLicensePermit(config, 'outreach', { deviceHash: device.deviceHash, fetcher: async () => { throw new Error('offline'); } }), /无法核验/);
    // An old signed result cannot be replayed for a new nonce/action.
    const old = permit(f, device);
    await assert.rejects(requestLicensePermit(config, 'outreach', { deviceHash: device.deviceHash, fetcher: async () => new Response(JSON.stringify(old)) }), /凭证无效/);
    assert.throws(() => verifiedEnvelope(old, generateKeys().publicKey), /签名/);
    // Local wall clock is not used to extend validity; authority clock is decisive.
    f.advance(30 * DAY);
    await assert.rejects(requestLicensePermit(config, 'outreach', { deviceHash: device.deviceHash }), /到期/);
    const list = await (await fetch(base + '/api/licenses', { headers: { authorization: `Bearer ${token}` } })).text();
    assert.equal(list.includes('activationHash'), false); assert.equal(list.includes('deviceKey'), false);
    await post('/api/logout', {}, token);
    assert.equal((await fetch(base + '/api/licenses', { headers: { authorization: `Bearer ${token}` } })).status, 401);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
