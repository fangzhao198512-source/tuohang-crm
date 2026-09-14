import assert from "node:assert/strict";
import { publicUser } from "./auth.js";
import { ensureLeadgenProductAutomation, leadgenAutomationMarker, leadgenAutomationRuntime, pauseLeadgenProductAutomation } from "./leadgen-automation.js";
import { getStore } from "./store.js";
import type { User } from "./types.js";

const store = getStore();
const original = {
  users: [...store.users], ai: [...store.aiModelConfigs], campaigns: [...store.prospectCampaigns], versions: [...store.prospectCampaignVersions], campaignEvents: [...store.prospectCampaignEvents],
  strategies: [...store.prospectStrategies], strategyEvents: [...store.prospectStrategyEvents], schedules: [...store.prospectSchedules], runs: [...store.prospectSearchRuns], shards: [...store.prospectRunShards], runEvents: [...store.prospectRunEvents],
  jobs: [...store.agentJobs], aliases: [...store.agentJobIdempotencyAliases], parents: [...store.prospectRunQueueParentBindings], children: [...store.prospectRunQueueChildBindings], sourcePositions: [...store.prospectStrategySourcePositions],
  persist: store.persist, persistMutation: store.persistMutation, persistCampaign: store.persistProspectCampaignMutation, persistExecution: store.persistProspectExecutionMutation
};
const owner: User = { id: "leadgen_auto_owner", name: "Automation Owner", email: "leadgen-auto@example.test", password: "test-only", role: "admin", teamId: "leadgen_auto_team", avatar: "AO", status: "active", authVersion: 1 };
const product = {
  product_id: "industrial_fan", status: "active", company_name: "Fixture Manufacturer", display_name: "Industrial Fan", brand: "Fixture", website: "https://fixture.example.test",
  description: "Industrial ventilation projects", keywords: ["industrial fan", "blower"], target_roles: ["Purchaser"], target_markets: ["Germany"], max_new_reach_per_cycle: 3, schedule_frequency: "hourly",
  email_auto_first_message: true, email_subject: "Potential cooperation", email_first_message: "Hello, could you introduce your purchasing department?", whatsapp_auto_first_message: false
};

try {
  store.users.push(owner);
  store.aiModelConfigs.push({
    id: "ai_leadgen_auto", provider: "local-codex", protocol: "openai-compatible", name: "Local Codex", baseUrl: "https://local-codex.invalid/v1", model: "codex-cli", apiKey: "", enabled: true, temperature: 0.1,
    useLeadFinder: true, useWebsiteParse: true, useScoring: true, useEmailDraft: true, useExam: true, lastTestStatus: "passed", webSearchStatus: "passed", localRunnerFallback: true,
    ownerId: owner.id, teamId: owner.teamId, updatedAt: new Date().toISOString()
  });
  store.persist = async () => undefined;
  store.persistMutation = undefined;
  store.persistProspectCampaignMutation = undefined;
  store.persistProspectExecutionMutation = undefined;

  const result = await ensureLeadgenProductAutomation({ store, user: publicUser(owner), product, launchNow: true });
  assert.match(result.campaignId, /^pc_/u);
  assert.match(result.strategyId, /^ps_/u);
  assert.match(result.scheduleId, /^psc_/u);
  assert.match(result.runId, /^pr_/u);
  assert.equal(result.scheduleFrequency, "hourly");
  assert.equal(store.prospectCampaigns.find((item) => item.id === result.campaignId)?.status, "active");
  assert.equal(store.prospectSchedules.find((item) => item.id === result.scheduleId)?.status, "active");
  assert.ok(store.prospectCampaigns.find((item) => item.id === result.campaignId)?.name.startsWith(leadgenAutomationMarker(product.product_id)));

  const replay = await ensureLeadgenProductAutomation({ store, user: publicUser(owner), product, launchNow: true });
  assert.equal(replay.campaignId, result.campaignId);
  assert.equal(replay.runId, result.runId);
  assert.equal(store.prospectCampaigns.filter((item) => item.teamId === owner.teamId).length, 1);

  const runtime = leadgenAutomationRuntime(store, publicUser(owner), [product]);
  assert.equal(runtime.product_cycles[product.product_id]?.campaign_id, result.campaignId);
  assert.equal(runtime.product_cycles[product.product_id]?.schedule_id, result.scheduleId);
  assert.equal(runtime.product_cycles[product.product_id]?.run_id, result.runId);

  await pauseLeadgenProductAutomation({ store, user: publicUser(owner), productId: product.product_id });
  assert.equal(store.prospectCampaigns.find((item) => item.id === result.campaignId)?.status, "paused");
  assert.equal(store.prospectSchedules.find((item) => item.id === result.scheduleId)?.status, "paused");
  console.log("PASS: product enable creates one formal campaign, approved strategy, hourly schedule and first run; pause is propagated.");
} finally {
  store.users.splice(0, store.users.length, ...original.users); store.aiModelConfigs.splice(0, store.aiModelConfigs.length, ...original.ai); store.prospectCampaigns.splice(0, store.prospectCampaigns.length, ...original.campaigns);
  store.prospectCampaignVersions.splice(0, store.prospectCampaignVersions.length, ...original.versions); store.prospectCampaignEvents.splice(0, store.prospectCampaignEvents.length, ...original.campaignEvents);
  store.prospectStrategies.splice(0, store.prospectStrategies.length, ...original.strategies); store.prospectStrategyEvents.splice(0, store.prospectStrategyEvents.length, ...original.strategyEvents);
  store.prospectSchedules.splice(0, store.prospectSchedules.length, ...original.schedules); store.prospectSearchRuns.splice(0, store.prospectSearchRuns.length, ...original.runs); store.prospectRunShards.splice(0, store.prospectRunShards.length, ...original.shards);
  store.prospectRunEvents.splice(0, store.prospectRunEvents.length, ...original.runEvents); store.agentJobs.splice(0, store.agentJobs.length, ...original.jobs); store.agentJobIdempotencyAliases.splice(0, store.agentJobIdempotencyAliases.length, ...original.aliases);
  store.prospectRunQueueParentBindings.splice(0, store.prospectRunQueueParentBindings.length, ...original.parents); store.prospectRunQueueChildBindings.splice(0, store.prospectRunQueueChildBindings.length, ...original.children);
  store.prospectStrategySourcePositions.splice(0, store.prospectStrategySourcePositions.length, ...original.sourcePositions); store.persist = original.persist; store.persistMutation = original.persistMutation;
  store.persistProspectCampaignMutation = original.persistCampaign; store.persistProspectExecutionMutation = original.persistExecution;
}
