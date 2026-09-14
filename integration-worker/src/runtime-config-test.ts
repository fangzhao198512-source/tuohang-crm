import assert from "node:assert/strict";
import {
  loadIntegrationWorkerConfig,
  redisConnectionOptions,
  validateIntegrationRedisUrl
} from "./runtime-config.js";
import { integrationMysqlDateToIso } from "./repository.js";
import { isSyntheticProxyIpv4, isSyntheticProxyIpv6 } from "./network-policy.js";

const disabled = loadIntegrationWorkerConfig({});
assert.equal(disabled.enabled, false);
assert.equal(disabled.host, "127.0.0.1");

const enabled = loadIntegrationWorkerConfig({
  INTEGRATION_ENABLED: "true",
  INTEGRATION_WORKER_ENABLED: "true",
  DATABASE_URL: "mysql://crm:secret@127.0.0.1:3306/goodjob",
  REDIS_URL: "rediss://worker:secret@redis.internal:6380/2",
  INTEGRATION_CREDENTIAL_KEY: "integration-test-key-with-at-least-32-characters"
});
assert.equal(enabled.enabled, true);
assert.equal(enabled.workerEnabled, true);
assert.equal(enabled.credentialKeyConfigured, true);
assert.equal(enabled.queueName, "goodjob-integration-tool-calls");
assert.equal(enabled.controlQueueName, "goodjob-integration-control");
assert.equal(enabled.eventQueueName, "goodjob-integration-events");

const redis = redisConnectionOptions(enabled.redisUrl);
assert.equal(redis.host, "redis.internal");
assert.equal(redis.port, 6380);
assert.equal(redis.db, 2);
assert.ok(redis.tls);

assert.throws(() => loadIntegrationWorkerConfig({ INTEGRATION_ENABLED: "true" }), /WORKER_ENABLED/u);
assert.throws(() => loadIntegrationWorkerConfig({
  INTEGRATION_ENABLED: "true",
  INTEGRATION_WORKER_ENABLED: "true",
  DATABASE_URL: "sqlite:///tmp/crm.db",
  REDIS_URL: "redis://127.0.0.1:6379/0",
  INTEGRATION_CREDENTIAL_KEY: "integration-test-key-with-at-least-32-characters"
}), /MySQL/u);
assert.throws(() => loadIntegrationWorkerConfig({
  INTEGRATION_ENABLED: "true",
  INTEGRATION_WORKER_ENABLED: "true",
  DATABASE_URL: "mysql://crm:secret@127.0.0.1:3306/goodjob",
  REDIS_URL: "redis://127.0.0.1:6379/0",
  INTEGRATION_CREDENTIAL_KEY: "short"
}), /32/u);
assert.throws(() => validateIntegrationRedisUrl("https://redis.internal"), /redis/u);
assert.throws(() => validateIntegrationRedisUrl("redis://127.0.0.1/1/2"), /路径/u);
assert.equal(
  integrationMysqlDateToIso(new Date(2026, 8, 8, 16, 34, 45, 123)),
  "2026-09-08T16:34:45.123Z"
);
assert.equal(isSyntheticProxyIpv4("198.18.5.122"), true);
assert.equal(isSyntheticProxyIpv4("198.19.255.254"), true);
assert.equal(isSyntheticProxyIpv4("192.168.1.1"), false);
assert.equal(isSyntheticProxyIpv6("fd7a:746f:6c69:6e65:66::581"), true);
assert.equal(isSyntheticProxyIpv6("fd00::1"), false);
assert.equal(loadIntegrationWorkerConfig({
  NODE_ENV: "production",
  INTEGRATION_ENABLED: "true",
  INTEGRATION_WORKER_ENABLED: "true",
  DATABASE_URL: "mysql://crm:secret@127.0.0.1:3306/goodjob",
  REDIS_URL: "redis://127.0.0.1:6379/0",
  INTEGRATION_CREDENTIAL_KEY: "integration-test-key-with-at-least-32-characters",
  INTEGRATION_OAUTH_CALLBACK_BASE_URL: "http://127.0.0.1:4192"
}).webhookBaseUrl, "http://127.0.0.1:4192");
assert.throws(() => loadIntegrationWorkerConfig({
  NODE_ENV: "production",
  INTEGRATION_ENABLED: "true",
  INTEGRATION_WORKER_ENABLED: "true",
  DATABASE_URL: "mysql://crm:secret@127.0.0.1:3306/goodjob",
  REDIS_URL: "redis://127.0.0.1:6379/0",
  INTEGRATION_CREDENTIAL_KEY: "integration-test-key-with-at-least-32-characters",
  INTEGRATION_WEBHOOK_BASE_URL: "http://crm.example.test"
}), /HTTPS/u);

console.log(JSON.stringify({
  ok: true,
  disabledByDefault: true,
  mysqlRequired: true,
  redisRequired: true,
  credentialKeyRequired: true,
  loopbackOnly: enabled.host === "127.0.0.1"
}, null, 2));
