import { isIP } from "node:net";
import { ExtractionError } from "../fetch/extraction-error.js";
import type { ExtractionDnsResolver, ResolvedPublicAddress } from "./dns-resolver.js";
import { assertPublicIpAddress } from "./ip-range-policy.js";
import { canonicalizePublicUrl, publicUrlHostname } from "./url-canonicalizer.js";

export interface ValidatedPublicUrl {
  canonicalUrl: string;
  url: URL;
  hostname: string;
  addresses: ResolvedPublicAddress[];
}

export class PublicUrlSafetyValidator {
  constructor(private readonly dnsResolver: ExtractionDnsResolver) {}

  async validate(value: string, signal?: AbortSignal): Promise<ValidatedPublicUrl> {
    const canonicalUrl = canonicalizePublicUrl(value);
    const url = new URL(canonicalUrl);
    const hostname = publicUrlHostname(canonicalUrl);
    let addresses: ResolvedPublicAddress[];
    if (isIP(hostname) !== 0) {
      assertPublicIpAddress(hostname);
      addresses = [{ address: hostname, family: isIP(hostname) as 4 | 6 }];
    } else {
      addresses = await this.dnsResolver.resolve(hostname, signal);
      for (const record of addresses) assertPublicIpAddress(record.address);
    }
    if (addresses.length === 0) {
      throw new ExtractionError(
        "DNS_RESOLUTION_FAILED",
        "No approved public address is available.",
      );
    }
    return { canonicalUrl, url, hostname, addresses };
  }
}
