import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
  specializedFindingsOutputPath,
  specializedSignalsOutputPath,
  specializedSourceCandidatesOutputPath,
  specializedSourceContextOutputPath,
  specializedSourcePlanOutputPath,
  specializedSourceTelemetryOutputPath,
  transcriptManifestOutputPath,
  videoCollectionOutputPath,
  videoCommentManifestOutputPath,
  videoSignalsOutputPath,
  videoSourcePlanOutputPath,
  videoSourceTelemetryOutputPath,
} from "../../src/cli/run-discovery.js";
import {
  HiringSignalsArtifactV1Schema,
  JobCollectionArtifactV1Schema,
  SourceAdapterRunTelemetryV1Schema,
  SourceTargetPlanArtifactV1Schema,
  SpecializedFindingsArtifactV1Schema,
  SpecializedSignalsArtifactV1Schema,
  SpecializedSourceCandidateCollectionArtifactV1Schema,
  SpecializedSourceContextArtifactV1Schema,
  SpecializedSourcePlanArtifactV1Schema,
  SpecializedSourceRunTelemetryArtifactV1Schema,
  TranscriptManifestArtifactV1Schema,
  VideoCollectionArtifactV1Schema,
  VideoCommentManifestArtifactV1Schema,
  VideoSignalsArtifactV1Schema,
  VideoSourcePlanArtifactV1Schema,
  VideoSourceRunTelemetryArtifactV1Schema,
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

  it("parses the opt-in video family and YouTube depth flag", () => {
    expect(
      parseCliArguments([
        "request.json",
        "--source-adapter-mode",
        "selected_sources",
        "--source-families",
        "video",
        "--youtube-depth",
        "deep",
      ]),
    ).toMatchObject({
      sourceAdapterMode: "selected_sources",
      sourceFamilies: ["video"],
      youtubeDepth: "deep",
    });
    expect(() => parseCliArguments(["request.json", "--youtube-depth", "default"])).toThrow(
      /source-adapter-mode/u,
    );
  });

  it("writes all validated YouTube sidecars through the CLI composition root without media output", async () => {
    const directory = await mkdtemp(join(tmpdir(), "discovery-video-cli-"));
    temporaryDirectories.push(directory);
    const output = join(directory, "artifact.search-results.v2.json");
    const capability = {
      binaryId: "yt-dlp" as const,
      detected: true,
      version: "2026.03.17",
      compatible: true,
      capabilities: {
        search: true,
        metadata: true,
        subtitles: true,
        automaticCaptions: true,
        comments: true,
      },
      limitations: [],
    };
    const fakeClient = {
      assertCompatible: () => Promise.resolve(capability),
      search: () =>
        Promise.resolve({
          entries: [{ id: "videoCli01", title: "Video editing workflow problems" }],
        }),
      metadata: () =>
        Promise.resolve({
          id: "videoCli01",
          title: "Video editing workflow problems",
          description: "Manual editing workflow is painful.",
          availability: "public",
          live_status: "not_live",
          subtitles: { en: [{ ext: "vtt" }] },
          automatic_captions: {},
        }),
      subtitle: () =>
        Promise.resolve({
          bytes: 120,
          vtt: "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nManual video editing workflow is painful",
        }),
      comments: () => Promise.resolve({ comments: [] }),
    };
    const run = await runDiscoveryFromFile("examples/video-editing.json", output, {
      providerMode: "fixture_only",
      sourceAdapterMode: "selected_sources",
      sourceFamilies: ["video"],
      environment: { DISCOVERY_YOUTUBE_MAX_QUERIES: "1" },
      videoSourceAdapterDependencies: { ytDlpClient: fakeClient as never },
    });
    if (
      run.videoSourcePlanPath === undefined ||
      run.videoCollectionPath === undefined ||
      run.transcriptManifestPath === undefined ||
      run.videoCommentManifestPath === undefined ||
      run.videoSignalsPath === undefined ||
      run.videoSourceTelemetryPath === undefined
    ) {
      throw new Error("Video sidecar paths were not returned.");
    }
    const plan = VideoSourcePlanArtifactV1Schema.parse(
      JSON.parse(await readFile(videoSourcePlanOutputPath(output), "utf8")) as unknown,
    );
    const collection = VideoCollectionArtifactV1Schema.parse(
      JSON.parse(await readFile(videoCollectionOutputPath(output), "utf8")) as unknown,
    );
    const transcripts = TranscriptManifestArtifactV1Schema.parse(
      JSON.parse(await readFile(transcriptManifestOutputPath(output), "utf8")) as unknown,
    );
    const comments = VideoCommentManifestArtifactV1Schema.parse(
      JSON.parse(await readFile(videoCommentManifestOutputPath(output), "utf8")) as unknown,
    );
    const signals = VideoSignalsArtifactV1Schema.parse(
      JSON.parse(await readFile(videoSignalsOutputPath(output), "utf8")) as unknown,
    );
    const telemetry = VideoSourceRunTelemetryArtifactV1Schema.parse(
      JSON.parse(await readFile(videoSourceTelemetryOutputPath(output), "utf8")) as unknown,
    );
    expect(plan.requestId).toBe(run.result.artifact.requestId);
    expect(collection.videoSourcePlanArtifactId).toBe(plan.artifactId);
    expect(transcripts.videoCollectionArtifactId).toBe(collection.artifactId);
    expect(comments.videoCollectionArtifactId).toBe(collection.artifactId);
    expect(signals.videoCollectionArtifactId).toBe(collection.artifactId);
    expect(telemetry.paidRequests).toBe(0);
    expect(telemetry.paidCredits).toBe(0);
    await expect(readFile(join(directory, "video.mp4"), "utf8")).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("parses the opt-in specialized family without introducing a research family", () => {
    expect(
      parseCliArguments([
        "request.json",
        "--source-adapter-mode",
        "selected_sources",
        "--source-families",
        "specialized",
      ]),
    ).toMatchObject({
      sourceAdapterMode: "selected_sources",
      sourceFamilies: ["specialized"],
    });
    expect(() =>
      parseCliArguments([
        "request.json",
        "--source-adapter-mode",
        "selected_sources",
        "--source-families",
        "research",
      ]),
    ).toThrow(/specialized/u);
  });

  it("writes the complete validated specialized artifact chain with zero paid usage", async () => {
    const directory = await mkdtemp(join(tmpdir(), "discovery-specialized-cli-"));
    temporaryDirectories.push(directory);
    const requestPath = join(directory, "request.json");
    const output = join(directory, "artifact.search-results.v2.json");
    await writeFile(
      requestPath,
      JSON.stringify({
        schemaVersion: "1.0",
        artifactKind: "discovery_request.v1",
        requestId: "req_specialized_cli",
        goal: "evidence_collection",
        description:
          "Find current AI research, new methods, benchmarks, technical developments, and technology attention around large language models.",
        answerRequirement: {
          outputType: "evidence_collection",
          completenessTarget: "balanced",
          evidenceRequirement: "multiple_sources",
          maximumResults: 30,
        },
        retrievalObjective: {
          recallPriority: 0.8,
          precisionPriority: 0.8,
          freshnessPriority: 0.8,
          authorityPriority: 0.9,
          diversityPriority: 0.8,
        },
        subject: {
          type: "technology",
          name: "large language models",
          description: "AI model research and evaluation",
        },
        targetEntityTypes: ["technology"],
        temporal: { intent: "current", maxAgeDays: 90 },
        languages: ["en"],
        domainPackIds: ["technology-function"],
        discoveryMode: "free_only",
        providerPreference: "fixture_only",
      }),
      "utf8",
    );

    const run = await runDiscoveryFromFile(requestPath, output, {
      providerMode: "fixture_only",
      sourceAdapterMode: "selected_sources",
      sourceFamilies: ["specialized"],
      environment: {
        DISCOVERY_SPECIALIZED_DYNAMIC_DISCOVERY: "false",
        DISCOVERY_SPECIALIZED_ARXIV_ENABLED: "false",
        DISCOVERY_SPECIALIZED_TECHMEME_ENABLED: "false",
        DISCOVERY_SPECIALIZED_DIGG_ENABLED: "false",
      },
    });
    if (
      run.specializedSourceContextPath === undefined ||
      run.specializedSourceCandidatesPath === undefined ||
      run.specializedSourcePlanPath === undefined ||
      run.specializedFindingsPath === undefined ||
      run.specializedSignalsPath === undefined ||
      run.specializedSourceTelemetryPath === undefined
    ) {
      throw new Error("Specialized sidecar paths were not returned.");
    }
    const context = SpecializedSourceContextArtifactV1Schema.parse(
      JSON.parse(await readFile(specializedSourceContextOutputPath(output), "utf8")) as unknown,
    );
    const candidates = SpecializedSourceCandidateCollectionArtifactV1Schema.parse(
      JSON.parse(await readFile(specializedSourceCandidatesOutputPath(output), "utf8")) as unknown,
    );
    const plan = SpecializedSourcePlanArtifactV1Schema.parse(
      JSON.parse(await readFile(specializedSourcePlanOutputPath(output), "utf8")) as unknown,
    );
    const findings = SpecializedFindingsArtifactV1Schema.parse(
      JSON.parse(await readFile(specializedFindingsOutputPath(output), "utf8")) as unknown,
    );
    const signals = SpecializedSignalsArtifactV1Schema.parse(
      JSON.parse(await readFile(specializedSignalsOutputPath(output), "utf8")) as unknown,
    );
    const telemetry = SpecializedSourceRunTelemetryArtifactV1Schema.parse(
      JSON.parse(await readFile(specializedSourceTelemetryOutputPath(output), "utf8")) as unknown,
    );
    expect(context.requestId).toBe(run.result.artifact.requestId);
    expect(candidates.specializedSourceContextArtifactId).toBe(context.artifactId);
    expect(plan.contextArtifactId).toBe(context.artifactId);
    expect(findings.specializedSourcePlanArtifactId).toBe(plan.artifactId);
    expect(signals.specializedFindingsArtifactId).toBe(findings.artifactId);
    expect(telemetry).toMatchObject({ paidRequests: 0, paidCredits: 0 });
    expect(plan.selectedPacks.map((entry) => entry.packId)).toContain("tech_ai");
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
