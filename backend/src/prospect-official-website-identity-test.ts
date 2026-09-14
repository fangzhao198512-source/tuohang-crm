import assert from "node:assert/strict";
import {
  ProspectOfficialWebsiteIdentityError,
  validateOfficialWebsiteIdentity
} from "./prospect-official-website-identity.js";
import type { WebsiteOpportunity } from "./types.js";

function candidate(overrides: Partial<WebsiteOpportunity> = {}) {
  return {
    id: "candidate-official-site",
    teamId: "team-1",
    ownerId: "owner-1",
    company: "Öztok Blower",
    business: "Roots blower distribution, repair and industrial project supply",
    country: "土耳其",
    website: "https://www.oztok.com.tr/hakkimizda",
    contactInfo: "info@oztok.com.tr · +90 332 345 45 63",
    sourceEvidence: [{
      providerId: "ai_search",
      providerRecordId: "hash:official-site",
      officialWebsite: "https://www.oztok.com.tr/hakkimizda",
      sourceUrl: "https://www.oztok.com.tr/iletisim",
      recordType: "contact_evidence",
      fetchedAt: "2026-09-08T13:00:00.000Z",
      payloadHash: "a".repeat(64),
      evidenceSummary: "Official website company, business and contact evidence",
      matchedFields: ["company", "officialWebsite", "business", "contactInfo"],
      adapterVersion: "local-codex-search-v4",
      catalogPolicyVersion: "1.0",
      sourceLevel: "assisted_discovery",
      fieldAuthority: {},
      retentionPolicyRef: "test"
    }],
    websiteProbeAttempts: [{
      id: "probe-1",
      candidateId: "candidate-official-site",
      teamId: "team-1",
      ownerId: "owner-1",
      domain: "oztok.com.tr",
      sourceUrl: "https://www.oztok.com.tr/hakkimizda",
      purpose: "company_evidence_enrichment",
      accessMode: "controlled_probe",
      policyVersion: "website-probe-policy-v6-foreign-only",
      status: "completed",
      outcome: "evidence_found",
      robotsDecision: "allowed",
      httpStatus: 200,
      responseBytes: 100,
      redirected: false,
      evidence: {
        canonicalDomain: "oztok.com.tr",
        pageTitle: "Öztok Blower",
        language: "tr",
        organizationName: "",
        legalName: "",
        addressCountry: "",
        businessCategory: "",
        publicContactEmail: "info@oztok.com.tr",
        publicContactPhones: [],
        publicContactNames: [],
        sourceUrl: "https://www.oztok.com.tr/iletisim",
        observedAt: "2026-09-08T13:00:00.000Z",
        payloadHash: "b".repeat(64),
        aiStructuredContacts: []
      },
      events: [{
        id: "event-1",
        sequence: 1,
        stage: "ai_extract",
        status: "completed",
        message: "exact source",
        metrics: { exactSourceValidation: true, generatedContacts: false },
        createdAt: "2026-09-08T13:00:00.000Z"
      }],
      failureCode: "",
      failureMessage: "",
      startedAt: "2026-09-08T13:00:00.000Z",
      completedAt: "2026-09-08T13:00:00.000Z",
      createdAt: "2026-09-08T13:00:00.000Z"
    }],
    ...overrides
  } as WebsiteOpportunity;
}

const verified = validateOfficialWebsiteIdentity(
  candidate(),
  "info@oztok.com.tr"
);
assert.equal(verified.domain, "oztok.com.tr");
assert.equal(verified.email, "info@oztok.com.tr");
assert.equal(verified.jurisdiction, "TR");

assert.throws(
  () => validateOfficialWebsiteIdentity(candidate(), "sales@example.com"),
  (error) => error instanceof ProspectOfficialWebsiteIdentityError
    && error.code === "OFFICIAL_WEBSITE_EMAIL_DOMAIN_MISMATCH"
);

assert.throws(
  () => validateOfficialWebsiteIdentity(candidate({ business: "fan" }), "info@oztok.com.tr"),
  (error) => error instanceof ProspectOfficialWebsiteIdentityError
    && error.code === "OFFICIAL_WEBSITE_BUSINESS_EVIDENCE_MISSING"
);

assert.throws(
  () => validateOfficialWebsiteIdentity(candidate({ websiteProbeAttempts: [] }), "info@oztok.com.tr"),
  (error) => error instanceof ProspectOfficialWebsiteIdentityError
    && error.code === "OFFICIAL_WEBSITE_PROBE_NOT_VERIFIED"
);

const aiStructuredOnly = candidate({
  company: "SINAIR S.A. de C.V.",
  website: "https://www.sinair.com.mx/",
  contactInfo: "ventas-sinair@hotmail.com.mx",
  extractedContacts: [{
    kind: "company",
    name: "SINAIR",
    title: "Public company contact",
    emails: ["contacto@sinair.com.mx"],
    phones: [],
    whatsapp: [],
    source: "website_probe",
    sourceKind: "official_website",
    verificationStatus: "source_confirmed",
    evidenceUrl: "https://www.sinair.com.mx/contacto-aire-comprimido"
  }],
  sourceEvidence: candidate().sourceEvidence.map((item) => ({
    ...item,
    officialWebsite: "https://www.sinair.com.mx/",
    sourceUrl: "https://www.sinair.com.mx/contacto-aire-comprimido"
  })),
  websiteProbeAttempts: candidate().websiteProbeAttempts.map((item) => ({
    ...item,
    domain: "sinair.com.mx",
    evidence: {
      ...item.evidence!,
      pageTitle: "SINAIR | Aire comprimido",
      publicContactEmail: "ventas-sinair@hotmail.com.mx",
      sourceUrl: "https://www.sinair.com.mx/contacto-aire-comprimido",
      aiStructuredContacts: [{
        kind: "company",
        name: "SINAIR",
        title: "Public company contact",
        emails: ["contacto@sinair.com.mx"],
        phones: [],
        whatsapp: [],
        source: "website_probe",
        sourceKind: "official_website",
        verificationStatus: "source_confirmed",
        evidenceUrl: "https://www.sinair.com.mx/contacto-aire-comprimido"
      }]
    }
  }))
});
const aiStructuredVerified = validateOfficialWebsiteIdentity(
  aiStructuredOnly,
  "contacto@sinair.com.mx"
);
assert.equal(aiStructuredVerified.domain, "sinair.com.mx");
assert.equal(aiStructuredVerified.email, "contacto@sinair.com.mx");

const shortBrandVerified = validateOfficialWebsiteIdentity(candidate({
  company: "OGA SISTEMVAC S.A.S.",
  website: "https://oga.com.co/es/contacto-oga/",
  contactInfo: "info@oga.com.co",
  sourceEvidence: candidate().sourceEvidence.map((item) => ({
    ...item,
    officialWebsite: "https://oga.com.co/",
    sourceUrl: "https://oga.com.co/es/contacto-oga/"
  })),
  websiteProbeAttempts: candidate().websiteProbeAttempts.map((item) => ({
    ...item,
    domain: "oga.com.co",
    evidence: {
      ...item.evidence!,
      pageTitle: "Contacto OGA | Soluciones en Transporte Neumático",
      publicContactEmail: "info@oga.com.co",
      sourceUrl: "https://oga.com.co/es/contacto-oga/"
    }
  }))
}), "info@oga.com.co");
assert.equal(shortBrandVerified.domain, "oga.com.co");

console.log("prospect official website identity tests passed");
