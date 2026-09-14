import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile, rename, mkdir, stat, copyFile, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import { z } from "zod";

// The desktop heartbeat and CRM deliberately share one source of truth.
export class CatalogError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
const text = z.string().trim().max(2000);
export const productInput = z.object({
  product_id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/).optional(),
  revision: z.string().min(1),
  company_name: text, display_name: text, brand: text, website: text,
  description: text, keywords: z.array(text).max(40), target_roles: z.array(text).max(20),
  target_markets: z.array(text).max(40).default([]),
  crm_product_ids: z.array(z.string().max(100)).max(50),
  max_new_reach_per_cycle: z.number().int().min(1).max(5),
  schedule_frequency: z.enum(["hourly", "daily", "weekly"]).default("hourly"),
  whatsapp_auto_first_message: z.boolean(),
  whatsapp_first_message: z.string().trim().max(4000),
  whatsapp_delay_min_minutes: z.number().int().min(2).max(60),
  whatsapp_delay_max_minutes: z.number().int().min(3).max(120),
  email_auto_first_message: z.boolean().default(false),
  email_subject: z.string().trim().max(200).default(""),
  email_first_message: z.string().trim().max(6000).default(""),
  status: z.enum(["draft", "active", "paused"]),
  handoff_to: text, primary_contact_note: text
}).strict();
type Item = Record<string, any>;
type Catalog = { version: number; engine: Item; products: Item[]; [key: string]: any };
export type ProductLineAuthorization = {
  lineId: string;
  productLineUsed: number;
  productLineLimit: number | null;
};
export type ProductLineAuthorizer = (lineId: string, fingerprint: string) => Promise<ProductLineAuthorization>;
export function catalogRoot() {
  const explicit = process.env.GOODJOB_LEADGEN_ROOT;
  if (explicit) return path.resolve(explicit);
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [path.resolve(here, "../.."), path.resolve(here, "../../.."), process.cwd(), path.resolve(process.cwd(), "..")];
  const found = candidates.find(root => existsSync(path.join(root, "leadgen_product_catalog.yaml")));
  if (!found) throw new CatalogError("未找到本机每小时获客目录，请检查 GOODJOB_LEADGEN_ROOT", 503);
  return found;
}
const revisionOf = (raw: string) => createHash("sha256").update(raw).digest("hex");
async function readCatalog(root: string) {
  const raw = await readFile(path.join(root, "leadgen_product_catalog.yaml"), "utf8");
  const data = yaml.load(raw, { schema: yaml.JSON_SCHEMA }) as Catalog;
  if (!data || !Array.isArray(data.products) || !data.engine) throw new CatalogError("获客目录格式无效；未覆盖原文件", 503);
  return { raw, data, revision: revisionOf(raw) };
}
function materialEntries(p: Item): Array<{ key: string; name: string; path: string }> {
  const legacy = Object.entries(p.materials || {}).filter(([key, value]) => key !== "template_prefix" && typeof value === "string" && value)
    .map(([key, value]) => ({ key, name: path.basename(String(value)), path: String(value) }));
  const files = (Array.isArray(p.material_files) ? p.material_files : []).map((f: Item) => ({ key: String(f.id), name: String(f.name), path: String(f.path) }));
  return [...legacy, ...files];
}
async function materialViews(p: Item) {
  return Promise.all(materialEntries(p).map(async f => {
    const info = await stat(f.path).catch(() => null);
    return { key: f.key, name: f.name, path: f.path, available: Boolean(info), directory: Boolean(info?.isDirectory()), size: info?.size || 0,
      url: info?.isFile() ? `/api/leadgen-catalog/products/${encodeURIComponent(p.product_id)}/materials/${encodeURIComponent(f.key)}` : null };
  }));
}
export async function eligibility(p: Item) {
  const missing: string[] = [];
  if (!(p.company_name || p.legal_entity || p.brand)) missing.push("所属公司");
  if (!p.display_name || p.display_name === "待配置") missing.push("产品名称");
  if (!p.brand) missing.push("对外品牌");
  if (!p.target_roles?.length) missing.push("目标客户角色");
  if (!(p.target_markets?.length || p.priority_countries?.length)) missing.push("目标市场");
  const validWebsite = p.website && /^https?:\/\//i.test(p.website);
  const files = await materialViews(p);
  if (!validWebsite && !files.some(f => f.available && !f.directory)) missing.push("官网或可用产品资料");
  if (!p.handoff_to) missing.push("人工接手人");
  if (p.whatsapp_auto_first_message && !String(p.whatsapp_first_message || "").trim()) {
    missing.push("WhatsApp 首条开发信");
  }
  if (p.email_auto_first_message && !String(p.email_subject || "").trim()) missing.push("邮件主题");
  if (p.email_auto_first_message && !String(p.email_first_message || "").trim()) missing.push("邮件首封正文");
  if (!p.whatsapp_auto_first_message && !p.email_auto_first_message) missing.push("至少一个自动首触达渠道");
  const delayMin = Number(p.whatsapp_delay_min_minutes ?? 5);
  const delayMax = Number(p.whatsapp_delay_max_minutes ?? 15);
  if (delayMax < delayMin) missing.push("WhatsApp 随机间隔范围");
  return missing;
}
export async function catalogView(root = catalogRoot(), actualRuntime?: Item) {
  const current = await readCatalog(root);
  let runtime: Item = {};
  try { runtime = JSON.parse(await readFile(path.join(root, "leadgen_state.json"), "utf8")); } catch { /* no completed run yet */ }
  const products = await Promise.all(current.data.products.map(async p => {
    // Entitlement fingerprints are an internal anti-reset record, not catalog data for the browser.
    const {
      entitlement_line_id: _lineId,
      entitlement_fingerprint: _fingerprint,
      entitlement_last_bound_at: _boundAt,
      entitlement_last_bound_by: _boundBy,
      ...publicProduct
    } = p;
    return { ...publicProduct, company_name: p.company_name || p.legal_entity || p.brand || "", files: await materialViews(p), missing: await eligibility(p) };
  }));
  const effectiveRuntime = actualRuntime || runtime;
  return { revision: current.revision, products, engine: { rotation_mode: current.data.engine.rotation_mode, products_per_cycle: current.data.engine.products_per_cycle },
    runtime: { last_run_ts: effectiveRuntime.last_run_ts || null, last_run_status: effectiveRuntime.last_run_status || null, next_product_id: effectiveRuntime.next_product_id || null, last_cycle: effectiveRuntime.last_cycle || null, product_cycles: effectiveRuntime.product_cycles || {} },
    schedule_note: actualRuntime
      ? "已接入拓航内置正式调度：启用后先创建首轮任务，再按所选频率续跑；仅真实运行、候选和渠道回执会计入结果。关闭电脑时不会执行。"
      : "尚未接入当前 CRM 正式调度；启用不代表正在执行或已经发送。" };
}

