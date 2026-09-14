import { mkdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { generateKeys } from './core.mjs';

const directory = process.argv[2];
if (!directory || !isAbsolute(directory)) throw new Error('请指定授权服务器专用的绝对数据目录，不要放进朋友安装包');
// Refuse reuse: never silently rotate signing keys or replace a license database.
mkdirSync(directory, { mode: 0o700 });
const keys = generateKeys();
writeFileSync(join(directory, 'authority-private.pem'), keys.privateKey, { flag: 'wx', mode: 0o600 });
writeFileSync(join(directory, 'authority-public.pem'), keys.publicKey, { flag: 'wx', mode: 0o600 });
writeFileSync(join(directory, 'admin-secret.txt'), randomBytes(32).toString('base64url'), { flag: 'wx', mode: 0o600 });
console.log('授权服务密钥已写入指定目录，未输出密码。仅 authority-public.pem 可以交付给客户端。Windows 部署前请限制该目录 ACL，仅允许服务账号和管理员访问。');
