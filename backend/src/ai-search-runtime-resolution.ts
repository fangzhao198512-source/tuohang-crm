import { aiLeadFinderReadiness } from "./ai-web-search-policy.js";
import { aiSearchAdapterVersion } from "./ai-search-adapter-versions.js";
import type { CrmStore } from "./store.js";

const EXTERNAL_WEBSITE_SEARCH_PROVIDERS = new Set([
  "brave",
  "serper",
  "serpapi",
  "google_places"
]);

export function resolveReadyAiSearchConfig(
  store: CrmStore,
  teamId: string,
  ownerId: string
) {
  const externalWebsiteSearchReady = store.providerConnections.some((item) =>
    item.teamId === teamId
    && item.ownerId === ownerId
    && item.scope === "personal"
    && item.status === "active"
    && EXTERNAL_WEBSITE_SEARCH_PROVIDERS.has(item.providerId)
  );
  return store.aiModelConfigs
    .filter((item) =>
      item.teamId === teamId
      && item.ownerId === ownerId
      && aiLeadFinderReadiness(item, externalWebsiteSearchReady).ready
    )
    .sort((left, right) =>
      new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime()
    )[0];
}

export function resolveAiSearchAdapterVersion(
  store: CrmStore,
  teamId: string,
  ownerId: string
) {
  return aiSearchAdapterVersion(
    resolveReadyAiSearchConfig(store, teamId, ownerId)
  );
}
