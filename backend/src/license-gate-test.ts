import assert from "node:assert/strict";
import { requiresPaidRequest } from "./license-gate.js";
import { requireLicense, licenseRequired } from "@goodjob/integration-connector-sdk";
import { LocalRunnerService } from "./integrations/local-runner-service.js";

assert.equal(requiresPaidRequest("POST", "/api/auth/login"), false);
assert.equal(requiresPaidRequest("POST", "/api/license/activate"), false);
assert.equal(requiresPaidRequest("POST", "/api/license/activate/anything"), true);
assert.equal(requiresPaidRequest("POST", "/api/import-export/customers/export"), false);
assert.equal(requiresPaidRequest("POST", "/api/customs-documents/export"), false);
assert.equal(requiresPaidRequest("POST", "/api/trade-documents/document-id/export-xlsx"), false);
assert.equal(requiresPaidRequest("GET", "/api/customers"), false);
assert.equal(requiresPaidRequest("POST", "/api/integrations/runner-agent/heartbeat"), false);
assert.equal(requiresPaidRequest("POST", "/api/integrations/webhooks/official-provider"), false);
assert.equal(requiresPaidRequest("POST", "/api/integrations/runner-agent/tasks/id/complete"), false);
assert.equal(requiresPaidRequest("POST", "/api/integrations/runner-agent/claim"), true);
assert.equal(requiresPaidRequest("POST", "/api/integrations/local-runner-tasks/id/cancel"), false);
assert.equal(requiresPaidRequest("POST", "/api/agent/missions/id/cancel"), false);
assert.equal(requiresPaidRequest("POST", "/api/outbound-emails/send"), true);
assert.equal(requiresPaidRequest("POST", "/api/import-export/customers/import"), true);
assert.equal(requiresPaidRequest("POST", "/api/lead-finder/start"), true);
assert.equal(requiresPaidRequest("POST", "/api/agent/chat"), true);
assert.equal(requiresPaidRequest("POST", "/api/evil/export"), true);
const previous = process.env.TUOHANG_EDITION;
const previousPath = process.env.TUOHANG_LICENSE_CONFIG;
try {
  delete process.env.TUOHANG_LICENSE_CONFIG;
  delete process.env.TUOHANG_EDITION;
  assert.equal(licenseRequired(), false);
  await requireLicense("outreach");
  process.env.TUOHANG_EDITION = "licensed";
  await assert.rejects(requireLicense("outreach"), /尚未激活/);
  let claimCalls = 0;
  const runnerService = new LocalRunnerService({
    touchRunner: async () => undefined,
    claimTask: async () => { claimCalls++; return null; },
    heartbeatTask: async () => { throw new Error("Expired tasks must not extend leases"); }
  } as any);
  await assert.rejects(runnerService.claim({ id: "fake-runner" } as any), /尚未激活/);
  await assert.rejects(runnerService.createTask({} as any, {} as any), /尚未激活/);
  assert.equal(claimCalls, 0);
  assert.equal((await runnerService.heartbeat({ id: "fake-runner" } as any, { taskId: "test-task", leaseToken: "test-lease" })).cancelRequested, true);
  process.env.TUOHANG_LICENSE_CONFIG = "this-config-must-not-exist.json";
  await assert.rejects(requireLicense("runner"), /绝对路径|无法读取/);
} finally {
  if (previous === undefined) delete process.env.TUOHANG_EDITION; else process.env.TUOHANG_EDITION = previous;
  if (previousPath === undefined) delete process.env.TUOHANG_LICENSE_CONFIG; else process.env.TUOHANG_LICENSE_CONFIG = previousPath;
}
console.log("license gate tests passed");
