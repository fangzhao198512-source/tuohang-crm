import { LicenseError, licenseRequired, requireLicense } from "@goodjob/integration-connector-sdk";
import type { Request, Response, NextFunction } from "express";

// Authentication, stopping work, receipts and exports remain available after expiry.
export function requiresPaidRequest(method: string, path: string) {
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return false;
  if (path === "/api/license/activate") return false;
  if (/^\/api\/auth\/(?:login|local-session|logout|mfa\/(?:enroll|confirm|verify))$/u.test(path)) return false;
  // Keep authenticated provider callbacks/opt-outs observable; their own route signature checks still apply.
  if (/^\/api\/integrations\/webhooks\//u.test(path)) return false;
  if (/^\/api\/integrations\/runner-agent\/(?:heartbeat|tasks\/[^/]+\/(?:events(?:\/batch)?|complete))$/u.test(path)) return false;
  if (/^\/api\/(?:import-export\/customers\/export|commission\/export|customs-documents\/export|trade-documents\/[^/]+\/export(?:-xlsx)?)$/u.test(path)) return false;
  if (/^\/api\/(?:agent\/(?:runs|missions)\/[^/]+\/cancel|prospect-(?:runs|agent-jobs)\/[^/]+\/cancel|plan-tasks\/[^/]+\/cancel|integrations\/(?:local-runner-tasks\/[^/]+\/cancel|local-runners\/[^/]+\/revoke))$/u.test(path)) return false;
  return true;
}
export function licenseGate(req: Request, res: Response, next: NextFunction) {
  if (!licenseRequired() || !requiresPaidRequest(req.method, req.originalUrl.split("?")[0]!)) return next();
  void requireLicense("crm.write").then((permit) => {
    res.locals.licensePermit = permit;
    next();
  }, error => {
    res.status(error instanceof LicenseError ? error.status : 503).json({
      code: error instanceof LicenseError ? error.code : "LICENSE_CHECK_FAILED",
      message: error instanceof LicenseError ? error.message : "授权核验失败，请稍后重试"
    });
  });
}
