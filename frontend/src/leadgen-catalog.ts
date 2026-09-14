import "./leadgen-catalog.css";

type Product = {
  product_id: string; company_name: string; display_name: string; brand: string; website: string;
  description?: string; keywords?: string[]; target_roles?: string[]; crm_product_ids?: string[];
  target_markets?: string[]; schedule_frequency?: "hourly" | "daily" | "weekly";
  max_new_reach_per_cycle?: number; status: string; handoff_to?: string; primary_contact_note?: string;
  whatsapp_auto_first_message?: boolean; whatsapp_first_message?: string;
  whatsapp_delay_min_minutes?: number; whatsapp_delay_max_minutes?: number;
  email_auto_first_message?: boolean; email_subject?: string; email_first_message?: string;
  outreach_hold?: boolean; outreach_hold_reason?: string; identity_claim_policy?: string;
  files: Array<{ key: string; name: string; path: string; available: boolean; directory: boolean; url: string | null }>;
  missing: string[];
};
type View = {
  revision: string;
  products: Product[];
  runtime: { last_run_ts: string | null; next_product_id: string | null; last_cycle: Record<string, any> | null; product_cycles?: Record<string, Record<string, any>> };
  schedule_note: string;
  execution_readiness?: { ready: boolean; missing: string[]; ai: { ready: boolean; provider: string; message: string; lastTestAt: string }; channels: { email: { selected: boolean; ready: boolean }; whatsapp_web: { selected: boolean; ready: boolean; message: string } } };
  product_line_entitlement?: { required: boolean; state: string; used: number | null; limit: number | null };
};
type Library = { id: string; nameZh: string; nameEn: string; manufacturerName?: string; manufacturerWebsite?: string; descriptionZh?: string; descriptionEn?: string; tags?: string[] };
type Api = <T>(url: string, options?: RequestInit) => Promise<T>;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const labels: Record<string, string> = { active: "自动开发已启用", paused: "已暂停", draft: "草稿 · 未启用" };
const when = (s: unknown) => s && !Number.isNaN(Date.parse(String(s))) ? new Date(String(s)).toLocaleString("zh-CN", { hour12: false }) : "暂无记录";
const defaultWhatsAppMessage = (p?: Partial<Product>) => {
  const sender = p?.handoff_to?.trim() || "our export team";
  const company = p?.company_name?.trim();
  const product = p?.display_name?.trim();
  return [
    "Hello,",
    company ? `This is ${sender} from ${company}.` : `This is ${sender} from China.`,
    product ? `We are a manufacturer in China specializing in ${product}.` : "We are a manufacturer in China.",
    "Could you please introduce me to the person responsible for purchasing? Thank you."
  ].join(" ");
};
export function createLeadgenCatalog(api: Api, openProducts: () => void) {
  const host = document.getElementById("leadgenCatalog")!;
  let data: View | undefined; let library: Library[] = []; let selected = ""; let company = ""; let editing = false; let dirty = false; let busy = false;
  const q = <T extends HTMLElement>(s: string) => host.querySelector<T>(s)!;
  function message(s: string, error = false) {
    const node = q<HTMLElement>("[data-lg-message]"); node.textContent = s; node.classList.toggle("lg-error", error);
  }
  async function run(action: () => Promise<void>) {
    if (busy) return; busy = true;
    host.querySelectorAll<HTMLButtonElement>("button").forEach(b => b.disabled = true);
    try { await action(); } catch (e) { message(e instanceof Error ? e.message : "操作失败，请重试", true); }
    finally { busy = false; host.querySelectorAll<HTMLButtonElement>("button").forEach(b => b.disabled = false); }
  }
  function current() { return data?.products.find(p => p.product_id === selected); }
  function render() {
    if (!data) return;
    const companies = [...new Set(data.products.map(p => p.company_name || "未配置公司"))];
    if (!companies.includes(company)) company = companies[0] || "";
    const items = data.products.filter(p => (p.company_name || "未配置公司") === company);
    if (!items.some(p => p.product_id === selected)) selected = items[0]?.product_id || "";
    const p = current();
    const cycle = data.runtime.last_cycle;
    const ownCycle = cycle?.product_id === p?.product_id ? cycle : data.runtime.product_cycles?.[p?.product_id || ""] || null;
    const quota = data.product_line_entitlement;
    const quotaKnown = quota?.required && Number.isInteger(quota.used) && Number.isInteger(quota.limit);
    const quotaFull = Boolean(quotaKnown && Number(quota!.used) >= Number(quota!.limit));
    const quotaLabel = quota?.required
      ? quotaKnown ? `业务产品线额度 ${quota!.used} / ${quota!.limit}` : "业务产品线额度待核验"
      : "";
    host.innerHTML = `<!-- THESIS: Company/product configuration belongs at the start of acquisition.
OWN-WORLD: Existing CRM tokens, compact labels, neutral surfaces, one brand action.
STORY: Choose company/product, bind evidence, save draft, explicitly join rotation.
FIRST VIEWPORT: Selectors and operational status above the existing search brief.
FORM: Inline extension of the established Operate surface; no new visual identity. -->
      <div class="lg-heading"><div><h2>公司与产品自动开发</h2><p>客户使用自己的 Codex 用量；配置完成并明确启用后，拓航按计划搜索、清洗、触达并记录。</p>${quotaLabel ? `<span class="lg-quota ${quotaFull ? "is-full" : ""}">${esc(quotaLabel)}</span>` : ""}</div><div class="lg-actions"><button class="btn" data-lg-refresh>刷新状态</button><button class="btn" data-lg-new>新增公司 / 产品</button></div></div>
      <div class="lg-selectors"><label>所属公司<select data-lg-company>${companies.map(c => `<option ${c === company ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label><label>获客产品<select data-lg-product>${items.map(i => `<option value="${esc(i.product_id)}" ${i.product_id === selected ? "selected" : ""}>${esc(i.display_name)} · ${esc(labels[i.status] || i.status)}</option>`).join("")}</select></label><div class="lg-actions"><button class="btn" data-lg-edit>编辑配置与资料</button><button class="btn ${p?.status === "active" ? "" : "primary"}" data-lg-toggle>${p?.status === "active" ? "暂停该产品" : "启用自动获客"}</button></div></div>
      <div class="lg-status"><strong>${esc(p?.outreach_hold ? "外发暂停" : labels[p?.status || "draft"])}</strong><span>${esc(p?.schedule_frequency === "daily" ? "每天" : p?.schedule_frequency === "weekly" ? "每周" : "每小时")}执行 · 每轮最多 ${esc(p?.max_new_reach_per_cycle || 5)} 家 · ${p?.whatsapp_auto_first_message ? `WhatsApp 随机间隔 ${esc(p.whatsapp_delay_min_minutes || 5)}–${esc(p.whatsapp_delay_max_minutes || 15)} 分钟` : "WhatsApp 未自动首发"} · ${p?.email_auto_first_message ? "邮件自动首发" : "邮件未自动首发"} · 回复后只提醒人工</span></div>
      ${data.execution_readiness && !data.execution_readiness.ready ? `<p class="lg-warning">运行前置条件：${esc(data.execution_readiness.missing.join("；"))}</p>` : data.execution_readiness ? `<p>运行前置条件已通过：本地 Codex 与所选联系渠道可用。</p>` : ""}
      ${p?.missing.length ? `<p class="lg-warning">启用前待补齐：${esc(p.missing.join("、"))}。可以先保存草稿。</p>` : ""}
      ${p?.outreach_hold ? `<p class="lg-warning">${esc(p.outreach_hold_reason)}</p>` : ""}
      ${quotaFull ? '<p class="lg-warning">额度已用满；已授权产品线仍可恢复，启用新的业务产品线需管理员增加额度。新增草稿不占额度。</p>' : ""}
      <div class="lg-results"><div><b>该产品最近结果</b><p>${ownCycle ? `${esc(when(ownCycle.completed_at))} · 首次开发 ${esc(ownCycle.new_reached ?? 0)} 家 · WhatsApp ${esc(ownCycle.whatsapp_sent ?? 0)} / 邮件 ${esc(ownCycle.email_sent ?? 0)} · 入站 ${esc(ownCycle.reply_companies ?? 0)} 家` : "暂无该产品的已完成执行记录"}</p>${ownCycle?.blockers?.length ? `<p class="lg-warning">${esc(ownCycle.blockers.join("；"))}</p>` : ""}${ownCycle?.next_action ? `<p>${esc(ownCycle.next_action)}</p>` : ""}</div><div><b>执行状态说明</b><p>${esc(data.schedule_note)}</p><p>全局最近触发：${esc(when(data.runtime.last_run_ts))}；配置修改不会补记为已执行。</p></div></div>
      <div data-lg-editor hidden></div><p class="lg-message" data-lg-message role="status" aria-live="polite"></p>`;
    q<HTMLSelectElement>("[data-lg-company]").onchange = e => { company = (e.target as HTMLSelectElement).value; editing = false; dirty = false; render(); };
    q<HTMLSelectElement>("[data-lg-product]").onchange = e => { selected = (e.target as HTMLSelectElement).value; editing = false; dirty = false; render(); };
    q<HTMLButtonElement>("[data-lg-refresh]").onclick = () => { if (dirty && !confirm("刷新会放弃未保存修改，继续吗？")) return; editing = false; dirty = false; void refresh(); };
    q<HTMLButtonElement>("[data-lg-new]").onclick = () => showEditor();
    q<HTMLButtonElement>("[data-lg-edit]").onclick = () => showEditor(current());
    q<HTMLButtonElement>("[data-lg-toggle]").onclick = () => void run(async () => {
      if (editing && dirty) { message("请先保存或关闭编辑，再改变获客状态", true); return; }
      const item = current(); if (!item) return;
      if (item.status !== "active" && item.missing.length) { showEditor(item); message(`请先补齐：${item.missing.join("、")}`, true); return; }
      const active = item.status !== "active";
      const autoSummary = [
        `\n\n执行频率：${item.schedule_frequency === "daily" ? "每天" : item.schedule_frequency === "weekly" ? "每周" : "每小时"}`,
        `目标市场：${item.target_markets?.join("、") || "未填写"}`,
        `每轮上限：${item.max_new_reach_per_cycle || 5}家`,
        item.whatsapp_auto_first_message ? `WhatsApp Web：自动首发；每家之间重新随机等待 ${item.whatsapp_delay_min_minutes || 5}–${item.whatsapp_delay_max_minutes || 15} 分钟\n完整正文：\n${item.whatsapp_first_message || defaultWhatsAppMessage(item)}` : "WhatsApp Web：不自动首发",
        item.email_auto_first_message ? `邮件：自动首发\n主题：${item.email_subject || ""}\n完整正文：\n${item.email_first_message || ""}` : "邮件：不自动首发",
        "\n启用即授权上述范围内的新客户首触达；仅使用真实可核验联系方式。任何回复、拒收、退订或渠道异常都停止后续自动外发，只提醒人工接手。"
      ].join("\n");
      if (!confirm(active ? `启用“${item.display_name}”？${autoSummary}` : `暂停“${item.display_name}”？下轮将跳过；已发消息无法撤回，正在执行的一轮可能仍在收尾。`)) return;
      data = await api<View>("/api/leadgen-catalog/products", { method: "POST", body: JSON.stringify(payload(item, active ? "active" : "paused")) });
      editing = false; dirty = false; render(); message(active ? "已创建正式项目、策略、计划和首轮后台任务；结果以运行及渠道回执为准。" : "已暂停正式计划；正在执行的一轮会按安全规则收尾。" );
    });
  }
  function payload(p: Partial<Product>, status = p.status || "draft") {
    return { ...(p.product_id ? { product_id: p.product_id } : {}), revision: data!.revision, company_name: p.company_name || "", display_name: p.display_name || "", brand: p.brand || "", website: p.website || "", description: p.description || "", keywords: p.keywords || [], target_roles: p.target_roles || [], target_markets: p.target_markets || [], crm_product_ids: p.crm_product_ids || [], max_new_reach_per_cycle: p.max_new_reach_per_cycle || 5, schedule_frequency: p.schedule_frequency || "hourly", whatsapp_auto_first_message: Boolean(p.whatsapp_auto_first_message), whatsapp_first_message: p.whatsapp_first_message || "", whatsapp_delay_min_minutes: p.whatsapp_delay_min_minutes || 5, whatsapp_delay_max_minutes: p.whatsapp_delay_max_minutes || 15, email_auto_first_message: Boolean(p.email_auto_first_message), email_subject: p.email_subject || "", email_first_message: p.email_first_message || "", status, handoff_to: p.handoff_to || "", primary_contact_note: p.primary_contact_note || "" };
  }
  function showEditor(p?: Product) {
    if (dirty && !confirm("切换编辑会放弃未保存修改，继续吗？")) return;
    editing = true; dirty = false;
    const editor = q<HTMLElement>("[data-lg-editor]"); editor.hidden = false;
    host.querySelectorAll<HTMLSelectElement>("[data-lg-company], [data-lg-product]").forEach(el => el.disabled = true);
    const input = (name: string, label: string, value: unknown, extra = "") => `<label>${label}<input name="${name}" value="${esc(value)}" maxlength="2000" ${extra}></label>`;
    editor.innerHTML = `<form class="lg-editor"><h3>${p ? "编辑产品配置与资料" : "新增公司 / 产品"}</h3><p>公司名用于归组，可选择已有公司；新配置默认草稿，不会自动发送。</p><div class="lg-fields">
      ${input("company_name", "所属公司", p?.company_name, 'list="lgCompanies"')}<datalist id="lgCompanies">${[...new Set(data!.products.map(p => p.company_name))].filter(Boolean).map(c => `<option value="${esc(c)}"></option>`).join("")}</datalist>
      ${input("display_name", "获客产品名称", p?.display_name === "待配置" ? "" : p?.display_name)}${input("brand", "对外品牌", p?.brand)}${input("website", "官网（完整网址）", p?.website, 'type="url" placeholder="https://"')}
      <label class="lg-wide">产品事实 / 应用场景<textarea name="description" rows="3" maxlength="2000">${esc(p?.description)}</textarea></label>
      ${input("keywords", "产品关键词（逗号分隔）", p?.keywords?.join(", "))}${input("target_roles", "目标角色（逗号分隔）", p?.target_roles?.join(", ") || "Purchaser, ProjectManager, EngineeringTechnician")}
      ${input("target_markets", "目标国家 / 地区（逗号分隔）", p?.target_markets?.join(", ") || "Global")}
      ${input("handoff_to", "回复后人工接手人", p?.handoff_to || "房钊")}${input("primary_contact_note", "对外联系信息", p?.primary_contact_note || "+8615966610220")}
      <label>执行频率<select name="schedule_frequency"><option value="hourly" ${p?.schedule_frequency !== "daily" && p?.schedule_frequency !== "weekly" ? "selected" : ""}>每小时</option><option value="daily" ${p?.schedule_frequency === "daily" ? "selected" : ""}>每天</option><option value="weekly" ${p?.schedule_frequency === "weekly" ? "selected" : ""}>每周</option></select></label>
      <label>每轮新客户上限<select name="max_new_reach_per_cycle">${[1,2,3,4,5].map(n => `<option ${n === (p?.max_new_reach_per_cycle || 5) ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <label><span>WhatsApp 自动首发</span><span class="lg-check"><input name="whatsapp_auto_first_message" type="checkbox" ${p?.whatsapp_auto_first_message ? "checked" : ""}> 仅发首条，客户回复后停止</span></label>
      ${input("whatsapp_delay_min_minutes", "随机间隔下限（分钟）", p?.whatsapp_delay_min_minutes || 5, 'type="number" min="2" max="60" step="1"')}
      ${input("whatsapp_delay_max_minutes", "随机间隔上限（分钟）", p?.whatsapp_delay_max_minutes || 15, 'type="number" min="3" max="120" step="1"')}
      <label class="lg-wide">WhatsApp 首条完整正文<textarea name="whatsapp_first_message" rows="5" maxlength="4000">${esc(p?.whatsapp_first_message || defaultWhatsAppMessage(p))}</textarea></label>
      <label><span>邮件自动首发</span><span class="lg-check"><input name="email_auto_first_message" type="checkbox" ${p?.email_auto_first_message ? "checked" : ""}> 仅发首封，客户回复后停止</span></label>
      ${input("email_subject", "开发信主题", p?.email_subject || `Potential cooperation with ${p?.brand || p?.display_name || "our company"}`)}
      <label class="lg-wide">邮件首封完整正文<textarea name="email_first_message" rows="7" maxlength="6000">${esc(p?.email_first_message || "")}</textarea></label>
      <label>关联现有产品库条目（可多选）<select name="crm_product_ids" multiple size="4">${library.map(i => `<option value="${esc(i.id)}" ${p?.crm_product_ids?.includes(i.id) ? "selected" : ""}>${esc(i.nameZh || i.nameEn)}</option>`).join("")}</select></label></div>
      <div class="lg-actions"><button class="btn" type="button" data-lg-copy>从选中产品带入资料</button><button class="btn" type="button" data-lg-library>打开产品维护</button></div>
      <h3>产品资料</h3><p>PDF、JPG、PNG、MP4，单文件不超过 30 MB。保存后绑定到当前产品；仅作为资料，不自动作为消息附件发送。</p>
      <ul class="lg-files">${(p?.files || []).map(f => `<li>${f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.name)}</a>` : `<span>${esc(f.name)}</span>`}<span>${f.available ? f.directory ? "本机资料目录" : "已绑定 · 可下载" : "文件已移动 / 不可用"}</span><button class="btn" type="button" data-lg-unbind="${esc(f.key)}" aria-label="解除绑定 ${esc(f.name)}">解除绑定</button></li>`).join("") || "<li>尚未绑定文件；可先保存产品，再上传。</li>"}</ul>
      <label class="lg-upload">添加资料<input data-lg-file type="file" accept=".pdf,.jpg,.jpeg,.png,.mp4" ${p ? "" : "disabled"}></label>
      ${p?.identity_claim_policy ? `<p class="lg-warning">${esc(p.identity_claim_policy)}</p>` : ""}
      <div class="lg-actions"><button class="btn primary" type="submit">${p?.status === "active" ? "保存配置（保持启用）" : "保存配置"}</button><button class="btn" type="button" data-lg-cancel>关闭编辑</button></div>
      <p>选国按产品独立判断，无需填写固定国家名单。法律主体、报价和交期不由本页自动承诺。</p></form>`;
    const form = editor.querySelector("form")!;
    form.oninput = e => { if (!(e.target as HTMLElement).matches('[data-lg-file]')) dirty = true; };
    q<HTMLButtonElement>("[data-lg-cancel]").onclick = () => { if (dirty && !confirm("放弃未保存修改？")) return; editing = false; dirty = false; render(); };
    editor.querySelectorAll<HTMLButtonElement>("[data-lg-unbind]").forEach(button => {
      button.onclick = () => void run(async () => {
        if (!p) return;
        if (dirty) throw new Error("请先保存表单修改，再解除资料绑定");
        const file = p.files.find(f => f.key === button.dataset.lgUnbind)!;
        if (!confirm(`解除“${file.name}”与当前产品的绑定？原文件保留，不会删除；后续任务不再使用这份绑定资料。`)) return;
        data = await api<View>(`/api/leadgen-catalog/products/${encodeURIComponent(p.product_id)}/materials/${encodeURIComponent(file.key)}/unbind`, { method: "POST", body: JSON.stringify({ revision: data!.revision }) });
        dirty = false; render(); showEditor(current()); message(`已解除绑定：${file.name}。原文件保留，可从配置备份恢复。`);
      });
    });
    q<HTMLButtonElement>("[data-lg-library]").onclick = () => { if (dirty && !confirm("打开产品维护前将放弃未保存修改，继续吗？")) return; editing = false; dirty = false; openProducts(); };
    q<HTMLButtonElement>("[data-lg-copy]").onclick = () => {
      const ids = [...q<HTMLSelectElement>('[name="crm_product_ids"]').selectedOptions].map(o => o.value);
      const products = library.filter(i => ids.includes(i.id)); if (!products.length) { message("请先选择一个产品库条目", true); return; }
      const set = (n: string, v: string) => { (form.elements.namedItem(n) as HTMLInputElement).value = v; };
      const first = products[0]; set("display_name", products.map(i => i.nameZh || i.nameEn).join(" / "));
      if (first.manufacturerName) set("company_name", first.manufacturerName);
      if (first.manufacturerWebsite) set("website", first.manufacturerWebsite);
      set("description", products.map(i => `${i.nameEn || i.nameZh}: ${i.descriptionEn || i.descriptionZh || ""}`).join("\n").slice(0, 2000));
      set("keywords", [...new Set(products.flatMap(i => i.tags || []))].join(", ")); dirty = true; message("已带入现有资料，请检查所属公司和品牌后保存；未自动启用。");
    };
    form.onsubmit = e => { e.preventDefault(); void run(async () => {
      const fields = new FormData(form); const val = (n: string) => String(fields.get(n) || "").trim();
      const list = (n: string) => val(n).split(/[,，\n]/).map(s => s.trim()).filter(Boolean);
      const next = { ...p, company_name: val("company_name"), display_name: val("display_name"), brand: val("brand"), website: val("website"), description: val("description"), keywords: list("keywords"), target_roles: list("target_roles"), target_markets: list("target_markets"), handoff_to: val("handoff_to"), primary_contact_note: val("primary_contact_note"), crm_product_ids: fields.getAll("crm_product_ids").map(String), schedule_frequency: val("schedule_frequency") as Product["schedule_frequency"], max_new_reach_per_cycle: Number(val("max_new_reach_per_cycle")), whatsapp_auto_first_message: fields.get("whatsapp_auto_first_message") === "on", whatsapp_first_message: val("whatsapp_first_message"), whatsapp_delay_min_minutes: Number(val("whatsapp_delay_min_minutes")), whatsapp_delay_max_minutes: Number(val("whatsapp_delay_max_minutes")), email_auto_first_message: fields.get("email_auto_first_message") === "on", email_subject: val("email_subject"), email_first_message: val("email_first_message") };
      const result = await api<View & { saved_product_id: string }>("/api/leadgen-catalog/products", { method: "POST", body: JSON.stringify(payload(next)) });
      data = result; selected = result.saved_product_id; company = result.products.find(i => i.product_id === selected)!.company_name; dirty = false; editing = false; render(); showEditor(current()); message("已保存并回读任务目录。可继续上传资料；草稿需点击“启用自动获客”才加入轮转。");
    }); };
    q<HTMLInputElement>("[data-lg-file]").onchange = e => void run(async () => {
      const file = (e.target as HTMLInputElement).files?.[0]; if (!file || !p) return;
      if (dirty) throw new Error("请先保存表单修改，再上传资料");
      if (file.size > 30 * 1024 * 1024) throw new Error("单文件不能超过 30 MB");
      data = await api<View>(`/api/leadgen-catalog/products/${encodeURIComponent(p.product_id)}/materials`, { method: "POST", headers: { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name), "x-catalog-revision": data!.revision }, body: file });
      dirty = false; render(); showEditor(current()); message(`已绑定并回读：${file.name}`);
    });
    editor.querySelector<HTMLInputElement>("input")?.focus();
  }
  async function refresh() {
    if (busy || editing) return;
    if (!data) host.innerHTML = '<h2>公司与产品自动开发</h2><p role="status">正在读取正式任务与执行结果…</p><p data-lg-message role="status"></p>';
    await run(async () => { const result = await api<View>("/api/leadgen-catalog"); const products = await api<{ products: Library[] }>("/api/tools/products"); data = result; library = products.products; render(); });
    if (!data) { const retry = document.createElement("button"); retry.className = "btn"; retry.textContent = "重试加载"; retry.onclick = () => void refresh(); host.append(retry); }
  }
  return { refresh };
}
