import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { describe, expect, it } from "vitest";
import {
  ExtractionError,
  NodeSafePublicConnector,
  assertPinnedRemoteAddress,
} from "../../src/extraction/index.js";

async function listen(server: Server): Promise<number> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Test server has no port.");
  }
  return address.port;
}

async function close(server: Server): Promise<void> {
  server.closeAllConnections();
  server.close();
  await once(server, "close");
}

function destination(port: number, hostname = "public.test") {
  const url = new URL(`http://${hostname}:${String(port)}/page`);
  return {
    canonicalUrl: url.toString(),
    url,
    hostname,
    addresses: [{ address: "127.0.0.1", family: 4 as const }],
  };
}

function pinnedFailureCode(remoteAddress: string | undefined): string | undefined {
  try {
    assertPinnedRemoteAddress(remoteAddress, "93.184.216.34");
    return undefined;
  } catch (error) {
    return error instanceof ExtractionError ? error.code : undefined;
  }
}

describe("C1-I DNS-pinned connector", () => {
  it("connects to the pinned address while preserving the original Host header", async () => {
    let receivedHost = "";
    const server = createServer((request, response) => {
      receivedHost = request.headers.host ?? "";
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<html><body>Pinned connection</body></html>");
    });
    const port = await listen(server);
    try {
      const response = await new NodeSafePublicConnector().request({
        destination: destination(port),
        headers: { "User-Agent": "test" },
        timeoutMs: 2_000,
        maximumBytes: 1_024,
      });
      expect(response.statusCode).toBe(200);
      expect(new TextDecoder().decode(response.body)).toContain("Pinned connection");
      expect(receivedHost).toBe(`public.test:${String(port)}`);
    } finally {
      await close(server);
    }
  });

  it("does not perform a second unrelated DNS lookup", async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<html><body>Direct pinned address</body></html>");
    });
    const port = await listen(server);
    try {
      await expect(
        new NodeSafePublicConnector().request({
          destination: destination(port, "name-that-does-not-resolve.invalid"),
          headers: {},
          timeoutMs: 2_000,
          maximumBytes: 1_024,
        }),
      ).resolves.toMatchObject({ statusCode: 200 });
    } finally {
      await close(server);
    }
  });

  it("accepts the exact pinned remote address including IPv4-mapped form", () => {
    expect(() => assertPinnedRemoteAddress("::ffff:93.184.216.34", "93.184.216.34")).not.toThrow();
  });

  it("rejects a connected remote address mismatch", () => {
    expect(pinnedFailureCode("93.184.216.35")).toBe("REMOTE_ADDRESS_MISMATCH");
  });

  it("rejects a missing remote socket address", () => {
    expect(pinnedFailureCode(undefined)).toBe("REMOTE_ADDRESS_MISMATCH");
  });

  it("enforces a hard timeout while waiting for response headers", async () => {
    const server = createServer(() => undefined);
    const port = await listen(server);
    try {
      await expect(
        new NodeSafePublicConnector().request({
          destination: destination(port),
          headers: {},
          timeoutMs: 50,
          maximumBytes: 1_024,
        }),
      ).rejects.toMatchObject({ code: "EXTRACTION_TIMEOUT" });
    } finally {
      await close(server);
    }
  });

  it("enforces a hard timeout while a response body remains incomplete", async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/html" });
      response.write("<html><body>partial");
    });
    const port = await listen(server);
    try {
      await expect(
        new NodeSafePublicConnector().request({
          destination: destination(port),
          headers: {},
          timeoutMs: 50,
          maximumBytes: 1_024,
        }),
      ).rejects.toMatchObject({ code: "EXTRACTION_TIMEOUT" });
    } finally {
      await close(server);
    }
  });

  it("propagates cancellation and tears down the active request", async () => {
    const server = createServer(() => undefined);
    const port = await listen(server);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 25);
    try {
      await expect(
        new NodeSafePublicConnector().request({
          destination: destination(port),
          headers: {},
          timeoutMs: 2_000,
          maximumBytes: 1_024,
          signal: controller.signal,
        }),
      ).rejects.toMatchObject({ code: "EXTRACTION_CANCELLED" });
    } finally {
      await close(server);
    }
  });
});
