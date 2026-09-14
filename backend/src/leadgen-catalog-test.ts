import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import yaml from "js-yaml";
import { catalogView, saveProduct, uploadMaterial, materialFile, validateMaterial, unbindMaterial } from "./leadgen-catalog.js";

// All mutations use a fresh fixture directory, never the live CRM catalog.
const root = await mkdtemp(path.join(os.tmpdir(), "goodjob-catalog-test-"));
const file = path.join(root, "leadgen_product_catalog.yaml");
const state = '{"last_cycle":{"product_id":"fan","new_reached":1},"product_cycles":{"other":{"new_reached":2}},"manual_handoffs":["keep"]}';
await writeFile(path.join(root, "leadgen_state.json"), state);
const existing = { product_id: "fan", company_name: "Existing", display_name: "Fan", brand: "CFY", website: "https://example.com", target_roles: ["Purchaser"], target_markets: ["Germany"], schedule_frequency: "hourly", email_auto_first_message: true, email_subject: "Potential cooperation", email_first_message: "Hello, could you introduce your purchasing department?", status: "active", handoff_to: "Owner", materials: {}, identity_claim_policy: "Preserve verified facts only", outreach_hold: false };
await writeFile(file, yaml.dump({ version: 1, engine: { stop_on_reply: true, extension: "keep" }, products: [existing] }));
let view = await catalogView(root);
assert.equal(view.products[0].missing.length, 0);
assert.equal(view.runtime.product_cycles.other.new_reached, 2);
const blank = { revision: view.revision, company_name: "", display_name: "", brand: "", website: "", description: "", keywords: [], target_roles: [], target_markets: [], crm_product_ids: [], max_new_reach_per_cycle: 3, schedule_frequency: "hourly", whatsapp_auto_first_message: false, whatsapp_first_message: "", whatsapp_delay_min_minutes: 5, whatsapp_delay_max_minutes: 15, email_auto_first_message: false, email_subject: "", email_first_message: "", status: "draft", handoff_to: "", primary_contact_note: "" };
await assert.rejects(saveProduct({ ...blank, status: "active" }, "test", root), /暂不能启用/);
assert.equal((await catalogView(root)).revision, view.revision);
const draft = await saveProduct(blank, "test", root);
assert.equal(draft.products.length, 2);
assert.equal(draft.products[1].status, "draft");
assert.equal(draft.products[1].whatsapp_delay_min_minutes, 5);
assert.equal(draft.products[1].whatsapp_delay_max_minutes, 15);
await assert.rejects(saveProduct({ ...blank, revision: draft.revision, whatsapp_delay_min_minutes: 20, whatsapp_delay_max_minutes: 10 }, "test", root), /上限不能小于下限/);
await assert.rejects(saveProduct(blank, "test", root), /刷新/);
const valid = { ...blank, product_id: draft.saved_product_id, revision: draft.revision, company_name: "Second", display_name: "Motor", brand: "M", target_roles: ["Purchaser"], target_markets: ["Germany"], email_auto_first_message: true, email_subject: "Motor cooperation", email_first_message: "Hello, could you introduce your purchasing department?", handoff_to: "Owner", status: "active" };
await assert.rejects(saveProduct(valid, "test", root), /官网或可用产品资料/);
const uploaded = await uploadMaterial(valid.product_id, draft.revision, "../产品.pdf", Buffer.from("%PDF-1.7\nfixture"), root);
const product = uploaded.products.find(p => p.product_id === valid.product_id)!;
assert.equal(product.files[0].name, "产品.pdf");
assert.equal(product.files[0].available, true);
assert.ok(path.resolve((await materialFile(valid.product_id, product.files[0].key, root)).path).startsWith(root + path.sep));
await assert.rejects(materialFile(valid.product_id, "../../leadgen_state.json", root), /不存在/);
await assert.rejects(materialFile("fan", product.files[0].key, root), /不存在/);
assert.throws(() => validateMaterial("wrong.pdf", Buffer.from("MZ executable")), /内容格式/);
assert.throws(() => validateMaterial("big.pdf", Buffer.alloc(30 * 1024 * 1024 + 1)), /30 MB/);
assert.throws(() => validateMaterial("script.html", Buffer.from("<script>")), /内容格式/);
const activated = await saveProduct({ ...valid, revision: uploaded.revision }, "test", root, [{ id: "crm-motor", description: "Verified motor facts" }]);
assert.equal(activated.products[1].status, "active");
assert.equal(activated.products[1].linked_product_facts[0].id, "crm-motor");
await assert.rejects(unbindMaterial(valid.product_id, product.files[0].key, activated.revision, root), /先暂停/);
const results = await Promise.allSettled([
  saveProduct({ ...valid, revision: activated.revision, status: "paused" }, "test", root),
  saveProduct({ ...valid, revision: activated.revision, status: "paused" }, "test", root)
]);
assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
view = await catalogView(root);
assert.equal(view.products[1].status, "paused");
const keptPath = (await materialFile(valid.product_id, product.files[0].key, root)).path;
view = await unbindMaterial(valid.product_id, product.files[0].key, view.revision, root);
assert.equal(view.products[1].files.length, 0);
assert.equal((await readFile(keptPath)).subarray(0, 5).toString(), "%PDF-");
await writeFile(path.join(root, ".leadgen-catalog.lock"), "2147483000:dead-test-process");
view = await saveProduct({ ...valid, revision: view.revision, status: "paused" }, "test", root);
assert.equal(view.products[1].status, "paused");
assert.equal(view.products[0].identity_claim_policy, existing.identity_claim_policy);
assert.equal(view.products[0].outreach_hold, false);
assert.equal((yaml.load(await readFile(file, "utf8")) as any).engine.extension, "keep");
assert.equal(await readFile(path.join(root, "leadgen_state.json"), "utf8"), state);
assert.ok((await readdir(path.join(root, "output", "leadgen-config-backups"))).length >= 4);
assert.equal((await readdir(root)).some(name => name.endsWith(".lock") || name.endsWith(".tmp")), false);

