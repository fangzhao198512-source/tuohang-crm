import { createHash, createPublicKey } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Run ONLY on a freshly built, clean staging folder, never on the owner's installed app.
const [input, origin, publicKeyFile] = process.argv.slice(2);
if (!input || !origin || !publicKeyFile) throw new Error('用法：node scripts/seal-licensed-package.mjs <dist-packages下的干净包目录> <HTTPS授权origin> <签发公钥文件>');
const allowed = realpathSync(path.resolve('dist-packages'));
const target = realpathSync(path.resolve(input));
const relative = path.relative(allowed, target);
if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('只能封装 dist-packages 内的独立 staging 子目录，不能修改当前运行环境');
const url = new URL(origin);
const segments = url.pathname.split('/').filter(Boolean);
if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
  || segments.some(segment => !/^[A-Za-z0-9._~-]+$/u.test(segment) || segment === '.' || segment === '..')
  || /%2f|%5c|\\/iu.test(origin) || origin.endsWith('/')) {
  throw new Error('朋友安装包必须固定到一个不含查询参数和尾斜杠的 HTTPS 授权地址');
}
const publicKey = readFileSync(publicKeyFile, 'utf8');
const authorityKey = createPublicKey(publicKey);
if (publicKey.includes('PRIVATE KEY') || authorityKey.asymmetricKeyType !== 'ed25519') throw new Error('只允许 Ed25519 公钥');
const authorityKeyFingerprint = createHash('sha256').update(authorityKey.export({ format: 'der', type: 'spki' })).digest('hex');
const files = [];
function scan(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = lstatSync(full);
    if (stat.isSymbolicLink()) throw new Error('staging 不允许符号链接，避免修改工作区或遗漏依赖');
    const rel = path.relative(target, full).split(path.sep).join('/');
    if (/(^|\/)(?:\.codex|\.wwebjs_auth|\.git|license-server|authority-private\.pem|admin-secret\.txt|licenses\.json|tuohang-license\.json|leadgen_state\.json|leadgen_product_catalog\.yaml|secrets\.env|runtime\.env)(\/|$)/i.test(rel)
      || /^(?:data|backups|uploads|output)(\/|$)/i.test(rel)
      || /^app\/(?:data|uploads|output|\.data|backend\/\.data)(\/|$)/i.test(rel)) throw new Error(`staging 包含私有或运行数据，拒绝打包：${rel}`);
    if (stat.isDirectory()) scan(full); else files.push(full);
  }
}
scan(target);
const clients = files.filter(file => file.endsWith(`${path.sep}license-client.js`));
if (!clients.length) throw new Error('安装包缺少已编译的授权客户端');
const guards = [
  ['app/backend/dist/license-gate.js', 'requiresPaidRequest'],
  ['app/backend/dist/server.js', 'licenseGate'],
  ['app/backend/dist/integrations/local-runner-service.js', 'requireLicense'],
  ['app/backend/dist/prospect-worker.js', 'requireLicense'],
  ['app/communication/dist-server/server/providers/provider-manager.js', 'requireLicense'],
  ['app/runner/dist/runner.js', 'requireLicense']
];
for (const [name, marker] of guards) {
  if (!readFileSync(path.join(target, name), 'utf8').includes(marker)) throw new Error(`缺少执行授权闸门：${name}`);
}
if (existsSync(path.join(target, 'LICENSED-EDITION.json'))) throw new Error('该 staging 已封装；请重新构建干净包，不要叠加更新');
const replacements = clients.map(file => {
  const old = readFileSync(file, 'utf8');
  const before = ['export const LICENSED_DISTRIBUTION = false;', 'export const LICENSED_AUTHORITY_KEY = "";', 'export const LICENSED_SERVER_URL = "";'];
  if (before.some(value => old.split(value).length !== 2)) throw new Error('授权 SDK 版本不匹配，不能封装');
  return [file, old.replace(before[0], 'export const LICENSED_DISTRIBUTION = true;')
    .replace(before[1], `export const LICENSED_AUTHORITY_KEY = ${JSON.stringify(publicKey)};`)
    .replace(before[2], `export const LICENSED_SERVER_URL = ${JSON.stringify(origin)};`)];
});
for (const [file, content] of replacements) writeFileSync(file, content);
const edition = {
  productId: 'tuohang',
  productName: '拓航 CRM',
  edition: 'licensed',
  requiresLicense: true,
  authorityOrigin: origin,
  authorityKeyFingerprint,
  ownerAccountLimit: 1,
  defaultSalesSeatLimit: 1,
  defaultProductLineLimit: 1,
  defaultChannelBundleLimit: 1,
  sealedAt: new Date().toISOString()
};
mkdirSync(path.join(target, 'runtime'), { recursive: true });
writeFileSync(path.join(target, 'LICENSED-EDITION.json'), JSON.stringify(edition, null, 2), { flag: 'wx' });
writeFileSync(path.join(target, 'app', 'EDITION.json'), JSON.stringify(edition, null, 2), { flag: 'wx' });
writeFileSync(path.join(target, 'runtime', 'customer-distribution.json'), JSON.stringify(edition, null, 2), { flag: 'wx' });
writeFileSync(path.join(target, 'runtime', 'license-authority-public-key.pem'), publicKey, { flag: 'wx' });
const app = path.join(target, 'app');
const manifest = path.join(app, 'PACKAGE-MANIFEST.sha256');
files.length = 0;
scan(target);
const rows = files.filter(file => file.startsWith(app + path.sep) && file !== manifest).sort().map(file =>
  `${createHash('sha256').update(readFileSync(file)).digest('hex')}  ${path.relative(app, file).split(path.sep).join('/')}`);
writeFileSync(manifest, rows.join('\n') + '\n');
console.log(JSON.stringify({ ok: true, target, productId: edition.productId, ownerAccountLimit: 1, defaultSalesSeatLimit: 1,
  defaultProductLineLimit: 1, defaultChannelBundleLimit: 1, authorityKeyFingerprint, sealedClients: clients.length, manifestFiles: rows.length,
  warning: '这是在线授权版本封装，不是防破解保证；必须继续完成 Windows 干净机安装、激活、到期、续期和更新降级测试，才可交付。' }));