export async function catalogAutomationSnapshot(root = catalogRoot()) {
  const current = await readCatalog(root);
  return {
    revision: current.revision,
    engine: structuredClone(current.data.engine || {}),
    products: current.data.products.map((product) => structuredClone(product))
  };
}
// A cross-process lock + revision prevent lost updates and double-click duplicates.
async function mutate<T>(root: string, expected: string, fn: (data: Catalog) => Promise<T>) {
  const lock = path.join(root, ".leadgen-catalog.lock");
  const token = `${process.pid}:${randomUUID()}`;
  try { await writeFile(lock, token, { flag: "wx" }); }
  catch (error: any) {
    if (error.code !== "EEXIST") throw error;
    // Never expire a live writer by elapsed time. Recover only a dead PID,
    // and re-check the exact file identity/token before removing its lock.
    const stale = await readFile(lock, "utf8").catch(() => "");
    const original = await stat(lock).catch(() => null);
    const pid = Number(stale.split(":")[0]);
    let dead = false;
    if (Number.isSafeInteger(pid) && pid > 0) {
      try { process.kill(pid, 0); } catch (e: any) { dead = e.code === "ESRCH"; }
    }
    const latest = await stat(lock).catch(() => null);
    if (dead && original && latest?.ino === original.ino && latest.mtimeMs === original.mtimeMs && await readFile(lock, "utf8").catch(() => "") === stale) {
      await unlink(lock).catch(() => {});
      try { await writeFile(lock, token, { flag: "wx" }); }
      catch { throw new CatalogError("另一项配置正在保存，请稍后刷新重试", 409); }
    } else throw new CatalogError("另一项配置正在保存，请稍后刷新重试", 409);
  }
  try {
    const before = await readCatalog(root);
    if (before.revision !== expected) throw new CatalogError("配置已被其他页面或任务更新，请刷新后重新编辑", 409);
    const result = await fn(before.data);
    if (revisionOf(await readFile(path.join(root, "leadgen_product_catalog.yaml"), "utf8")) !== expected) throw new CatalogError("任务更新了配置，请刷新后重试", 409);
    const backupDir = path.join(root, "output", "leadgen-config-backups");
    await mkdir(backupDir, { recursive: true });
    await copyFile(path.join(root, "leadgen_product_catalog.yaml"), path.join(backupDir, `${Date.now()}-${randomUUID()}.yaml`));
    const temp = path.join(root, `.leadgen-${randomUUID()}.tmp`);
    try {
      await writeFile(temp, yaml.dump(before.data, { noRefs: true, lineWidth: -1 }), "utf8");
      await rename(temp, path.join(root, "leadgen_product_catalog.yaml"));
    } finally { await unlink(temp).catch(() => {}); }
    return result;
  } finally { if (await readFile(lock, "utf8").catch(() => "") === token) await unlink(lock); }
}
function productLineFingerprint(product: Item) {
  const websiteHost = product.website ? new URL(String(product.website)).hostname.toLowerCase().replace(/^www\./u, "") : "";
  const identity = [product.company_name || product.legal_entity || "", product.brand || "", product.display_name || "", websiteHost]
    .map(value => String(value).trim().toLocaleLowerCase().replace(/\s+/gu, " "));
  return createHash("sha256").update(JSON.stringify(identity)).digest("hex");
}

