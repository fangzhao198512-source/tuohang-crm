import assert from "node:assert/strict";
import { reviewOutreachContent } from "./outreach-content-review.js";
import { agentApiOperationContract, assertAgentOperationInput } from "./agent-api-contracts.js";
import { classifyAgentApiRequest } from "./agent-api-policy.js";
const reviewPath = "/api/development-email/review";
assert.equal(classifyAgentApiRequest("POST", reviewPath), "read");
const contract = agentApiOperationContract("POST", reviewPath, undefined, "read");
assert.equal(contract.executable, true);
assert.equal(contract.authorizationPolicy, "read_only");
const valid = { to: "buyer@example.com", subject: "Equipment selection", body: "Could you share the required capacity for your project?" };
assertAgentOperationInput(contract, { entityType: "lead", entityId: "l1", ...valid });
assert.equal(reviewOutreachContent(valid).canSend, true);
for (const placeholder of ["[Company name]", "[Products and services]", "{{recipient}}", "<company>"]) {
  assert.equal(reviewOutreachContent({ ...valid, body: `Hello ${placeholder}, could you share your needs?` }).canSend, false);
}
assert.equal(reviewOutreachContent({ ...valid, subject: "Hello\r\nBcc: other@example.com" }).canSend, false);
assert.equal(reviewOutreachContent({ ...valid, to: "bad" }).canSend, false);
const claims = reviewOutreachContent({ ...valid, body: "Our ISO 9001 certified equipment is the best price. Could you share your capacity?" });
assert.equal(claims.canSend, true, "A claim requires human review, not an invented fact verdict");
assert.ok(claims.issues.some((item) => item.code === "claims"));
assert.equal(reviewOutreachContent({ ...valid, body: "We supply [industrial fans] and can send the specifications if you reply." }).canSend, true);
console.log("outreach content review: passed");
