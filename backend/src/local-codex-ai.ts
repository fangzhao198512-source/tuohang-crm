import { isForbiddenNetworkHostname } from "./provider-network-security.js";
import { defineProvider, type LeadQuery, type RawLead } from "./provider-contract.js";
import { getLocalRunnerService } from "./integrations/integration-runtime.js";
import type { AiModelConfig, SessionUser } from "./types.js";
import { LOCAL_CODEX_SEARCH_ADAPTER_VERSION } from "./ai-search-adapter-versions.js";

export interface LocalCodexTaskResult {
  resultText: string;
  runnerName: string;
  taskId: string;
}

export const LOCAL_CODEX_LEAD_LIMIT = 5;
// A verified lead page can require several slow official-site navigations. The
// previous 270-second ceiling repeatedly killed otherwise healthy searches just
// before they produced their JSON result, then retried the same work three times.
export const LOCAL_CODEX_LEAD_TIMEOUT_SECONDS = 600;
export const LOCAL_CODEX_MAX_PAGES = 4;
export const LOCAL_CODEX_RUNNER_TIMEOUT_SECONDS = 270;

let localCodexRunnerTail: Promise<void> = Promise.resolve();

export async function withLocalCodexRunnerSlot<T>(operation: () => Promise<T>) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const previous = localCodexRunnerTail;
  localCodexRunnerTail = previous.then(() => gate);
  await previous;
  try {
    return await operation();
  } finally {
    release();
  }
}

export function parseLocalCodexJsonObject(content: string): Record<string, unknown> {
  const source = content.trim();
  for (let start = source.indexOf("{"); start >= 0; start = source.indexOf("{", start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < source.length; index += 1) {
      const character = source[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') inString = true;
      else if (character === "{") depth += 1;
      else if (character === "}") {
        depth -= 1;
        if (depth !== 0) continue;
        return JSON.parse(source.slice(start, index + 1)) as Record<string, unknown>;
      }
    }
  }
  throw new Error("本机 Codex 未返回可解析的 JSON");
}

function safePublicHttpsUrl(value: unknown) {
  try {
    const url = new URL(String(value || "").trim());
    if (url.protocol !== "https:" || url.username || url.password || isForbiddenNetworkHostname(url.hostname)) return "";
    url.hash = "";
    return url.toString();
  } catch {
    return "";
  }
}

function normalizedPublicEmail(value: unknown) {
  return String(value || "")
    .trim()
    .match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,63}/iu)?.[0]
    ?.toLocaleLowerCase("en-US") || "";
}

function normalizedPublicPhone(value: unknown) {
  const source = String(value || "").trim().replace(/^tel:/iu, "").split("?")[0]!;
  const digits = source.replace(/\D/gu, "");
  if (digits.length < 7 || digits.length > 15 || /^(\d)\1{6,}$/u.test(digits)) return "";
  return `${source.startsWith("+") ? "+" : ""}${digits}`;
}

function sameOfficialHostname(left: string, right: string) {
  const hostname = (value: string) => new URL(value).hostname
    .toLocaleLowerCase("en-US")
    .replace(/^www\./u, "");
  return hostname(left) === hostname(right);
}

