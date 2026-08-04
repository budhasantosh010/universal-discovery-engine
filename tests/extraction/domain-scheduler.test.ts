import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { ExtractionDomainScheduler } from "../../src/extraction/index.js";

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe("C1-I extraction domain scheduler", () => {
  it("limits concurrent work for the same domain", async () => {
    const scheduler = new ExtractionDomainScheduler(3, 1, 0);
    const firstRelease = deferred();
    let firstStarted = false;
    let secondStarted = false;
    const first = scheduler.run("example.com", undefined, async () => {
      firstStarted = true;
      await firstRelease.promise;
    });
    const second = scheduler.run("example.com", undefined, () => {
      secondStarted = true;
      return Promise.resolve();
    });
    await delay(20);
    expect(firstStarted).toBe(true);
    expect(secondStarted).toBe(false);
    firstRelease.resolve();
    await Promise.all([first, second]);
    expect(secondStarted).toBe(true);
  });

  it("respects global concurrency across domains", async () => {
    const scheduler = new ExtractionDomainScheduler(2, 1, 0);
    const release = deferred();
    let active = 0;
    let maximumActive = 0;
    const operation = async () => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await release.promise;
      active -= 1;
    };
    const tasks = [
      scheduler.run("one.example", undefined, operation),
      scheduler.run("two.example", undefined, operation),
      scheduler.run("three.example", undefined, operation),
    ];
    await delay(20);
    expect(maximumActive).toBe(2);
    release.resolve();
    await Promise.all(tasks);
    expect(maximumActive).toBe(2);
  });

  it("enforces the minimum delay between same-domain starts", async () => {
    const scheduler = new ExtractionDomainScheduler(2, 1, 40);
    const starts: number[] = [];
    await scheduler.run("example.com", undefined, () => {
      starts.push(Date.now());
      return Promise.resolve();
    });
    await scheduler.run("example.com", undefined, () => {
      starts.push(Date.now());
      return Promise.resolve();
    });
    expect(starts).toHaveLength(2);
    expect((starts[1] ?? 0) - (starts[0] ?? 0)).toBeGreaterThanOrEqual(30);
  });

  it("cancels while waiting for same-domain politeness delay", async () => {
    const scheduler = new ExtractionDomainScheduler(2, 1, 500);
    await scheduler.run("example.com", undefined, () => Promise.resolve());
    const controller = new AbortController();
    const pending = scheduler.run("example.com", controller.signal, () => Promise.resolve());
    setTimeout(() => controller.abort(), 20);
    await expect(pending).rejects.toMatchObject({ code: "EXTRACTION_CANCELLED" });
  });
});
