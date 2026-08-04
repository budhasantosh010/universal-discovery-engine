import { BlockList, isIP } from "node:net";
import { ExtractionError } from "../fetch/extraction-error.js";

const ipv4Blocks = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  ipv4Blocks.addSubnet(address, prefix, "ipv4");
}
ipv4Blocks.addAddress("255.255.255.255", "ipv4");
ipv4Blocks.addAddress("100.100.100.200", "ipv4");

const ipv6Blocks = new BlockList();
for (const [address, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["2001:db8::", 32],
] as const) {
  ipv6Blocks.addSubnet(address, prefix, "ipv6");
}
ipv6Blocks.addAddress("fd00:ec2::254", "ipv6");

function withoutZone(address: string): string {
  return address.replace(/^\[|\]$/g, "").split("%")[0] ?? address;
}

function mappedIpv4(address: string): string | undefined {
  const normalized = withoutZone(address).toLowerCase();
  if (!normalized.startsWith("::ffff:")) return undefined;
  const suffix = normalized.slice("::ffff:".length);
  if (isIP(suffix) === 4) return suffix;
  const parts = suffix.split(":");
  if (parts.length !== 2) return undefined;
  const high = Number.parseInt(parts[0] ?? "", 16);
  const low = Number.parseInt(parts[1] ?? "", 16);
  if (
    !Number.isInteger(high) ||
    !Number.isInteger(low) ||
    high < 0 ||
    high > 0xffff ||
    low < 0 ||
    low > 0xffff
  ) {
    return undefined;
  }
  return [high >>> 8, high & 255, low >>> 8, low & 255].map(String).join(".");
}

export function normalizeRemoteAddress(address: string): string {
  return mappedIpv4(address) ?? withoutZone(address).toLowerCase();
}

export function ipAddressIsBlocked(address: string): boolean {
  const normalized = withoutZone(address);
  const mapped = mappedIpv4(normalized);
  if (mapped !== undefined) return ipv4Blocks.check(mapped, "ipv4");
  const family = isIP(normalized);
  if (family === 4) return ipv4Blocks.check(normalized, "ipv4");
  if (family === 6) return ipv6Blocks.check(normalized, "ipv6");
  return true;
}

export function assertPublicIpAddress(address: string): void {
  if (ipAddressIsBlocked(address)) {
    const metadata =
      normalizeRemoteAddress(address) === "169.254.169.254" ||
      normalizeRemoteAddress(address) === "100.100.100.200";
    throw new ExtractionError(
      metadata ? "URL_METADATA_ENDPOINT_BLOCKED" : "URL_PRIVATE_NETWORK_BLOCKED",
      metadata
        ? "Cloud metadata destinations are blocked."
        : "Private, local, reserved, and non-routable destinations are blocked.",
    );
  }
}
