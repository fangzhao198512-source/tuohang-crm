import { createServer } from 'node:http';
import { createHash, createPublicKey, timingSafeEqual, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Authority, openStore } from './core.mjs';

const hash = value => createHash('sha256').update(value).digest();
export function createAuthorityServer({ authority, adminSecret, origin, adminOrigins = [] }) {
  if (typeof adminSecret !== 'string' || adminSecret.length < 24) throw new Error('管理员密码至少 24 位；仅保存在授权服务器');
  const allowedOrigins = new Set([origin]);
  for (const candidate of adminOrigins) {
    const parsed = new URL(candidate);
    if (parsed.origin !== candidate || parsed.protocol !== 'https:') throw new Error('授权管理站来源必须是 HTTPS 标准 origin');
    allowedOrigins.add(candidate);
  }
  const expected = hash(adminSecret);
  const sessions = new Map();
  const rates = new Map();
  function send(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" });
    res.end(JSON.stringify(body));
  }
  return createServer(async (req, res) => {
    try {
      const path = new URL(req.url, origin).pathname;
      const now = Date.now();
      const requestOrigin = String(req.headers.origin || '');
      if (requestOrigin && !allowedOrigins.has(requestOrigin)) return send(res, 403, { message: '不允许跨站请求' });
      if (requestOrigin) {
        res.setHeader('Access-Control-Allow-Origin', requestOrigin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      }
      if (req.method === 'OPTIONS') return send(res, 200, { ok: true });
      if (rates.size > 10000) for (const [key, item] of rates) if (item.until < now) rates.delete(key);
      const rateKey = `${req.socket.remoteAddress}:${path === '/api/login' ? 'login' : 'api'}`;
      let rate = rates.get(rateKey);
      if (!rate || rate.until < now) { rate = { count: 0, until: now + 60000 }; rates.set(rateKey, rate); }
      if (++rate.count > (path === '/api/login' ? 5 : 600)) return send(res, 429, { message: '操作过于频繁，请稍后重试' });
      if (req.method === 'GET' && path === '/health') return send(res, 200, { ok: true });
      if (req.method === 'GET' && path === '/') return send(res, 200, { service: '拓航天数授权服务',
        message: '图形管理页尚未上线；管理员请使用授权管理维护工具。' });
      let body = {};
      if (req.method === 'POST') {
        if (!String(req.headers['content-type']).startsWith('application/json')) return send(res, 415, { message: '需要 JSON 请求' });
        let raw = ''; let size = 0;
        for await (const chunk of req) { size += chunk.length; if (size > 24000) return send(res, 413, { message: '请求过大' }); raw += chunk; }
        try { body = JSON.parse(raw); } catch { return send(res, 400, { message: 'JSON 格式错误' }); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { message: '请求格式错误' });
      }
      if (req.method === 'POST' && path === '/api/login') {
        if (typeof body.password !== 'string' || !timingSafeEqual(hash(body.password), expected)) return send(res, 401, { message: '管理员密码错误' });
        for (const [token, until] of sessions) if (until <= now) sessions.delete(token);
        const token = randomBytes(32).toString('base64url'); sessions.set(token, now + 30 * 60000);
        return send(res, 200, { token });
      }
      if (req.method === 'POST' && path === '/api/activate') return send(res, 200, authority.activate(body));
      if (req.method === 'POST' && path === '/api/permit') return send(res, 200, authority.permit(body));
      const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
      if ((sessions.get(token) || 0) <= now) return send(res, 401, { message: '请重新登录授权管理后台' });
      if (req.method === 'POST' && path === '/api/logout') { sessions.delete(token); return send(res, 200, { ok: true }); }
      if (req.method === 'GET' && path === '/api/licenses') return send(res, 200, authority.list());
      if (req.method === 'GET' && path === '/api/audit') return send(res, 200, { events: authority.store.state.audit.slice(-300).reverse() });
      if (req.method === 'POST' && path === '/api/licenses') return send(res, 200, authority.mutate('create', '', body));
      const match = path.match(/^\/api\/licenses\/([a-zA-Z0-9-]+)\/(extend|suspend|resume|rebind|notes|product-lines|sales-seats)$/);
      if (req.method === 'POST' && match) return send(res, 200, authority.mutate(match[2], match[1], body));
      send(res, 404, { message: '接口不存在' });
    } catch (error) { send(res, error.status || 500, { code: error.code || 'AUTHORITY_ERROR', message: error.status ? error.message : '授权服务异常，请管理员检查服务日志与备份' }); }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const directory = process.env.TUOHANG_AUTHORITY_DATA;
  const origin = process.env.TUOHANG_AUTHORITY_ORIGIN;
  if (!directory || !origin) throw new Error('请配置 TUOHANG_AUTHORITY_DATA 和 TUOHANG_AUTHORITY_ORIGIN');
  const url = new URL(origin);
  if (url.origin !== origin || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)))) throw new Error('公网授权服务必须使用 HTTPS 标准 origin');
  const privateKey = readFileSync(resolve(directory, 'authority-private.pem'), 'utf8');
  const publicKey = readFileSync(resolve(directory, 'authority-public.pem'), 'utf8');
  if (createPublicKey(privateKey).export({ format: 'pem', type: 'spki' }) !== publicKey) throw new Error('签发公私钥不匹配，拒绝启动');
  const adminSecret = process.env.TUOHANG_AUTHORITY_ADMIN_SECRET || readFileSync(resolve(directory, 'admin-secret.txt'), 'utf8').trim();
  if (adminSecret.length < 24) throw new Error('管理员密码至少 24 位');
  const store = openStore(directory);
  const adminOrigins = String(process.env.TUOHANG_ADMIN_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
  const server = createAuthorityServer({ authority: new Authority(store, { privateKey, publicKey }), adminSecret, origin, adminOrigins });
  server.once('error', () => { store.close(); process.exitCode = 1; });
  server.requestTimeout = 10000;
  server.listen(Number(process.env.PORT || 4196), '127.0.0.1', () => console.log('拓航授权后台已启动，仅监听本机；公网请使用 HTTPS 反向代理。'));
  let stopping = false;
  const stop = () => { if (stopping) return; stopping = true; server.close(() => { store.close(); process.exit(0); }); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
