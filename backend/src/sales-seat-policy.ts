export const DEFAULT_SALES_SEAT_LIMIT = 1;

export function normalizeSalesSeatLimit(value: unknown, fallback = DEFAULT_SALES_SEAT_LIMIT) {
  const limit = Number(value);
  return Number.isInteger(limit) && limit >= 1 && limit <= 100 ? limit : fallback;
}

export function roleUsesSalesSeat(role: string) {
  return role === "sales" || role === "manager";
}

export function legacyRoleForIamRoleCode(code: string): "sales" | "manager" | "admin" {
  if (["admin", "company_admin", "legacy_admin"].includes(code)) return "admin";
  if (["manager", "sales_manager", "legacy_manager"].includes(code)) return "manager";
  return "sales";
}

export function assertSalesSeatCapacity(activeSalesSeats: number, salesSeatLimit: number, requestedRole: string) {
  if (!roleUsesSalesSeat(requestedRole) || activeSalesSeats < salesSeatLimit) return;
  throw Object.assign(
    new Error(`当前授权包含 1 个老板管理账号和 ${salesSeatLimit} 个业务员席位；业务员席位已用满，请联系授权管理员增加额度`),
    { status: 409, code: "SALES_SEAT_LIMIT_REACHED" }
  );
}
