import assert from "node:assert/strict";
import { app } from "./server.js";
import { getStore } from "./store.js";

const server = app.listen(0);
const address = server.address();
if (!address || typeof address === "string") throw new Error("Cannot start development email test server");
const baseUrl = `http://127.0.0.1:${address.port}`;

async function request(path: string, options: RequestInit = {}) {
  const response = await fetch(`${baseUrl}${path}`, { ...options, headers: { "content-type": "application/json", ...(options.headers || {}) } });
  return { response, json: await response.json() };
}

const store = getStore();
const config = store.aiModelConfigs.find((item) => item.ownerId === "u_sales_shirley");
const originalConfig = config ? structuredClone(config) : null;
const originalProducts = structuredClone(store.products);

try {
  const login = await request("/api/auth/login", { method: "POST", body: JSON.stringify({ email: "shirley@goodjob.com", password: "goodjob123" }) });
  assert.equal(login.response.ok, true);
  const authorization = `Bearer ${String(login.json.token || "")}`;
  const reviewBody = { entityType: "lead", entityId: "l1", to: "buyer@example.test", subject: "Equipment inquiry", body: "Hello [Company name], could you share the project requirements?" };
  const review = await request("/api/development-email/review", { method: "POST", headers: { authorization }, body: JSON.stringify(reviewBody) });
  assert.equal(review.response.status, 200);
  assert.equal(review.json.review.canSend, false);
  assert.ok(review.json.review.issues.some((item: { code: string }) => item.code === "placeholder"));
  assert.equal(typeof review.json.eligibility.allowed, "boolean");
  const missing = await request("/api/development-email/review", { method: "POST", headers: { authorization }, body: JSON.stringify({ ...reviewBody, entityId: "does-not-exist" }) });
  assert.equal(missing.response.status, 404);
  const anonymous = await request("/api/development-email/review", { method: "POST", body: JSON.stringify(reviewBody) });
  assert.equal(anonymous.response.status, 401);
  assert.ok(config);
  Object.assign(config, { baseUrl: "http://127.0.0.1:1/v1", apiKey: "configured-but-unreachable-test-key", enabled: true, useEmailDraft: true });
  store.products.push({
    id: "prod_email_fact_test", nameZh: "测试风机", nameEn: "Industrial Ventilation Fan", model: "VF-100",
    category: "Fans", unit: "pcs", price: 0, currency: "USD", hsCode: "", descriptionZh: "", descriptionEn: "",
    tags: [], manufacturerName: "Verified Factory Ltd", manufacturerWebsite: "https://factory.example",
    manufacturerLocation: "Zhejiang, China", manufacturerSummary: "OEM fan manufacturer", emailHighlights: ["custom voltage"],
    imageUrl: "", ownerId: "u_sales_shirley", teamId: config.teamId, updatedAt: new Date().toISOString()
  });

  const scenarios = ["first_touch", "daily_contact", "holiday_greeting", "new_product", "custom_goal"] as const;
  const subjects = new Set<string>();
  for (const scenario of scenarios) {
    const draft = await request("/api/development-email/draft", { method: "POST", headers: { authorization }, body: JSON.stringify({ entityType: "lead", entityId: "l1", scenario, requireAi: false }) });
    assert.equal(draft.response.ok, true, `${scenario} base template must not call the configured AI model`);
    assert.equal(draft.json.readiness.aiReady, true);
    assert.equal(draft.json.readiness.aiGenerated, false);
    assert.equal(draft.json.draft.engine, "基础模板");
    assert.ok(String(draft.json.draft.body || "").length >= 10);
    subjects.add(String(draft.json.draft.subject || ""));
  }
  assert.equal(subjects.size, scenarios.length, "each writing scenario must provide a distinct base subject");
  const productDraft = await request("/api/development-email/draft", { method: "POST", headers: { authorization }, body: JSON.stringify({ entityType: "lead", entityId: "l1", productIds: ["prod_email_fact_test"], requireAi: false }) });
  assert.equal(productDraft.response.ok, true);
  assert.equal(typeof productDraft.json.readiness.context.stageLabel, "string");
  assert.ok(Array.isArray(productDraft.json.readiness.context.research.sources));
  const originalLogs = [...store.outboundEmailLogs];
  try {
    store.outboundEmailLogs.push({ id: "stage_test", ownerId: "u_sales_shirley", teamId: config.teamId, entityType: "lead", entityId: "l1", to: productDraft.json.draft.to, subject: "Prior introduction", source: "test", messageId: "stage_test", dispatchStatus: "sent", sentAt: new Date().toISOString(), createdAt: new Date().toISOString() });
    const repeated = await request("/api/development-email/draft", { method: "POST", headers: { authorization }, body: JSON.stringify({ entityType: "lead", entityId: "l1", requireAi: false }) });
    assert.equal(repeated.response.status, 409);
    assert.equal(repeated.json.context.stage, "contacted");
    store.outboundEmailLogs.at(-1)!.repliedAt = new Date().toISOString();
    const replied = await request("/api/development-email/draft", { method: "POST", headers: { authorization }, body: JSON.stringify({ entityType: "lead", entityId: "l1", scenario: "daily_contact", requireAi: false }) });
    assert.equal(replied.response.status, 409);
    assert.match(replied.json.message, /人工处理/);
  } finally { store.outboundEmailLogs.splice(0, store.outboundEmailLogs.length, ...originalLogs); }
  assert.deepEqual(productDraft.json.draft.productIds, ["prod_email_fact_test"]);
  assert.match(productDraft.json.draft.body, /Industrial Ventilation Fan \(VF-100\) by Verified Factory Ltd — custom voltage/u);
  const explicitAi = await request("/api/development-email/draft", { method: "POST", headers: { authorization }, body: JSON.stringify({ entityType: "lead", entityId: "l1", scenario: "custom_goal", goal: "Invite the customer to a short video meeting", requireAi: true }) });
  assert.equal(explicitAi.response.status, 400, "only an explicit AI request may reach the configured model");
  console.log(JSON.stringify({ ok: true, scenarios: scenarios.length }));
} finally {
  if (config && originalConfig) Object.assign(config, originalConfig);
  store.products.splice(0, store.products.length, ...originalProducts);
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
