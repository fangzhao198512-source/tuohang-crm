import type { CrmStore } from "./store.js";

/** Uses recorded evidence only. Contact history is not a purchase-intent score. */
export function developmentEmailContext(store: CrmStore, input: {
  ownerId: string; teamId: string; entityType: "lead" | "customer"; entityId: string; recipient: string;
}) {
  const logs = store.outboundEmailLogs.filter((item) =>
    item.teamId === input.teamId && item.ownerId === input.ownerId
    && ((item.entityType === input.entityType && item.entityId === input.entityId)
      || (input.recipient.trim() && item.to.trim().toLowerCase() === input.recipient.trim().toLowerCase()))
  );
  const sent = logs.filter((item) => (item.dispatchStatus || "sent") === "sent")
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt));
  const stage = logs.some((item) => item.repliedAt) ? "replied"
    : logs.some((item) => item.bouncedAt) ? "bounced"
    : logs.some((item) => item.dispatchStatus === "uncertain" || item.dispatchStatus === "pending") ? "unconfirmed"
    : sent.length ? "contacted" : "not_contacted";
  const stageLabel = { replied: "已有回复，请人工处理", bounced: "已有退信，请先核验联系方式", unconfirmed: "发送结果待核实，请勿重复触达", contacted: "已有发信记录", not_contacted: "暂无已确认发信记录" }[stage];
  const audit = store.logs.filter((item) => item.ownerId === input.ownerId && item.teamId === input.teamId
    && item.action === "ai_background_research"
    && item.meta?.entityType === input.entityType && item.meta?.entityId === input.entityId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  // Legacy audits contain sources only; never invent the missing fact snapshot.
  const sources = Array.isArray(audit?.meta?.sources) ? audit.meta.sources.flatMap((value: unknown) => {
    if (!value || typeof value !== "object") return [];
    const source = value as Record<string, unknown>;
    if (typeof source.url !== "string" || !/^https?:\/\//iu.test(source.url)) return [];
    return [{ title: typeof source.title === "string" ? source.title.slice(0, 300) : "", url: source.url.slice(0, 2048) }];
  }).slice(0, 6) : [];
  const facts = sources.length && Array.isArray(audit?.meta?.facts) ? audit.meta.facts.flatMap((value: unknown) => {
    if (!value || typeof value !== "object") return [];
    const fact = value as Record<string, unknown>;
    return typeof fact.label === "string" && typeof fact.value === "string"
      ? [{ label: fact.label.slice(0, 60), value: fact.value.slice(0, 500) }] : [];
  }).slice(0, 10) : [];
  return {
    stage, stageLabel, sentCount: sent.length,
    previousSubjects: sent.map((item) => item.subject).slice(0, 3),
    research: { auditId: audit?.id || "", checkedAt: audit?.createdAt || "", sources, facts },
    warning: facts.length ? "已加载背调事实快照，请核对来源和时效；不要把机会判断写成采购事实"
      : sources.length ? "历史背调仅有来源摘要，没有事实快照；写信仅使用已核实的 CRM 和产品事实" : "暂无可复用的背调来源；个性化写信前请先核验客户背景"
  };
}

export function assertDevelopmentEmailDraftStage(context: ReturnType<typeof developmentEmailContext>, scenario: string) {
  if (["replied", "bounced", "unconfirmed"].includes(context.stage)) throw new Error(context.stageLabel);
  if (context.stage === "contacted" && scenario === "first_touch") throw new Error("已有发信记录，请选择合适的联系场景并核对停发规则，不能重复生成首次触达");
}
