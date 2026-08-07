import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseCliArguments } from "../../src/cli/arguments.js";
import { main } from "../../src/cli/index.js";
import {
  hiringSignalsOutputPath,
  jobCollectionOutputPath,
  runDiscoveryFromFile,
  sourceAdapterTelemetryOutputPath,
  sourceTargetPlanOutputPath,
} from "../../src/cli/run-discovery.js";
import {
  HiringSignalsArtifactV1Schema,
  JobCollectionArtifactV1Schema,
  SourceAdapterRunTelemetryV1Schema,
  SourceTargetPlanArtifactV1Schema,
} from "../../src/source-adapters/index.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map(async (path) => await rm(path, { recursive: true, force: true })),
  );
});

describe("discover CLI source-adapter composition root", () => {
  it("parses and validates the C1-J hiring flags", () => {
    expect(
      parseCliArguments([
        "request.json",
        "--source-adapter-mode",
        "selected_sources",
        "--source-families",
        "hiring",
        "--max-hiring-targets",
        "4",
        "--max-hiring-boards-per-target",
        "2",
        "--max-hiring-jobs-per-board",
        "300",
      ]),
    ).toMatchObject({
      sourceAdapterMode: "selected_sources",
      sourceFamilies: ["hiring"],
      maximumHiringTargets: 4,
      maximumHiringBoardsPerTarget: 2,
      maximumHiringJobsPerBoard: 300,
    });
    expect(() =>
      parseCliArguments(["request.json", "--source-adapter-mode", "selected_sources"]),
    ).toThrow(/source-families/u);
    expect(
      parseCliArguments([
        "request.json",
        "--source-adapter-mode",
        "selected_sources",
        "--source-families",
        "community",
      ]),
    ).toMatchObject({
      sourceAdapterMode: "selected_sources",
      sourceFamilies: ["community"],
    });
  });

  it("forwards hiring flags through the executable CLI composition root", async () => {
    const directory = await mkdtemp(join(tmpdir(), "discovery-hiring-main-cli-"));
    temporaryDirectories.push(directory);
    const output = join(directory, "artifact.search-results.v2.json");
    const exitCode = await main([
      "examples/video-editing.json",
      "--provider-mode",
      "fixture_only",
      "--source-adapter-mode",
      "selected_sources",
      "--source-families",
      "hiring",
      "--max-hiring-targets",
      "3",
      "--max-hiring-boards-per-target",
      "2",
      "--max-hiring-jobs-per-board",
      "10",
      "--output",
      output,
    ]);
    expect(exitCode).toBe(0);
    const targetPlan = SourceTargetPlanArtifactV1Schema.parse(
      JSON.parse(await readFile(sourceTargetPlanOutputPath(output), "utf8")) as unknown,
    );
    expect(targetPlan.policy.maximumTargets).toBe(3);
    expect(targetPlan.policy.maximumBoardsPerTarget).toBe(2);
    expect(targetPlan.artifactKind).toBe("source_target_plan.v1");
  });

  it("writes all four validated hiring sidecars while preserving fixture search behavior", async () => {
    const directory = await mkdtemp(join(tmpdir(), "discovery-hiring-cli-"));
    temporaryDirectories.push(directory);
    const output = join(directory, "artifact.search-results.v2.json");
    const run = await runDiscoveryFromFile("examples/video-editing.json", output, {
      providerMode: "fixture_only",
      sourceAdapterMode: "selected_sources",
      sourceFamilies: ["hiring"],
      maximumHiringTargets: 3,
      maximumHiringBoardsPerTarget: 2,
      maximumHiringJobsPerBoard: 10,
      environment: {},
    });
    expect(run.sourceAdapterMode).toBe("selected_sources");
    expect(run.sourceTargetPlanPath).toBe(sourceTargetPlanOutputPath(output));
    expect(run.jobCollectionPath).toBe(jobCollectionOutputPath(output));
    expect(run.hiringSignalsPath).toBe(hiringSignalsOutputPath(output));
    expect(run.sourceAdapterTelemetryPath).toBe(sourceAdapterTelemetryOutputPath(output));
    if (
      run.sourceTargetPlanPath === undefined ||
      run.jobCollectionPath === undefined ||
      run.hiringSignalsPath === undefined ||
      run.sourceAdapterTelemetryPath === undefined
    ) {
      throw new Error("Hiring sidecar paths were not returned.");
    }
    const targetPlan = SourceTargetPlanArtifactV1Schema.parse(
      JSON.parse(await readFile(run.sourceTargetPlanPath, "utf8")) as unknown,
    );
    const jobs = JobCollectionArtifactV1Schema.parse(
      JSON.parse(await readFile(run.jobCollectionPath, "utf8")) as unknown,
    );
    const signals = HiringSignalsArtifactV1Schema.parse(
      JSON.parse(await readFile(run.hiringSignalsPath, "utf8")) as unknown,
    );
    const telemetry = SourceAdapterRunTelemetryV1Schema.parse(
      JSON.parse(await readFile(run.sourceAdapterTelemetryPath, "utf8")) as unknown,
    );
    expect(targetPlan.requestId).toBe(run.result.artifact.requestId);
    expect(jobs.sourceTargetPlanArtifactId).toBe(targetPlan.artifactId);
    expect(signals.jobCollectionArtifactId).toBe(jobs.artifactId);
    expect(telemetry.hiringSignalsArtifactId).toBe(signals.artifactId);
    expect(run.result.artifact.summary.providersUsed).toEqual(["fixture_search_provider"]);
  });

  it("keeps source adapters disabled by default", async () => {
    const directory = await mkdtemp(join(tmpdir(), "discovery-hiring-default-"));
    temporaryDirectories.push(directory);
    const output = join(directory, "artifact.search-results.v2.json");
    const run = await runDiscoveryFromFile("examples/video-editing.json", output, {
      providerMode: "fixture_only",
      environment: {},
    });
    expect(run.sourceAdapterMode).toBe("none");
    await expect(readFile(sourceTargetPlanOutputPath(output), "utf8")).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});
