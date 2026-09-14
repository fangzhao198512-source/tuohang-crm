import { domainToASCII } from "node:url";
import { z } from "zod";
import type { WebsiteOpportunity } from "./types.js";

export const officialWebsiteIdentitySchema = z.object({
  requestId: z.string().trim().min(8).max(120),
  email: z.string().trim().email().max(255),
  humanConfirmed: z.literal(true)
}).strict();

export class ProspectOfficialWebsiteIdentityError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 409
  ) {
    super(message);
    this.name = "ProspectOfficialWebsiteIdentityError";
  }
}

function fail(code: string, message: string, status = 409): never {
  throw new ProspectOfficialWebsiteIdentityError(code, message, status);
}

function domain(value: string) {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)
      || url.username || url.password || url.port) {
      fail("OFFICIAL_WEBSITE_INVALID", "官网必须是无凭据、无端口的 HTTP(S) 地址", 400);
    }
    const normalized = domainToASCII(url.hostname.replace(/^www\./iu, ""))
      .toLocaleLowerCase("en-US");
    if (!normalized || !normalized.includes(".")) {
      fail("OFFICIAL_WEBSITE_INVALID", "官网域名无效", 400);
    }
    return normalized;
  } catch (error) {
    if (error instanceof ProspectOfficialWebsiteIdentityError) throw error;
    fail("OFFICIAL_WEBSITE_INVALID", "官网地址无效", 400);
  }
}

function folded(value: string) {
  return value
    .toLocaleLowerCase("en-US")
    .replace(/[ıİ]/gu, "i")
    .replace(/[şŞ]/gu, "s")
    .replace(/[ğĞ]/gu, "g")
    .replace(/[çÇ]/gu, "c")
    .replace(/[öÖ]/gu, "o")
    .replace(/[üÜ]/gu, "u")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

const genericNameTokens = new Set([
  "company", "limited", "ltd", "sti", "sanayi", "ticaret", "makina",
  "muhendislik", "gida", "insaat", "ve", "fans", "blower"
]);

function nameMatchesSite(candidate: WebsiteOpportunity, pageTitle: string, siteDomain: string) {
  const domainLabel = siteDomain.split(".")[0] || "";
  const name = folded(candidate.company);
  const title = folded(pageTitle);
  const nameTokens = name.split(" ").filter(Boolean);
  const titleTokens = new Set(title.split(" ").filter(Boolean));
  if (domainLabel.length >= 3 && nameTokens.includes(domainLabel) && !genericNameTokens.has(domainLabel)) {
    return true;
  }
  return nameTokens.some((token) =>
    token.length >= 3
    && !genericNameTokens.has(token)
    && (titleTokens.has(token) || domainLabel === token)
  );
}

function savedEmailMatchesSite(candidate: WebsiteOpportunity, email: string, siteDomain: string) {
  if (candidate.contactInfo.toLocaleLowerCase("en-US").includes(email)) return true;
  return (candidate.extractedContacts || []).some((contact) => {
    if (!new Set(["verified", "source_confirmed"]).has(contact.verificationStatus || "")) return false;
    if (!contact.emails.some((item) => item.trim().toLocaleLowerCase("en-US") === email)) return false;
    try {
      return domain(contact.evidenceUrl) === siteDomain;
    } catch {
      return false;
    }
  });
}

function probeContainsVerifiedEmail(
  probe: NonNullable<WebsiteOpportunity["websiteProbeAttempts"]>[number],
  email: string
) {
  const primary = probe.evidence?.publicContactEmail
    ?.trim().toLocaleLowerCase("en-US") || "";
  if (primary === email) return true;
  return (probe.evidence?.aiStructuredContacts || []).some((contact) =>
    contact.emails.some((item) => item.trim().toLocaleLowerCase("en-US") === email)
    && new Set(["verified", "source_confirmed"]).has(contact.verificationStatus || "")
  );
}

export function validateOfficialWebsiteIdentity(
  candidate: WebsiteOpportunity,
  requestedEmail: string
) {
  const siteDomain = domain(candidate.website);
  const email = requestedEmail.trim().toLocaleLowerCase("en-US");
  const emailDomain = domain(`https://${email.split("@")[1] || ""}`);
  if (emailDomain !== siteDomain) {
    fail(
      "OFFICIAL_WEBSITE_EMAIL_DOMAIN_MISMATCH",
      "企业邮箱域名与官网域名不一致"
    );
  }
  if (!savedEmailMatchesSite(candidate, email, siteDomain)) {
    fail("OFFICIAL_WEBSITE_EMAIL_NOT_SAVED", "该企业邮箱尚未写入候选联系方式");
  }
  if (!candidate.company.trim() || candidate.business.trim().length < 15) {
    fail("OFFICIAL_WEBSITE_BUSINESS_EVIDENCE_MISSING", "公司名称或主营业务证据不足");
  }
  const sourceEvidence = (candidate.sourceEvidence || []).find((item) => {
    try {
      return domain(item.officialWebsite || "") === siteDomain
        && domain(item.sourceUrl || "") === siteDomain
        && item.matchedFields.includes("company")
        && item.matchedFields.includes("business")
        && item.matchedFields.includes("contactInfo")
        && Boolean(item.evidenceSummary.trim());
    } catch {
      return false;
    }
  });
  if (!sourceEvidence) {
    fail("OFFICIAL_WEBSITE_SOURCE_EVIDENCE_MISSING", "缺少同域官网来源、公司与业务证据");
  }
  const probe = (candidate.websiteProbeAttempts || []).find((item) => {
    const exactSource = item.events.some((event) =>
      event.stage === "ai_extract"
      && event.status === "completed"
      && event.metrics?.exactSourceValidation === true
      && event.metrics?.generatedContacts === false
    );
    return item.status === "completed"
      && item.outcome === "evidence_found"
      && item.robotsDecision === "allowed"
      && item.httpStatus === 200
      && item.domain === siteDomain
      && probeContainsVerifiedEmail(item, email)
      && exactSource;
  });
  if (!probe) {
    fail("OFFICIAL_WEBSITE_PROBE_NOT_VERIFIED", "官网邮箱未通过受控页面原文核验");
  }
  if (!nameMatchesSite(candidate, probe.evidence?.pageTitle || "", siteDomain)) {
    fail("OFFICIAL_WEBSITE_COMPANY_NAME_MISMATCH", "公司名称与官网域名或页面标题不一致");
  }
  return {
    domain: siteDomain,
    email,
    sourceRef: probe.evidence?.sourceUrl || candidate.website,
    observedAt: probe.evidence?.observedAt || probe.completedAt,
    jurisdiction: candidate.country.trim() === "土耳其" ? "TR" : "GLOBAL",
    evidenceSummary: sourceEvidence.evidenceSummary,
    probeAttemptId: probe.id
  };
}
