import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateKeyPairSync } from 'node:crypto';

const temp = mkdtempSync(path.join(tmpdir(), 'tuohang-seal-test-'));
const script = path.resolve('scripts/seal-licensed-package.mjs');
const sdk = path.resolve('integration-sdk/dist/license-client.js');
const stage = path.join(temp, 'dist-packages', 'friend-test');
const keyPath = path.join(temp, 'public.pem');
const key = generateKeyPairSync('ed25519').publicKey.export({ format: 'pem', type: 'spki' });
const fixtures = [
  ['app/backend/dist/license-gate.js', 'requiresPaidRequest'], ['app/backend/dist/server.js', 'licenseGate'],
  ['app/backend/dist/integrations/local-runner-service.js', 'requireLicense'], ['app/backend/dist/prospect-worker.js', 'requireLicense'],
  ['app/communication/dist-server/server/providers/provider-manager.js', 'requireLicense'], ['app/runner/dist/runner.js', 'requireLicense']
];
function put(relative, content) { const file = path.join(stage, relative); mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, content); }
function seal(origin = 'https://license.example.com') {
  return execFileSync(process.execPath, [script, stage, origin, keyPath], { cwd: temp, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}
try {
  mkdirSync(stage, { recursive: true }); writeFileSync(keyPath, key);
  for (const [name, marker] of fixtures) put(name, `// fixture ${marker}`);
  const client = 'app/node_modules/@goodjob/integration-connector-sdk/dist/license-client.js';
  put(client, readFileSync(sdk));
  put('app/node_modules/@goodjob/integration-connector-sdk/package.json', '{"type":"module"}');
  assert.throws(() => seal('http://example.com'));
  assert.throws(() => seal('https://license.example.com/tuohang-license?next=evil'));
  put('leadgen_state.json', '{}'); assert.throws(() => seal());
  rmSync(path.join(stage, 'leadgen_state.json'));
  const sealedResult = JSON.parse(seal('https://license.example.com/tuohang-license'));
  assert.equal(sealedResult.sealedClients, 1);
  assert.equal(sealedResult.defaultProductLineLimit, 1);
  assert.equal(sealedResult.ownerAccountLimit, 1);
  assert.equal(sealedResult.defaultSalesSeatLimit, 1);
  assert.equal(sealedResult.defaultChannelBundleLimit, 1);
  const sealed = readFileSync(path.join(stage, client), 'utf8');
  assert.ok(sealed.includes('export const LICENSED_DISTRIBUTION = true;'));
  assert.ok(sealed.includes(JSON.stringify(key)));
  const isolatedLicensePath = path.join(temp, 'isolated-license', 'missing.json');
  const result = execFileSync(process.execPath, ['--input-type=module', '-e',
    'const x=await import(process.argv[1]); delete process.env.TUOHANG_EDITION; const r=await x.requireLicense("runner").then(()=>({allowed:true}),e=>({code:e.code})); if(!["LICENSE_NOT_ACTIVATED","LICENSE_CONFIG_INVALID"].includes(r.code)) throw new Error(`sealed build was not blocked: ${JSON.stringify(r)}`); console.log("blocked-without-env");',
    new URL('file:///' + path.join(stage, client).replaceAll('\\', '/')).href], {
      encoding: 'utf8',
      env: { ...process.env, TUOHANG_LICENSE_CONFIG: isolatedLicensePath }
    });
  assert.ok(result.includes('blocked-without-env'));
  assert.throws(() => seal());
  assert.ok(readFileSync(path.join(stage, 'app/PACKAGE-MANIFEST.sha256'), 'utf8').includes('license-client.js'));
  const edition = JSON.parse(readFileSync(path.join(stage, 'app/EDITION.json'), 'utf8'));
  assert.equal(edition.productId, 'tuohang');
  assert.equal(edition.requiresLicense, true);
  assert.equal(edition.defaultProductLineLimit, 1);
  assert.equal(edition.ownerAccountLimit, 1);
  assert.equal(edition.defaultSalesSeatLimit, 1);
  assert.equal(edition.defaultChannelBundleLimit, 1);
  assert.ok(readFileSync(path.join(stage, 'app/PACKAGE-MANIFEST.sha256'), 'utf8').includes('EDITION.json'));
  assert.ok(readFileSync(path.join(stage, 'runtime/customer-distribution.json'), 'utf8').includes('authorityKeyFingerprint'));
  console.log('Licensed package tests passed: mandatory edition, pinned authority, clean-data rejection, no in-place resealing.');
} finally { rmSync(temp, { recursive: true }); }