// Licensed product-line claims survive pause, product-id changes and catalog deletion/recreation.
const licensedRoot = await mkdtemp(path.join(os.tmpdir(), "tuohang-product-line-test-"));
const licensedFile = path.join(licensedRoot, "leadgen_product_catalog.yaml");
await writeFile(licensedFile, yaml.dump({ version: 1, engine: {}, products: [] }));
const claims = new Map<string, string>();
const authorizeOneLine = async (lineId: string, fingerprint: string) => {
  const existingById = claims.get(lineId);
  if (existingById && existingById !== fingerprint) throw new Error("产品线身份不一致");
  const canonical = [...claims.entries()].find(([, savedFingerprint]) => savedFingerprint === fingerprint)?.[0];
  if (canonical) return { lineId: canonical, productLineUsed: claims.size, productLineLimit: 1 };
  if (claims.size >= 1) throw new Error("产品线额度已用满");
  claims.set(lineId, fingerprint);
  return { lineId, productLineUsed: claims.size, productLineLimit: 1 };
};
let licensedView = await catalogView(licensedRoot);
const firstInput = { ...blank, revision: licensedView.revision, company_name: "Tuohang Client", display_name: "Industrial Fan", brand: "CFY", website: "https://fans.example.com", target_roles: ["Purchaser"], target_markets: ["Germany"], email_auto_first_message: true, email_subject: "Fan cooperation", email_first_message: "Hello, could you introduce your purchasing department?", handoff_to: "Owner" };
let first = await saveProduct(firstInput, "licensed-admin", licensedRoot, undefined, authorizeOneLine);
assert.equal(claims.size, 0, "草稿不得占用产品线额度");
first = await saveProduct({ ...firstInput, product_id: first.saved_product_id, revision: first.revision, status: "active" }, "licensed-admin", licensedRoot, undefined, authorizeOneLine);
assert.equal(claims.size, 1);
assert.equal(first.product_line_authorization?.productLineLimit, 1);
assert.equal("entitlement_fingerprint" in first.products[0], false, "浏览器响应不得暴露内部授权指纹");
let licensedRaw = yaml.load(await readFile(licensedFile, "utf8")) as any;
const stableLineId = licensedRaw.products[0].entitlement_line_id;
const stableFingerprint = licensedRaw.products[0].entitlement_fingerprint;
assert.match(stableLineId, /^line_[a-f0-9]{32}$/u);
assert.match(stableFingerprint, /^[a-f0-9]{64}$/u);
let paused = await saveProduct({ ...firstInput, product_id: first.saved_product_id, revision: first.revision, status: "paused" }, "licensed-admin", licensedRoot, undefined, authorizeOneLine);
const restored = await saveProduct({ ...firstInput, product_id: first.saved_product_id, revision: paused.revision, status: "active", display_name: "Renamed Fan" }, "licensed-admin", licensedRoot, undefined, authorizeOneLine);
assert.equal(restored.product_line_authorization?.lineId, stableLineId);
licensedRaw = yaml.load(await readFile(licensedFile, "utf8")) as any;
assert.equal(licensedRaw.products[0].entitlement_line_id, stableLineId);
assert.equal(licensedRaw.products[0].entitlement_fingerprint, stableFingerprint, "编辑或恢复不得更换首次授权身份");
assert.equal(claims.size, 1);

// Simulate manual deletion from the catalog. The independent entitlement ledger still remembers the slot.
licensedRaw.products = [];
await writeFile(licensedFile, yaml.dump(licensedRaw));
licensedView = await catalogView(licensedRoot);
const recreatedSame = await saveProduct({ ...firstInput, revision: licensedView.revision, status: "active" }, "licensed-admin", licensedRoot, undefined, authorizeOneLine);
assert.notEqual(recreatedSame.saved_product_id, first.saved_product_id);
licensedRaw = yaml.load(await readFile(licensedFile, "utf8")) as any;
assert.equal(licensedRaw.products[0].entitlement_line_id, stableLineId, "换 product_id 不得生成第二个免费额度");
licensedRaw.products = [];
await writeFile(licensedFile, yaml.dump(licensedRaw));
licensedView = await catalogView(licensedRoot);
await assert.rejects(saveProduct({ ...firstInput, revision: licensedView.revision, company_name: "Another Company", display_name: "Pellet Mill", brand: "FADA", website: "https://pellet.example.com", status: "active" }, "licensed-admin", licensedRoot, undefined, authorizeOneLine), /额度已用满/);
assert.equal((await catalogView(licensedRoot)).products.length, 0, "额度拒绝后不得写入新产品线");

console.log("PASS: catalog safety plus permanent one-line entitlement, pause/restore, hidden fingerprints and anti-recreation checks. Fixtures:", root, licensedRoot);
