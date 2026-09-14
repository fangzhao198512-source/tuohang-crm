import type { AiModelConfig } from "./types.js";

export const AI_SEARCH_ADAPTER_VERSION = "ai-search-control-v1";
export const LOCAL_CODEX_SEARCH_ADAPTER_VERSION = "local-codex-search-v4";

export function aiSearchAdapterVersion(
  config: Pick<AiModelConfig, "localRunnerFallback"> | undefined
) {
  return config?.localRunnerFallback
    ? LOCAL_CODEX_SEARCH_ADAPTER_VERSION
    : AI_SEARCH_ADAPTER_VERSION;
}
