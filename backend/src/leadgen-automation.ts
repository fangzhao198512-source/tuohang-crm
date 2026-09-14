import {
  activateProspectCampaign,
  createProspectCampaign,
  prospectCampaignEtag,
  prospectCampaignSnapshotHash,
  transitionProspectCampaign
} from "./prospect-campaigns.js";
import { createProspectRun } from "./prospect-runs.js";
import {
  createProspectSchedule,
  prospectScheduleEtag,
  transitionProspectSchedule
} from "./prospect-schedules.js";
import {
  approveProspectStrategy,
  prospectStrategyEtag,
  updateProspectStrategy
} from "./prospect-strategies.js";
import type { CrmStore } from "./store.js";
import type {
  ProspectCampaign,
  ProspectCampaignVersionSnapshot,
  ProspectScheduleFrequency,
  ProspectStrategy,
  SessionUser
} from "./types.js";

type CatalogProduct = Record<string, any>;

const terminalRunStatuses = new Set([
  "succeeded",
  "succeeded_empty",
  "partial_success",
  "failed",
  "cancelled"
]);

export function leadgenAutomationMarker(productId: string) {
  return `[TUOHANG-AUTO:${productId}]`;
}

function productMarkets(product: CatalogProduct) {
  const values = Array.isArray(product.target_markets) && product.target_markets.length
    ? product.target_markets
    : Array.isArray(product.priority_countries)
      ? product.priority_countries
      : [];
  return [...new Set(values.map((item: unknown) => String(item || "").trim()).filter(Boolean))];
}

function productSnapshot(product: CatalogProduct): ProspectCampaignVersionSnapshot {
  const products = [...new Set([
    String(product.display_name || "").trim(),
    String(product.brand || "").trim(),
    ...(Array.isArray(product.keywords) ? product.keywords : [])
  ].map((item) => String(item || "").trim()).filter(Boolean))];
  const roles = [...new Set((Array.isArray(product.target_roles) ? product.target_roles : [])
    .map((item: unknown) => String(item || "").trim()).filter(Boolean))];
  const description = String(product.description || "").trim();
  return {
    goal: `为 ${String(product.company_name || product.brand || "本公司").trim()} 的 ${String(product.display_name || "产品").trim()} 搜索并开发真实海外采购客户`,
    products,
    markets: productMarkets(product),
    customerTypes: roles,
    applicationScenarios: description ? [description] : roles,
    icpRules: ["企业身份和官网证据可核验", "联系方式具有公开来源证据", "与本产品存在采购或应用匹配"],
    exclusionRules: ["已退订、已拒绝、已回复或禁止联系的企业不得再次自动外发", "跨产品按企业、域名、邮箱和电话去重"],
    sourceProviderIds: ["ai_search"]
  };
}

