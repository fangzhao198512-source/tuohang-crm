import assert from "node:assert/strict";
import { COUNTRY_BUSINESS_DIRECTORIES, directoriesForCountries } from "./country-business-directories.js";
import { ASSISTED_SOURCE_PROVIDERS } from "./assisted-source-providers.js";
import { createDefaultProviderCatalog } from "./provider-catalog.js";
import { planProspectSearchRound, enhanceProspectSearchRoundPlan, validateProspectSearchQueryPlan } from "./prospect-search-planner.js";

assert.equal(COUNTRY_BUSINESS_DIRECTORIES.length, 35);
assert.equal(new Set(COUNTRY_BUSINESS_DIRECTORIES.map(item => item.domain)).size, 35);
assert.deepEqual(directoriesForCountries(["MX", "Mexico", "墨西哥"]).map(item => item.countryCode), ["MX"]);
assert.equal(directoriesForCountries(["unknown", ""]).length, 0);
for (const directory of COUNTRY_BUSINESS_DIRECTORIES) {
  assert.equal(new URL(directory.url).protocol, "https:");
  const provider = ASSISTED_SOURCE_PROVIDERS.find(item => item.id === directory.id)!;
  assert.ok(provider);
  assert.equal(provider.accessMode, "manual_assisted");
  assert.equal(provider.search, undefined);
  assert.equal((await provider.health!({ apiKey: "" }, {} as never)).ok, false);
  const catalog = createDefaultProviderCatalog().find(item => item.code === directory.id)!;
  assert.equal(catalog.fieldAuthority.company, "assisted");
}
for (const product of ["electric motor", "packaging film", "office furniture"]) {
  const plan = planProspectSearchRound({
    baseQuery: { positiveKeywords: [product], synonyms: [], industryTerms: [], purchaseScenarioTerms: [], countries: ["Mexico"], languages: [], customerTypes: ["distributor"], exclusionKeywords: ["used"], exclusionDomains: ["example.test"], timeWindow: { mode: "all", from: "", to: "" } },
    missionId: "directory-test", roundNo: 8, maxRounds: 8, depth: "deep",
    providerIds: ["ai_search", "google_places", "gleif", "uk_find_a_tender", "brave_search"]
  });
  assert.deepEqual(plan.providerResolvedQueries.ai_search.positiveKeywords, [product, "site:seccionamarilla.com.mx"]);
  for (const id of ["google_places", "gleif", "uk_find_a_tender"]) assert.ok(!plan.providerResolvedQueries[id].positiveKeywords.some(term => term.startsWith("site:")));
  assert.deepEqual(plan.resolvedQuery.positiveKeywords, [product]);
  assert.deepEqual(plan.resolvedQuery.exclusionKeywords, ["used"]);
  validateProspectSearchQueryPlan(plan);
  const enhanced = enhanceProspectSearchRoundPlan(plan, { synonyms: ["local product term"] });
  assert.ok(enhanced.providerResolvedQueries.ai_search.positiveKeywords.includes("site:seccionamarilla.com.mx"));
  validateProspectSearchQueryPlan(enhanced);
}
console.log("country business directory tests passed: 35 sources, non-blower products, isolated provider planning, no false connection");
