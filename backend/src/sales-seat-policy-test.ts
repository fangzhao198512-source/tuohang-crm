import assert from "node:assert/strict";
import {
  assertSalesSeatCapacity,
  DEFAULT_SALES_SEAT_LIMIT,
  legacyRoleForIamRoleCode,
  normalizeSalesSeatLimit,
  roleUsesSalesSeat
} from "./sales-seat-policy.js";

assert.equal(DEFAULT_SALES_SEAT_LIMIT, 1);
assert.equal(normalizeSalesSeatLimit(undefined), 1);
assert.equal(normalizeSalesSeatLimit(3), 3);
assert.equal(normalizeSalesSeatLimit(0), 1);
assert.equal(legacyRoleForIamRoleCode("company_admin"), "admin");
assert.equal(legacyRoleForIamRoleCode("sales_manager"), "manager");
assert.equal(legacyRoleForIamRoleCode("sales_rep"), "sales");
assert.equal(roleUsesSalesSeat("admin"), false, "老板管理账号不占业务员席位");
assert.equal(roleUsesSalesSeat("sales"), true);
assert.equal(roleUsesSalesSeat("manager"), true);
assert.doesNotThrow(() => assertSalesSeatCapacity(1, 1, "admin"), "老板可以亲自做业务但不占业务员席位");
assert.doesNotThrow(() => assertSalesSeatCapacity(0, 1, "sales"));
assert.throws(() => assertSalesSeatCapacity(1, 1, "sales"), /业务员席位已用满/);

console.log("sales seat policy tests passed: 1 owner + 1 sales seat");