function campaignsForProduct(store: CrmStore, user: SessionUser, productId: string) {
  const marker = leadgenAutomationMarker(productId);
  return store.prospectCampaigns
    .filter((item) => item.teamId === user.teamId && item.ownerId === user.id && item.name.startsWith(marker))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

async function pauseCampaign(store: CrmStore, user: SessionUser, campaign: ProspectCampaign, reason: string) {
  for (const schedule of store.prospectSchedules.filter((item) =>
    item.teamId === campaign.teamId
    && item.ownerId === campaign.ownerId
    && item.campaignId === campaign.id
    && item.status === "active"
  )) {
    await transitionProspectSchedule({
      store,
      user,
      scheduleId: schedule.id,
      ifMatch: prospectScheduleEtag(schedule),
      action: "pause"
    });
  }
  if (campaign.status === "active") {
    await transitionProspectCampaign({
      store,
      user,
      campaignId: campaign.id,
      ifMatch: prospectCampaignEtag(campaign),
      targetStatus: "paused",
      reason,
      requestId: `leadgen:${campaign.id}:pause:${campaign.revision}`
    });
  }
}

function currentStrategy(store: CrmStore, campaign: ProspectCampaign) {
  return store.prospectStrategies
    .filter((item) => item.teamId === campaign.teamId
      && item.ownerId === campaign.ownerId
      && item.campaignId === campaign.id
      && item.campaignVersion === campaign.currentVersion
      && item.status !== "disabled")
    .sort((left, right) => Number(right.status === "approved") - Number(left.status === "approved")
      || right.updatedAt.localeCompare(left.updatedAt))[0];
}

async function readyStrategy(store: CrmStore, user: SessionUser, campaign: ProspectCampaign, product: CatalogProduct) {
  let strategy = currentStrategy(store, campaign);
  if (!strategy) throw new Error("自动获客项目没有当前版本搜索策略");
  if (strategy.status === "draft") {
    const resultLimit = Math.max(1, Math.min(5, Number(product.max_new_reach_per_cycle || 5)));
    const updated = await updateProspectStrategy({
      store,
      user,
      strategyId: strategy.id,
      ifMatch: prospectStrategyEtag(strategy),
      body: {
        name: `${String(product.display_name || product.product_id).slice(0, 100)} · 本地 Codex 搜索`,
        query: {
          keywordMode: "campaign_products",
          positiveKeywords: [],
          synonyms: [],
          industryTerms: Array.isArray(product.keywords) ? product.keywords.slice(0, 30) : [],
          purchaseScenarioTerms: String(product.description || "").trim() ? [String(product.description).trim().slice(0, 200)] : [],
          countryMode: "campaign_markets",
          countries: [],
          languages: [],
          customerTypeMode: "campaign_customer_types",
          customerTypes: [],
          exclusionKeywords: [],
          exclusionDomains: [],
          timeWindow: { mode: "all", from: "", to: "" }
        },
        providerPlan: [{
          providerId: "ai_search",
          priority: 1,
          pageLimit: 1,
          resultLimit,
          budgetLimit: null,
          currency: ""
        }],
        reason: "由产品自动开发配置生成；使用客户本人配对的本地 Codex"
      },
      requestId: `leadgen:${product.product_id}:strategy:update`
    });
    const approved = await approveProspectStrategy({
      store,
      user,
      strategyId: updated.strategy.id,
      ifMatch: prospectStrategyEtag(updated.strategy),
      reason: "客户在产品配置页明确启用自动开发并确认搜索范围",
      requestId: `leadgen:${product.product_id}:strategy:approve`
    });
    strategy = approved.strategy as ProspectStrategy;
  }
  return strategy;
}

export async function pauseLeadgenProductAutomation(input: {
  store: CrmStore;
  user: SessionUser;
  productId: string;
}) {
  const campaigns = campaignsForProduct(input.store, input.user, input.productId);
  for (const campaign of campaigns) {
    await pauseCampaign(input.store, input.user, campaign, "产品配置已暂停自动开发");
  }
  return { paused: true, campaignIds: campaigns.map((item) => item.id) };
}

export async function ensureLeadgenProductAutomation(input: {
  store: CrmStore;
  user: SessionUser;
  product: CatalogProduct;
  launchNow?: boolean;
  onRunCreated?: () => void | Promise<void>;
}) {
  if (input.product.status !== "active") {
    return pauseLeadgenProductAutomation({
      store: input.store,
      user: input.user,
      productId: String(input.product.product_id)
    });
  }
  const snapshot = productSnapshot(input.product);
  const contentHash = prospectCampaignSnapshotHash(snapshot);
  const candidates = campaignsForProduct(input.store, input.user, String(input.product.product_id));
  let campaign = candidates.find((item) => input.store.prospectCampaignVersions.some((version) =>
    version.teamId === item.teamId
    && version.campaignId === item.id
    && version.version === item.currentVersion
    && version.contentHash === contentHash
  ));
  for (const stale of candidates.filter((item) => item.id !== campaign?.id && item.status === "active")) {
    await pauseCampaign(input.store, input.user, stale, "产品配置已更新，停止旧版本自动开发");
  }
  let created = false;
  if (!campaign) {
    const result = await createProspectCampaign({
      store: input.store,
      user: input.user,
      body: {
        name: `${leadgenAutomationMarker(String(input.product.product_id))} ${String(input.product.display_name || "自动获客").slice(0, 100)}`,
        snapshot
      },
      requestId: `leadgen:${input.product.product_id}:campaign:${contentHash.slice(0, 16)}`
    });
    campaign = input.store.prospectCampaigns.find((item) => item.id === result.campaign.id)!;
    created = true;
  }
  const strategy = await readyStrategy(input.store, input.user, campaign, input.product);
  if (campaign.status === "draft" || campaign.status === "paused") {
    await activateProspectCampaign({
      store: input.store,
      user: input.user,
      campaignId: campaign.id,
      ifMatch: prospectCampaignEtag(campaign),
      requestId: `leadgen:${input.product.product_id}:campaign:activate:${campaign.revision}`
    });
  }
  const frequency = (["hourly", "daily", "weekly"].includes(String(input.product.schedule_frequency))
    ? input.product.schedule_frequency
    : "hourly") as ProspectScheduleFrequency;
  let schedule = input.store.prospectSchedules.find((item) =>
    item.teamId === input.user.teamId
    && item.ownerId === input.user.id
    && item.campaignId === campaign!.id
    && item.campaignVersion === campaign!.currentVersion
    && item.frequency === frequency
  );
  for (const stale of input.store.prospectSchedules.filter((item) =>
    item.teamId === input.user.teamId
    && item.ownerId === input.user.id
    && item.campaignId === campaign!.id
    && item.status === "active"
    && item.id !== schedule?.id
  )) {
    await transitionProspectSchedule({
      store: input.store,
      user: input.user,
      scheduleId: stale.id,
      ifMatch: prospectScheduleEtag(stale),
      action: "pause"
    });
  }
  if (!schedule) {
    const result = await createProspectSchedule({
      store: input.store,
      user: input.user,
      strategyId: strategy.id,
      ifMatch: prospectStrategyEtag(strategy),
      body: { frequency, timezone: "Asia/Shanghai", recurringCostApproved: false }
    });
    schedule = input.store.prospectSchedules.find((item) => item.id === result.schedule.id)!;
  } else if (schedule.status === "paused") {
    await transitionProspectSchedule({
      store: input.store,
      user: input.user,
      scheduleId: schedule.id,
      ifMatch: prospectScheduleEtag(schedule),
      action: "resume"
    });
  }
  let run = input.store.prospectSearchRuns
    .filter((item) => item.teamId === input.user.teamId && item.ownerId === input.user.id && item.campaignId === campaign!.id)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
  if ((input.launchNow || created) && (!run || terminalRunStatuses.has(run.status))) {
    const result = await createProspectRun({
      store: input.store,
      user: input.user,
      strategyId: strategy.id,
      ifMatch: prospectStrategyEtag(strategy),
      idempotencyKey: `leadgen:${input.product.product_id}:${campaign.id}:initial`,
      body: { reason: "客户启用产品自动开发后的首轮正式搜索" },
      requestId: `leadgen:${input.product.product_id}:run:initial`
    });
    run = input.store.prospectSearchRuns.find((item) => item.id === result.run.id)!;
    await input.onRunCreated?.();
  }
  return {
    created,
    campaignId: campaign.id,
    campaignVersion: campaign.currentVersion,
    strategyId: strategy.id,
    scheduleId: schedule.id,
    scheduleFrequency: schedule.frequency,
    nextRunAt: schedule.nextRunAt,
    runId: run?.id || "",
    runStatus: run?.status || "not_started"
  };
}

export function leadgenAutomationRuntime(store: CrmStore, user: SessionUser, products: CatalogProduct[]) {
  const productCycles: Record<string, Record<string, unknown>> = {};
  let latest: Record<string, unknown> | null = null;
  for (const product of products) {
    const productId = String(product.product_id || "");
    if (!productId) continue;
    const campaign = campaignsForProduct(store, user, productId)[0];
    if (!campaign) continue;
    const schedule = store.prospectSchedules
      .filter((item) => item.teamId === user.teamId && item.ownerId === user.id && item.campaignId === campaign.id)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
    const run = store.prospectSearchRuns
      .filter((item) => item.teamId === user.teamId && item.ownerId === user.id && item.campaignId === campaign.id)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
    const processing = run ? (store.prospectCandidateProcessingStates || []).filter((item) =>
      item.teamId === user.teamId && item.ownerId === user.id && item.runId === run.id
    ) : [];
    const candidateIds = [...new Set(processing.map((item) => item.candidateId).filter(Boolean))] as string[];
    const touchpoints = store.prospectTouchpoints.filter((item) =>
      item.teamId === user.teamId
      && item.ownerId === user.id
      && item.direction === "outbound"
      && candidateIds.includes(item.prospectCandidateId)
    );
    const replyCompanies = new Set(store.prospectTouchpoints
      .filter((item) => item.teamId === user.teamId
        && item.ownerId === user.id
        && item.direction === "inbound"
        && candidateIds.includes(item.prospectCandidateId))
      .map((item) => item.tenantProspectId || item.prospectCandidateId));
    const blockers = [
      schedule?.lastFailureReason || "",
      run?.status === "failed" ? "最近一次正式搜索失败，请查看来源诊断" : ""
    ].filter(Boolean);
    const cycle = {
      product_id: productId,
      campaign_id: campaign.id,
      campaign_version: campaign.currentVersion,
      strategy_id: schedule?.strategyId || run?.strategyId || "",
      schedule_id: schedule?.id || "",
      schedule_status: schedule?.status || "missing",
      schedule_frequency: schedule?.frequency || "",
      next_run_at: schedule?.nextRunAt || null,
      run_id: run?.id || "",
      run_status: run?.status || "not_started",
      completed_at: run && terminalRunStatuses.has(run.status) ? run.updatedAt : null,
      candidate_count: candidateIds.length,
      new_reached: touchpoints.length,
      whatsapp_sent: touchpoints.filter((item) => item.channel === "whatsapp").length,
      email_sent: touchpoints.filter((item) => item.channel === "email").length,
      reply_companies: replyCompanies.size,
      blockers,
      next_action: run && !terminalRunStatuses.has(run.status)
        ? "正式搜索正在后台执行；完成后只会处理通过可联系门禁的真实联系方式。"
        : "等待下次计划执行；客户回复后自动外发会停止并仅提醒人工接手。"
    };
    productCycles[productId] = cycle;
    if (!latest || String(cycle.completed_at || "") > String(latest.completed_at || "")) latest = cycle;
  }
  return {
    last_run_ts: latest?.completed_at || null,
    last_run_status: latest?.run_status || null,
    next_product_id: products.find((item) => item.status === "active")?.product_id || null,
    last_cycle: latest,
    product_cycles: productCycles
  };
}
