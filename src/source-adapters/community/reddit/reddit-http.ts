import type { SourceAdapterConfiguration } from "../../config/source-adapter-config.js";
import { ProviderHttpClient } from "../../../http/provider-http-client.js";

function restrictedFetch(
  allowedHosts: ReadonlySet<string>,
  underlying: typeof fetch,
  minimumIntervalMs = 0,
): typeof fetch {
  let nextAllowedAt = 0;
  const implementation = async (
    input: Parameters<typeof fetch>[0],
    init?: RequestInit,
  ): Promise<Response> => {
    const raw = input instanceof Request ? input.url : input.toString();
    const url = new URL(raw);
    if (!allowedHosts.has(url.hostname.toLowerCase()))
      throw new Error("COMMUNITY_HTTP_HOST_REJECTED");
    if (minimumIntervalMs > 0) {
      const waitMs = Math.max(0, nextAllowedAt - Date.now());
      if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
      nextAllowedAt = Date.now() + minimumIntervalMs;
    }
    return await underlying(input, { ...init, redirect: "manual" });
  };
  return implementation as typeof fetch;
}

export interface CommunityHttpClients {
  reddit: ProviderHttpClient;
  arctic: ProviderHttpClient;
  userAgent: string;
}

export function createCommunityHttpClients(
  configuration: SourceAdapterConfiguration,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  fetchImplementation: typeof fetch = fetch,
): CommunityHttpClients {
  const userAgent =
    environment["DISCOVERY_EXTRACTION_USER_AGENT"]?.trim() || "UniversalDiscoveryEngine/1.0";
  return {
    reddit: new ProviderHttpClient({
      timeoutMs: Math.max(
        configuration.reddit.rssTimeoutMs,
        configuration.reddit.listingTimeoutMs,
        configuration.reddit.commentTimeoutMs,
      ),
      maxAttempts: 2,
      concurrency: configuration.reddit.maximumDomainConcurrency,
      fetchImplementation: restrictedFetch(
        new Set(["reddit.com", "www.reddit.com"]),
        fetchImplementation,
        750,
      ),
    }),
    arctic: new ProviderHttpClient({
      timeoutMs: configuration.reddit.arcticTimeoutMs,
      maxAttempts: 1,
      concurrency: 1,
      fetchImplementation: restrictedFetch(
        new Set(["arctic-shift.photon-reddit.com"]),
        fetchImplementation,
      ),
    }),
    userAgent,
  };
}
