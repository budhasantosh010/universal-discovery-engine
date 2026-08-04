import { describe, expect, it } from "vitest";
import {
  ExtractionError,
  PublicUrlSafetyValidator,
  canonicalizePublicUrl,
  hostnameIsBlocked,
  ipAddressIsBlocked,
  normalizeRemoteAddress,
} from "../../src/extraction/index.js";
import { StaticPublicDnsResolver } from "./test-helpers.js";

function codeForUrl(value: string): string | undefined {
  try {
    canonicalizePublicUrl(value);
    return undefined;
  } catch (error) {
    return error instanceof ExtractionError ? error.code : undefined;
  }
}

describe("C1-I URL canonicalization", () => {
  it("normalizes host, default port, fragment, tracking parameters, and query ordering", () => {
    expect(
      canonicalizePublicUrl(
        "HTTPS://ExAmPle.COM:443/article/?b=2&utm_source=newsletter&a=1#section",
      ),
    ).toBe("https://example.com/article?a=1&b=2");
  });

  it("preserves important non-tracking query parameters", () => {
    expect(canonicalizePublicUrl("https://example.com/search?q=video&sort=new&utm_id=drop")).toBe(
      "https://example.com/search?q=video&sort=new",
    );
  });

  it("normalizes international hostnames to ASCII", () => {
    expect(canonicalizePublicUrl("https://münich.example/path")).toBe(
      "https://xn--mnich-kva.example/path",
    );
  });

  it("normalizes an empty path to slash", () => {
    expect(canonicalizePublicUrl("https://example.com")).toBe("https://example.com/");
  });

  it.each([
    ["file:///etc/passwd", "URL_SCHEME_BLOCKED"],
    ["data:text/plain,hello", "URL_SCHEME_BLOCKED"],
    ["javascript:alert(1)", "URL_SCHEME_BLOCKED"],
    ["ftp://example.com/file", "URL_SCHEME_BLOCKED"],
    ["https://user:pass@example.com/", "URL_CREDENTIALS_BLOCKED"],
    ["https://localhost/", "URL_HOST_BLOCKED"],
    ["https://api.localhost/", "URL_HOST_BLOCKED"],
    ["https://metadata.google.internal/latest", "URL_HOST_BLOCKED"],
    ["https://example.com/%zz", "URL_INVALID"],
    ["https://example.com/line\nbreak", "URL_INVALID"],
    [`https://example.com/${"a".repeat(4_100)}`, "URL_TOO_LONG"],
  ])("rejects unsafe URL %#", (value, expectedCode) => {
    expect(codeForUrl(value)).toBe(expectedCode);
  });

  it("recognizes blocked hostnames independently", () => {
    expect(hostnameIsBlocked("LOCALHOST.")).toBe(true);
    expect(hostnameIsBlocked("public.example")).toBe(false);
  });
});

describe("C1-I IP and DNS public-network policy", () => {
  it.each([
    "0.1.2.3",
    "10.1.2.3",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "192.0.0.1",
    "192.0.2.1",
    "192.168.1.1",
    "198.18.0.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "240.0.0.1",
    "255.255.255.255",
    "100.100.100.200",
    "::",
    "::1",
    "fc00::1",
    "fd00:ec2::254",
    "fe80::1",
    "ff02::1",
    "2001:db8::1",
    "::ffff:127.0.0.1",
    "::ffff:c0a8:0101",
  ])("blocks private, local, reserved, metadata, or documentation address %s", (address) => {
    expect(ipAddressIsBlocked(address)).toBe(true);
  });

  it.each(["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "2001:4860:4860::8888"])(
    "allows a public address %s",
    (address) => {
      expect(ipAddressIsBlocked(address)).toBe(false);
    },
  );

  it("normalizes IPv4-mapped addresses for remote-address comparison", () => {
    expect(normalizeRemoteAddress("::ffff:93.184.216.34")).toBe("93.184.216.34");
  });

  it("rejects a hostname when any DNS answer is private", async () => {
    const validator = new PublicUrlSafetyValidator(
      new StaticPublicDnsResolver([
        { address: "93.184.216.34", family: 4 },
        { address: "10.0.0.1", family: 4 },
      ]),
    );
    await expect(validator.validate("https://example.com/article")).rejects.toMatchObject({
      code: "URL_PRIVATE_NETWORK_BLOCKED",
    });
  });

  it("accepts an all-public pinned DNS answer set", async () => {
    const resolver = new StaticPublicDnsResolver([
      { address: "93.184.216.34", family: 4 },
      { address: "2606:4700:4700::1111", family: 6 },
    ]);
    const validator = new PublicUrlSafetyValidator(resolver);
    const result = await validator.validate("https://example.com/article");
    expect(result.addresses).toHaveLength(2);
    expect(resolver.calls).toEqual(["example.com"]);
  });

  it("never resolves a literal public IP through DNS", async () => {
    const resolver = new StaticPublicDnsResolver();
    const validator = new PublicUrlSafetyValidator(resolver);
    const result = await validator.validate("https://8.8.8.8/");
    expect(result.addresses).toEqual([{ address: "8.8.8.8", family: 4 }]);
    expect(resolver.calls).toEqual([]);
  });
});
