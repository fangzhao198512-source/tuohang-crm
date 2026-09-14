import { app } from "./server.js";
import { createOpenApiDocument } from "./swagger.js";
import { agentApiOperationContract } from "./agent-api-contracts.js";
import { classifyAgentApiRequest, deniedAgentApiReason } from "./agent-api-policy.js";

const document = createOpenApiDocument(app) as {
  paths?: Record<string, Record<string, {
    requestBody?: { content?: Record<string, { schema?: unknown }> };
  }>>;
};

const missing: string[] = [];
for (const [path, operations] of Object.entries(document.paths || {})) {
  if (deniedAgentApiReason(path)) continue;
  for (const method of ["get", "post", "put", "patch", "delete"] as const) {
    const operation = operations[method];
    if (!operation) continue;
    const risk = classifyAgentApiRequest(method, path);
    const schema = operation.requestBody?.content?.["application/json"]?.schema;
    const contract = agentApiOperationContract(method, path, schema, risk === "draft" ? "read" : risk);
    if (!contract.executable) missing.push(`${method.toUpperCase()} ${path}`);
  }
}

if (missing.length) {
  console.error(JSON.stringify({ ok: false, missing }, null, 2));
  process.exitCode = 1;
} else {
  console.log(JSON.stringify({ ok: true, missing: [] }, null, 2));
}
