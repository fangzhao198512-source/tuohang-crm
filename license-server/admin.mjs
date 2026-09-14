import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

// A usable maintenance client while the graphical console is being reviewed.
const [origin, secretFile, action = 'list', ...args] = process.argv.slice(2);
if (!origin || !secretFile) throw new Error('用法：node admin.mjs <服务 origin> <管理员密码文件> list|create|notes|product-lines|sales-seats|extend|suspend|resume|rebind|audit ...');
const url = new URL(origin);
if (url.origin !== origin || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)))) throw new Error('需要 HTTPS；仅本机测试允许 HTTP');
let token = '';
async function request(path, body) {
  const response = await fetch(origin + path, { method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || '授权管理请求失败');
  return result;
}
try {
  ({ token } = await request('/api/login', { password: readFileSync(secretFile, 'utf8').trim() }));
  let result;
  if (action === 'list') result = await request('/api/licenses');
  else if (action === 'audit') result = await request('/api/audit');
  else if (action === 'create') {
    const [name, days, reason, requestId, notes, productLineLimit, salesSeatLimit] = args;
    if (!requestId) throw new Error('create <名称> <天数> <原因> <操作编号UUID> [授权备注] [产品线额度] [业务员席位]；同一次操作重试必须沿用相同编号');
    result = await request('/api/licenses', { name, days: Number(days), reason, requestId,
      ...(notes === undefined ? {} : { notes }),
      ...(productLineLimit === undefined ? {} : { productLineLimit: Number(productLineLimit) }),
      ...(salesSeatLimit === undefined ? {} : { salesSeatLimit: Number(salesSeatLimit) }) });
  } else if (action === 'notes') {
    const [id, revision, notes, requestId] = args;
    if (!requestId || notes === undefined) throw new Error('notes <授权ID> <revision> <授权备注> <操作编号UUID>');
    result = await request(`/api/licenses/${id}/notes`, { revision: Number(revision), notes, reason: '修改授权备注', requestId });
  } else if (action === 'product-lines') {
    const [id, revision, productLineLimit, reason, requestId] = args;
    if (!requestId) throw new Error('product-lines <授权ID> <revision> <业务产品线额度> <原因> <操作编号UUID>');
    result = await request(`/api/licenses/${id}/product-lines`, { revision: Number(revision), productLineLimit: Number(productLineLimit), reason, requestId });
  } else if (action === 'sales-seats') {
    const [id, revision, salesSeatLimit, reason, requestId] = args;
    if (!requestId) throw new Error('sales-seats <授权ID> <revision> <业务员席位额度> <原因> <操作编号UUID>');
    result = await request(`/api/licenses/${id}/sales-seats`, { revision: Number(revision), salesSeatLimit: Number(salesSeatLimit), reason, requestId });
  } else if (['extend', 'suspend', 'resume', 'rebind'].includes(action)) {
    const [id, revision, days, reason, requestId] = args;
    if (!requestId) throw new Error(`${action} <授权ID> <当前revision> <天数，非延期填0> <原因> <操作编号UUID>`);
    result = await request(`/api/licenses/${id}/${action}`, { revision: Number(revision), days: Number(days), reason, requestId });
  } else if (action === 'new-request-id') result = { requestId: randomUUID() };
  else throw new Error('未知管理操作');
  console.log(JSON.stringify(result, null, 2));
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { if (token) await request('/api/logout', {}).catch(() => undefined); }