export async function saveProduct(input: unknown, actor: string, root = catalogRoot(), linkedFacts?: Item[], authorizeLine?: ProductLineAuthorizer) {
  const body = productInput.parse(input);
  if (body.whatsapp_delay_max_minutes < body.whatsapp_delay_min_minutes) {
    throw new CatalogError("WhatsApp 随机间隔上限不能小于下限");
  }
  if (body.website) {
    let url: URL; try { url = new URL(body.website); } catch { throw new CatalogError("官网必须是完整的 http/https 地址"); }
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw new CatalogError("官网仅支持不含账号密码的 http/https 地址");
  }
  const saved = await mutate(root, body.revision, async data => {
    const existing = body.product_id ? data.products.find(p => p.product_id === body.product_id) : undefined;
    if (body.product_id && !existing) throw new CatalogError("产品配置不存在，请刷新", 404);
    const { revision, product_id, ...fields } = body;
    const next: Item = { ...(existing || { materials: {}, campaign_name: `acquisition_${randomUUID().slice(0, 8)}`, market_selection_mode: "inherit_engine_policy" }), ...fields,
      product_id: existing?.product_id || `product_${randomUUID().replaceAll("-", "").slice(0, 16)}`, configuration_updated_at: new Date().toISOString(), configuration_updated_by: actor };
    if (linkedFacts) next.linked_product_facts = linkedFacts;
    // Identity restrictions and outreach stop conditions are not editable through this form.
    if (next.status === "active") {
      const missing = await eligibility(next);
      if (missing.length) throw new CatalogError(`暂不能启用，请补齐：${missing.join("、")}`);
      if (next.outreach_hold) throw new CatalogError("此产品存在外发暂停原因，请先处理，不能直接启用");
      if (authorizeLine) {
        const requestedLineId = String(existing?.entitlement_line_id || `line_${randomUUID().replaceAll("-", "")}`);
        const fingerprint = String(existing?.entitlement_fingerprint || productLineFingerprint(next));
        const authorization = await authorizeLine(requestedLineId, fingerprint);
        const duplicate = data.products.find(product => product !== existing && product.entitlement_line_id === authorization.lineId);
        if (duplicate) throw new CatalogError("该授权产品线已绑定其他配置，不能复制或更换产品编号绕过额度", 409);
        next.entitlement_line_id = authorization.lineId;
        next.entitlement_fingerprint = fingerprint;
        if (existing && (existing.entitlement_line_id !== authorization.lineId || existing.entitlement_fingerprint !== fingerprint)) {
          next.entitlement_last_bound_at = new Date().toISOString();
          next.entitlement_last_bound_by = actor;
        }
        if (!existing) {
          next.entitlement_last_bound_at = new Date().toISOString();
          next.entitlement_last_bound_by = actor;
        }
        if (existing) Object.assign(existing, next); else data.products.push(next);
        return { productId: next.product_id, authorization };
      }
    }
    if (existing) Object.assign(existing, next); else data.products.push(next);
    return { productId: next.product_id, authorization: undefined };
  });
  const view = await catalogView(root);
  return { ...view, saved_product_id: saved.productId, product_line_authorization: saved.authorization };
}
export function validateMaterial(name: string, buffer: Buffer) {
  if (!buffer.length || buffer.length > 30 * 1024 * 1024) throw new CatalogError("资料必须非空且不超过 30 MB");
  const ext = path.extname(name).toLowerCase();
  const valid = ext === ".pdf" ? buffer.subarray(0, 5).toString() === "%PDF-"
    : [".jpg", ".jpeg"].includes(ext) ? buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
    : ext === ".png" ? buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    : ext === ".mp4" ? buffer.subarray(4, 8).toString() === "ftyp" : false;
  if (!valid) throw new CatalogError("仅支持内容格式正确的 PDF、JPG、PNG、MP4 文件");
  return ext;
}
export async function uploadMaterial(id: string, revision: string, name: string, buffer: Buffer, root = catalogRoot()) {
  const ext = validateMaterial(name, buffer);
  const safeName = path.basename(name.replaceAll("\\", "/")).slice(0, 180);
  let written = "";
  try {
    await mutate(root, revision, async data => {
      const p = data.products.find(p => p.product_id === id);
      if (!p) throw new CatalogError("先保存产品配置，再上传资料", 404);
      if ((p.material_files || []).length >= 30) throw new CatalogError("每项产品最多绑定 30 份上传资料");
      const assetId = randomUUID();
      const dir = path.join(root, "uploads", ".leadgen");
      await mkdir(dir, { recursive: true });
      written = path.join(dir, `${assetId}${ext}`);
      await writeFile(written, buffer, { flag: "wx" });
      p.material_files = [...(p.material_files || []), { id: assetId, name: safeName, path: written.replaceAll("\\", "/"), uploaded_at: new Date().toISOString() }];
      p.configuration_updated_at = new Date().toISOString();
    });
  } catch (error) { if (written) await unlink(written).catch(() => {}); throw error; }
  return catalogView(root);
}
export async function materialFile(id: string, key: string, root = catalogRoot()) {
  const { data } = await readCatalog(root);
  const p = data.products.find(p => p.product_id === id);
  const file = p && materialEntries(p).find(f => f.key === key);
  if (!file || !(await stat(file.path).catch(() => null))?.isFile()) throw new CatalogError("资料不存在或已被移动", 404);
  return file;
}
export async function unbindMaterial(id: string, key: string, revision: string, root = catalogRoot()) {
  await mutate(root, revision, async data => {
    const p = data.products.find(p => p.product_id === id);
    const file = p && materialEntries(p).find(f => f.key === key);
    if (!p || !file) throw new CatalogError("资料绑定不存在，请刷新", 404);
    const next: Item = { ...p, materials: { ...p.materials }, material_files: (p.material_files || []).filter((f: Item) => f.id !== key) };
    delete next.materials[key];
    if (next.status === "active" && (await eligibility(next)).length) throw new CatalogError("解除后将缺少启用所需资料，请先暂停该产品或补充官网/其他资料");
    Object.assign(p, next, { configuration_updated_at: new Date().toISOString() });
  });
  // Deliberately retain the original file and YAML backup for recovery.
  return catalogView(root);
}