export async function runLocalCodexTask(
  user: SessionUser,
  prompt: string,
  timeoutSeconds = LOCAL_CODEX_RUNNER_TIMEOUT_SECONDS
): Promise<LocalCodexTaskResult> {
  return withLocalCodexRunnerSlot(async () => {
    const service = getLocalRunnerService();
    if (!service) throw new Error("本机 Codex Runner 服务未启用");
    const runners = await service.runners(user);
    const runner = runners.find((item) =>
      item.online
      && item.capabilities.includes("codex")
      && item.capabilities.includes("browser")
      && item.workspaces.length > 0
    );
    if (!runner) throw new Error("没有在线且具备浏览器能力的本机 Codex Runner");
    const task = await service.createTask(user, {
      runnerId: runner.id,
      prompt: `不要修改任何文件。${prompt}`,
      workspace: runner.workspaces[0],
      executionMode: "read_only",
      timeoutSeconds
    });
    const deadline = Date.now() + (timeoutSeconds + 5) * 1_000;
    while (Date.now() < deadline) {
      const state = (await service.task(user, task.id)).task;
      if (state.status === "succeeded") {
        if (!state.resultText.trim()) throw new Error("本机 Codex 已完成，但没有返回结果");
        return { resultText: state.resultText, runnerName: runner.displayName, taskId: task.id };
      }
      if (["failed", "cancelled"].includes(state.status)) {
        const failure = state.errorMessage
          || `本机 Codex 任务${state.status === "cancelled" ? "已取消" : "执行失败"}`;
        // Codex may emit its final JSON immediately before the process-level
        // timeout. Preserve that complete result instead of discarding verified
        // leads merely because the CLI did not exit in time.
        if (state.status === "failed"
          && /超过\s*\d+\s*秒|超时/u.test(failure)
          && state.resultText.trim()) {
          try {
            parseLocalCodexJsonObject(state.resultText);
            return {
              resultText: state.resultText,
              runnerName: runner.displayName,
              taskId: task.id
            };
          } catch {
            // Progress messages are not valid final results; report the timeout.
          }
        }
        throw new Error(/超过\s*\d+\s*秒/u.test(failure)
          ? `本机 Codex 执行超时：${failure}`
          : failure);
      }
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
    await service.cancel(user, task.id).catch(() => undefined);
    throw new Error(`本机 Codex 执行超时：超过 ${timeoutSeconds} 秒`);
  });
}

export async function testLocalCodexWeb(user: SessionUser) {
  const task = await runLocalCodexTask(user, [
    "使用 goodjob_browser 直接打开 https://example.com/ ，不要点击或打开其他页面。",
    "读取页面标题后只输出一个 JSON 对象，不要解释、不要 Markdown：",
    '{"ok":true,"sourceUrl":"实际访问的 HTTPS 地址","sourceTitle":"实际页面标题"}',
    "必须真实访问页面；访问失败时 ok 必须为 false。"
  ].join("\n"), 90);
  const parsed = parseLocalCodexJsonObject(task.resultText);
  const sourceUrl = safePublicHttpsUrl(parsed.sourceUrl);
  if (parsed.ok !== true || !sourceUrl) throw new Error("本机 Codex 未返回有效的联网来源");
  return {
    runnerName: task.runnerName,
    sourceUrl,
    sourceTitle: String(parsed.sourceTitle || "").trim().slice(0, 200)
  };
}

function localCodexLeadPrompt(query: LeadQuery) {
  const count = Math.min(Math.max(1, query.limit), LOCAL_CODEX_LEAD_LIMIT);
  return [
    "你是外贸获客研究助手。必须先使用 Codex 原生 web_search 查找公开候选，再使用 goodjob_browser 实际访问候选官网，查找真实存在的境外目标公司。",
    "每家公司必须访问其官方 HTTPS 网站；无法确认官网的公司不要返回。禁止编造公司、域名、邮箱、电话或联系人。",
    "不要登录网站、绕过 CAPTCHA、访问社交网络或下载文件。",
    "本任务总共最多执行 10 次 goodjob_browser 调用；web_search 不计入这 10 次。先用 web_search 形成候选，再逐家访问最可能匹配的官网；不要遍历与目标无关的页面。",
    "搜索时一次只使用一种语言；不要把英文精确短语和本地语言词放进同一个查询做 AND。优先使用目标国家常用本地语言，并把客户类型翻译成本地商业用语。",
    "若目标市场是土耳其，第一次直接宽搜 elektrik motoru distribütör bayi site:.tr；不要加英文精确短语。无结果时才改用 elektrik motoru satış yetkili satıcı site:.tr。",
    "排除条件只做快速筛查：仅排除页面明确显示不符合的公司，不要为了证明员工数或企业规模继续深挖。",
    "核实每家公司时优先打开官网明确链接的 Contact/İletişim 页面，并记录页面公开展示的公司邮箱或电话；没有看到就留空，绝不猜测。",
    "contactName 只填写官网明确公开的人名或部门名；email、phone 和 contactPage 必须来自实际访问的同一官方域名页面。",
    "完成第 8 次浏览器调用后不要再扩大搜索范围，立即整理已有证据；最迟在第 10 次浏览器调用前结束并输出 JSON。只返回已经访问并确认官方 HTTPS 网站的公司，无法确认的不要凑数。",
    `最多返回 ${count} 家公司。`,
    `依次核实最多 ${count} 家不同公司；确认第一家后继续寻找下一家，直到达到数量、候选耗尽或浏览器调用上限。`,
    "同一公司或同一官网域名只返回一次。若实际只能确认较少公司，返回真实数量，不得编造。",
    `产品/关键词：${query.productKeywords || "未指定"}`,
    `国家/地区：${query.countries || "未指定"}`,
    `行业/场景：${query.industry || "未指定"}`,
    `客户类型：${query.customerType || "未指定"}`,
    `获客目标：${query.goal || "未指定"}`,
    `排除：${query.excludeKeywords || "无"}`,
    "最终只输出一个 JSON 对象，不要解释、不要 Markdown：",
    '{"companies":[{"company":"公司正式名称","officialWebsite":"实际访问的官方 HTTPS 页面","country":"国家","business":"主营业务","description":"为什么符合目标","contactName":"官网公开的人名或部门，没有则空字符串","email":"官网公开邮箱，没有则空字符串","phone":"官网公开电话，没有则空字符串","contactPage":"实际看到该联系方式的同域 HTTPS 页面，没有则空字符串"}]}'
  ].join("\n");
}

export async function localCodexGenerateLeads(
  user: SessionUser,
  query: LeadQuery,
  timeoutSeconds = LOCAL_CODEX_LEAD_TIMEOUT_SECONDS
): Promise<{ records: RawLead[]; runnerName: string; requestCount: number }> {
  const task = await runLocalCodexTask(
    user,
    localCodexLeadPrompt(query),
    timeoutSeconds
  );
  return {
    records: localCodexLeadRecordsFromText(task.resultText, query),
    runnerName: task.runnerName,
    requestCount: 1
  };
}

export function localCodexLeadRecordsFromText(
  content: string,
  query: LeadQuery
): RawLead[] {
  const firstCountry = query.countries.split(/,|，/u)[0]?.trim() || "未知";
  const targetCount = Math.min(Math.max(1, query.limit), LOCAL_CODEX_LEAD_LIMIT);
  const records: RawLead[] = [];
  const parsed = parseLocalCodexJsonObject(content);
  const companies = Array.isArray(parsed.companies)
    ? parsed.companies
    : [];
  for (const raw of companies) {
      if (records.length >= targetCount) break;
      const item = raw && typeof raw === "object"
        ? raw as Record<string, unknown>
        : {};
      const company = String(item.company || "").trim().slice(0, 240);
      const officialWebsite = safePublicHttpsUrl(
        item.officialWebsite || item.website
      );
      if (!company || !officialWebsite) continue;
      const officialHostname = new URL(officialWebsite).hostname
        .toLocaleLowerCase("en-US");
      const duplicate = records.some((record) =>
        record.company.toLocaleLowerCase("en-US")
          === company.toLocaleLowerCase("en-US")
        || new URL(record.officialWebsite || officialWebsite).hostname
          .toLocaleLowerCase("en-US") === officialHostname
      );
      if (duplicate) continue;
      const description = String(item.description || "")
        .trim()
        .slice(0, 1000);
      const email = normalizedPublicEmail(item.email || item.contactEmail);
      const phone = normalizedPublicPhone(item.phone || item.contactPhone);
      const rawContactPage = safePublicHttpsUrl(item.contactPage || item.contactUrl);
      const contactPage = rawContactPage && sameOfficialHostname(officialWebsite, rawContactPage)
        ? rawContactPage
        : "";
      const contactInfo = [email, phone].filter(Boolean).join(" · ").slice(0, 255);
      const contactName = contactInfo
        ? String(item.contactName || "").trim().slice(0, 160)
        : "";
      const matchedFields = ["company", "officialWebsite", "country", "business"];
      if (contactName) matchedFields.push("contact");
      if (contactInfo) matchedFields.push("contactInfo");
      records.push({
        company,
        officialWebsite,
        website: officialWebsite,
        country: String(item.country || firstCountry).trim().slice(0, 120),
        business: String(item.business || query.productKeywords || "待核实业务").trim().slice(0, 500),
        contact: contactName || "待维护",
        contactInfo,
        description: description ? `${description}（本机 Codex 联网核验）` : "本机 Codex 联网核验候选。",
        confidence: 66,
        sourceUrl: contactInfo ? contactPage || officialWebsite : officialWebsite,
        recordType: contactInfo ? "contact_evidence" : "assisted_suggestion",
        evidenceSummary: contactInfo
          ? "本机 Codex 已访问企业官方 HTTPS 页面并记录页面公开展示的联系方式"
          : "本机 Codex 已通过独立浏览器访问企业官方 HTTPS 页面，仍需名称与域名评分确认",
        matchedFields
      });
  }
  return records;
}

export function createLocalCodexSearchProvider(config: AiModelConfig, user: SessionUser) {
  const base = new URL(config.baseUrl);
  return defineProvider({
    id: "ai_search",
    adapterVersion: LOCAL_CODEX_SEARCH_ADAPTER_VERSION,
    name: "本机 Codex 搜索",
    tier: "ai",
    category: "ai",
    requiresKey: false,
    capabilities: ["ai", "company"],
    docsUrl: "",
    keyHint: "",
    defaultBaseUrl: config.baseUrl,
    costNote: "通过已配对的本机 Codex Runner 和独立浏览器联网检索。",
    networkPolicy: {
      allowedHosts: [base.hostname.toLocaleLowerCase()],
      allowedPathPrefixes: [base.pathname || "/"],
      allowedMethods: ["POST"],
      timeoutMs: (LOCAL_CODEX_LEAD_TIMEOUT_SECONDS + 20) * 1_000,
      maxResponseBytes: 2 * 1024 * 1024
    },
    async search({ query, cursor }) {
      let cursorPage = 0;
      let cursorExclusions: string[] = [];
      if (cursor) {
        try {
          const decoded = JSON.parse(
            Buffer.from(cursor, "base64url").toString("utf8")
          ) as { version?: unknown; page?: unknown; exclusions?: unknown };
          if (decoded.version === 1
            && Number.isInteger(decoded.page)
            && Number(decoded.page) >= 0
            && Array.isArray(decoded.exclusions)) {
            cursorPage = Math.min(LOCAL_CODEX_MAX_PAGES, Number(decoded.page));
            cursorExclusions = decoded.exclusions
              .map((item) => String(item || "").trim().slice(0, 240))
              .filter(Boolean)
              .slice(0, LOCAL_CODEX_MAX_PAGES * 2);
          }
        } catch {
          cursorPage = LOCAL_CODEX_MAX_PAGES;
        }
      }
      const result = await localCodexGenerateLeads(user, {
        goal: query.goal,
        productKeywords: query.productKeywords.join(", "),
        countries: query.countries.join(", "),
        industry: query.industries.join(", "),
        customerType: query.customerTypes.join(", "),
        excludeKeywords: [
          query.excludeKeywords.join(", "),
          cursorExclusions.join(", ")
        ].filter(Boolean).join(", "),
        limit: query.limit
      });
      const nextPage = cursorPage + 1;
      const nextExclusions = [
        ...cursorExclusions,
        ...result.records.flatMap((item) => [
          item.company,
          item.officialWebsite || ""
        ])
      ].filter(Boolean);
      const nextCursor = result.records.length > 0
        && nextPage < LOCAL_CODEX_MAX_PAGES
        && query.limit > result.records.length
        ? Buffer.from(JSON.stringify({
            version: 1,
            page: nextPage,
            exclusions: nextExclusions
          }), "utf8").toString("base64url")
        : null;
      return {
        records: result.records,
        rawCount: result.records.length,
        invalidCount: 0,
        nextCursor,
        exhausted: !nextCursor,
        usage: {
          requestCount: result.requestCount,
          estimated: false,
          display: `本机 Codex · ${result.runnerName}`
        }
      };
    },
    async health() {
      return { ok: true, message: "本机 Codex Runner 备用通道已启用" };
    }
  });
}
