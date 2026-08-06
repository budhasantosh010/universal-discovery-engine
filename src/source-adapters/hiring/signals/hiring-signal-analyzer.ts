import type { DiscoveryRequestV1 } from "../../../contracts/index.js";
import { canonicalDigest } from "../../../extraction/contracts/artifact-identity.js";
import {
  HiringSignalsArtifactV1Schema,
  type CompanyHiringSummaryV1,
  type HiringSignalTypeV1,
  type HiringSignalV1,
  type HiringSignalsArtifactV1,
  type JobBoardSourceV1,
  type JobCollectionArtifactV1,
  type NormalizedJobV1,
  type RoleFamilyV1,
} from "../../contracts/hiring.js";
import {
  deterministicHiringSignalId,
  deterministicHiringSignalsId,
} from "../../contracts/identity.js";
import { ROLE_TAXONOMY_VERSION } from "../classification/role-taxonomy.js";
import { TECHNOLOGY_LEXICON_VERSION } from "../classification/technology-lexicon.js";

export const HIRING_SIGNAL_RULES_VERSION = "hiring-signal-rules@1.0.0";

const LEADERSHIP_LEVELS = new Set(["director", "vice_president", "c_suite"]);
const SENIOR_LEVELS = new Set([
  "senior",
  "staff_principal",
  "manager",
  "director",
  "vice_president",
  "c_suite",
]);
const BUILDOUT_RULES: Array<{
  family: RoleFamilyV1;
  type: HiringSignalTypeV1;
  ruleId: string;
  label: string;
}> = [
  {
    family: "sales",
    type: "sales_capacity_buildout_possible",
    ruleId: "sales-buildout",
    label: "sales",
  },
  {
    family: "marketing",
    type: "marketing_capacity_buildout_possible",
    ruleId: "marketing-buildout",
    label: "marketing",
  },
  {
    family: "operations",
    type: "operations_capacity_buildout_possible",
    ruleId: "operations-buildout",
    label: "operations",
  },
  {
    family: "customer_success",
    type: "customer_success_buildout_possible",
    ruleId: "customer-success-buildout",
    label: "customer success",
  },
];

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort();
}

function roleFamilyCounts(jobs: NormalizedJobV1[]): Partial<Record<RoleFamilyV1, number>> {
  const counts: Partial<Record<RoleFamilyV1, number>> = {};
  for (const job of jobs) {
    const family = job.roleFamily ?? "unknown";
    counts[family] = (counts[family] ?? 0) + 1;
  }
  return counts;
}

function seniorityCounts(jobs: NormalizedJobV1[]): CompanyHiringSummaryV1["seniorityCounts"] {
  const counts: CompanyHiringSummaryV1["seniorityCounts"] = {};
  for (const job of jobs) {
    const level = job.seniority ?? "unknown";
    counts[level] = (counts[level] ?? 0) + 1;
  }
  return counts;
}

function technologyCounts(
  jobs: NormalizedJobV1[],
): Array<{ technology: string; jobCount: number }> {
  const byTechnology = new Map<string, Set<string>>();
  for (const job of jobs) {
    for (const technology of new Set(job.technologyMentions.map((item) => item.canonicalName))) {
      const jobIds = byTechnology.get(technology) ?? new Set<string>();
      jobIds.add(job.jobId);
      byTechnology.set(technology, jobIds);
    }
  }
  return [...byTechnology.entries()]
    .map(([technology, ids]) => ({ technology, jobCount: ids.size }))
    .filter((item) => item.jobCount >= 2)
    .sort(
      (left, right) =>
        right.jobCount - left.jobCount || left.technology.localeCompare(right.technology),
    );
}

function boardConfidence(jobs: NormalizedJobV1[], boards: Map<string, JobBoardSourceV1>): number {
  if (jobs.length === 0) return 0;
  return Math.max(...jobs.map((job) => boards.get(job.boardId)?.relationshipConfidence ?? 0));
}

function signalConfidence(input: {
  jobs: NormalizedJobV1[];
  boards: Map<string, JobBoardSourceV1>;
}): number {
  const support = Math.min(0.25, Math.max(0, input.jobs.length - 1) * 0.05);
  const seniority = Math.min(
    0.15,
    input.jobs.filter((job) => SENIOR_LEVELS.has(job.seniority ?? "unknown")).length * 0.05,
  );
  const datedRatio =
    input.jobs.length === 0
      ? 0
      : input.jobs.filter((job) => job.publishedAt !== undefined || job.updatedAt !== undefined)
          .length / input.jobs.length;
  const dateQuality = datedRatio * 0.1;
  const relationship = boardConfidence(input.jobs, input.boards) * 0.1;
  const independentBoards = new Set(input.jobs.map((job) => job.boardId)).size;
  const corroboration = Math.min(0.05, Math.max(0, independentBoards - 1) * 0.025);
  const missingDatePenalty = (1 - datedRatio) * 0.2;
  const genericRatio =
    input.jobs.length === 0
      ? 0
      : input.jobs.filter((job) => job.sourceProviderId === "generic_careers_page").length /
        input.jobs.length;
  const genericPenalty = genericRatio * 0.2;
  const relationshipPenalty =
    Math.max(0, 0.6 - boardConfidence(input.jobs, input.boards)) * (0.2 / 0.6);
  return Math.max(
    0,
    Math.min(
      1,
      0.35 +
        support +
        seniority +
        dateQuality +
        relationship +
        corroboration -
        missingDatePenalty -
        genericPenalty -
        relationshipPenalty,
    ),
  );
}

function missionWords(request: DiscoveryRequestV1): Set<string> {
  return new Set(
    [
      request.description,
      request.subject.name,
      request.subject.description,
      ...(request.buyerHypotheses ?? []),
      ...(request.targetEntityTypes ?? []),
    ]
      .filter((value): value is string => Boolean(value))
      .join(" ")
      .toLowerCase()
      .split(/[^a-z0-9+#.]+/u)
      .filter((word) => word.length >= 3),
  );
}

function missionRelevance(
  request: DiscoveryRequestV1,
  concepts: string[],
): HiringSignalV1["missionRelevance"] {
  const words = missionWords(request);
  const matched = unique(
    concepts.filter((concept) => {
      const tokens = concept
        .toLowerCase()
        .split(/[^a-z0-9+#.]+/u)
        .filter((word) => word.length >= 3);
      return tokens.some((token) => words.has(token));
    }),
  );
  const score =
    concepts.length === 0 ? 0 : Math.min(1, matched.length / Math.min(3, concepts.length));
  return { relevant: matched.length > 0, matchedConcepts: matched, score };
}

function createSignal(input: {
  request: DiscoveryRequestV1;
  requestId: string;
  targetId: string;
  companyName: string;
  type: HiringSignalTypeV1;
  jobs: NormalizedJobV1[];
  boards: Map<string, JobBoardSourceV1>;
  observedFacts: string[];
  inference: string;
  ruleId: string;
  concepts: string[];
  observedAt: string;
  limitations?: string[];
}): HiringSignalV1 {
  const supportingJobIds = unique(input.jobs.map((job) => job.jobId));
  return {
    signalId: deterministicHiringSignalId({
      requestId: input.requestId,
      targetId: input.targetId,
      type: input.type,
      ruleId: input.ruleId,
      supportingJobIds,
    }),
    targetId: input.targetId,
    companyName: input.companyName,
    type: input.type,
    supportingJobIds,
    observedFacts: input.observedFacts,
    inference: input.inference,
    confidence: signalConfidence({ jobs: input.jobs, boards: input.boards }),
    evidenceCount: supportingJobIds.length,
    independentBoardCount: new Set(input.jobs.map((job) => job.boardId)).size,
    observedAt: input.observedAt,
    missionRelevance: missionRelevance(input.request, input.concepts),
    ruleId: input.ruleId,
    ruleVersion: HIRING_SIGNAL_RULES_VERSION,
    limitations: [
      ...(input.limitations ?? []),
      "This signal describes a current public hiring snapshot and does not prove budget, expansion, replacement hiring, or purchase intent.",
    ],
  };
}

export function analyzeHiringSignals(input: {
  request: DiscoveryRequestV1;
  jobCollection: JobCollectionArtifactV1;
  observedAt: string;
}): HiringSignalsArtifactV1 {
  const boards = new Map(input.jobCollection.boards.map((board) => [board.boardId, board]));
  const jobsByTarget = new Map<string, NormalizedJobV1[]>();
  for (const job of input.jobCollection.jobs) {
    const jobs = jobsByTarget.get(job.targetId) ?? [];
    jobs.push(job);
    jobsByTarget.set(job.targetId, jobs);
  }
  const companies: CompanyHiringSummaryV1[] = [];
  const signals: HiringSignalV1[] = [];

  for (const [targetId, jobs] of [...jobsByTarget.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    const companyName = jobs[0]?.companyName ?? "Unknown company";
    const counts = roleFamilyCounts(jobs);
    const technology = technologyCounts(jobs);
    const summary: CompanyHiringSummaryV1 = {
      targetId,
      companyName,
      ...(jobs[0]?.companyDomain === undefined ? {} : { companyDomain: jobs[0].companyDomain }),
      activeJobCount: jobs.length,
      datedJobCount: jobs.filter(
        (job) => job.publishedAt !== undefined || job.updatedAt !== undefined,
      ).length,
      seniorJobCount: jobs.filter((job) => SENIOR_LEVELS.has(job.seniority ?? "unknown")).length,
      roleFamilyCounts: counts,
      seniorityCounts: seniorityCounts(jobs),
      departments: unique(jobs.map((job) => job.department ?? "")),
      locations: unique(jobs.flatMap((job) => job.locations.map((location) => location.rawText))),
      workplaceTypes: unique(
        jobs.map((job) => job.workplaceType),
      ) as CompanyHiringSummaryV1["workplaceTypes"],
      repeatedTechnologies: technology,
      limitations: [
        "Counts represent current public postings observed during this run, not historical change.",
      ],
    };
    companies.push(summary);

    const leadership = jobs.filter((job) => LEADERSHIP_LEVELS.has(job.seniority ?? "unknown"));
    if (leadership.length > 0) {
      signals.push(
        createSignal({
          request: input.request,
          requestId: input.jobCollection.requestId,
          targetId,
          companyName,
          type: "leadership_hiring",
          jobs: leadership,
          boards,
          observedFacts: [
            `${String(leadership.length)} current public director, vice-president, or C-suite posting(s) were observed.`,
          ],
          inference:
            "The current public postings suggest leadership hiring activity in the represented functions.",
          ruleId: "leadership-hiring",
          concepts: unique(
            leadership.flatMap((job) => [job.roleFamily ?? "", job.department ?? "", job.title]),
          ),
          observedAt: input.observedAt,
        }),
      );
    }

    for (const [family, count] of Object.entries(counts) as Array<[RoleFamilyV1, number]>) {
      const familyJobs = jobs.filter((job) => (job.roleFamily ?? "unknown") === family);
      if (count >= 3 && count / jobs.length >= 0.2) {
        signals.push(
          createSignal({
            request: input.request,
            requestId: input.jobCollection.requestId,
            targetId,
            companyName,
            type: "department_hiring_concentration",
            jobs: familyJobs,
            boards,
            observedFacts: [
              `${String(count)} of ${String(jobs.length)} current postings are classified in the ${family} role family.`,
            ],
            inference: `The current public postings are consistent with concentrated hiring in ${family.replaceAll("_", " ")}.`,
            ruleId: `department-concentration:${family}`,
            concepts: [
              family.replaceAll("_", " "),
              ...familyJobs.map((job) => job.department ?? ""),
            ],
            observedAt: input.observedAt,
          }),
        );
      }
    }

    const dataJobs = jobs.filter((job) => job.roleFamily === "data_ai");
    if (
      dataJobs.length >= 2 ||
      dataJobs.some((job) => LEADERSHIP_LEVELS.has(job.seniority ?? "unknown"))
    ) {
      signals.push(
        createSignal({
          request: input.request,
          requestId: input.jobCollection.requestId,
          targetId,
          companyName,
          type: "data_ai_investment_possible",
          jobs: dataJobs,
          boards,
          observedFacts: [
            `${String(dataJobs.length)} current public data/AI role(s) meet the deterministic rule.`,
          ],
          inference: "The current hiring pattern may indicate investment in data or AI capacity.",
          ruleId: "data-ai-investment",
          concepts: [
            "data",
            "AI",
            ...technology
              .filter((item) =>
                dataJobs.some((job) =>
                  job.technologyMentions.some(
                    (mention) => mention.canonicalName === item.technology,
                  ),
                ),
              )
              .map((item) => item.technology),
          ],
          observedAt: input.observedAt,
        }),
      );
    }

    const securityJobs = jobs.filter((job) => job.roleFamily === "it_security");
    if (
      securityJobs.length >= 2 ||
      securityJobs.some((job) => LEADERSHIP_LEVELS.has(job.seniority ?? "unknown"))
    ) {
      signals.push(
        createSignal({
          request: input.request,
          requestId: input.jobCollection.requestId,
          targetId,
          companyName,
          type: "security_investment_possible",
          jobs: securityJobs,
          boards,
          observedFacts: [
            `${String(securityJobs.length)} current public IT/security role(s) meet the deterministic rule.`,
          ],
          inference: "The public postings may indicate investment in security or IT capacity.",
          ruleId: "security-investment",
          concepts: [
            "security",
            "IT",
            ...securityJobs.flatMap((job) =>
              job.technologyMentions.map((item) => item.canonicalName),
            ),
          ],
          observedAt: input.observedAt,
        }),
      );
    }

    for (const rule of BUILDOUT_RULES) {
      const familyJobs = jobs.filter((job) => job.roleFamily === rule.family);
      const locations = new Set(
        familyJobs.flatMap((job) =>
          job.locations.map((location) => location.rawText.toLowerCase()),
        ),
      );
      const leadershipCount = familyJobs.filter((job) =>
        LEADERSHIP_LEVELS.has(job.seniority ?? "unknown"),
      ).length;
      if (
        familyJobs.length >= 3 ||
        (familyJobs.length >= 2 && locations.size >= 2) ||
        (leadershipCount >= 1 && familyJobs.length >= 2)
      ) {
        signals.push(
          createSignal({
            request: input.request,
            requestId: input.jobCollection.requestId,
            targetId,
            companyName,
            type: rule.type,
            jobs: familyJobs,
            boards,
            observedFacts: [
              `${String(familyJobs.length)} current ${rule.label} posting(s) satisfy the deterministic count, location, or leadership rule.`,
            ],
            inference: `The current public postings may indicate a ${rule.label} capacity buildout.`,
            ruleId: rule.ruleId,
            concepts: [rule.label, ...familyJobs.map((job) => job.department ?? "")],
            observedAt: input.observedAt,
          }),
        );
      }
    }

    for (const repeated of technology) {
      const technologyJobs = jobs.filter((job) =>
        job.technologyMentions.some((mention) => mention.canonicalName === repeated.technology),
      );
      signals.push(
        createSignal({
          request: input.request,
          requestId: input.jobCollection.requestId,
          targetId,
          companyName,
          type: "technology_demand",
          jobs: technologyJobs,
          boards,
          observedFacts: [
            `${repeated.technology} appears explicitly in ${String(repeated.jobCount)} distinct current postings.`,
          ],
          inference: `Repeated public job requirements are consistent with current demand for ${repeated.technology}.`,
          ruleId: `technology-demand:${repeated.technology.toLowerCase().replace(/[^a-z0-9]+/gu, "-")}`,
          concepts: [repeated.technology],
          observedAt: input.observedAt,
        }),
      );
    }

    const locationSet = new Set(
      jobs.flatMap((job) => job.locations.map((location) => location.rawText.toLowerCase())),
    );
    if (jobs.length >= 3 && locationSet.size >= 2) {
      signals.push(
        createSignal({
          request: input.request,
          requestId: input.jobCollection.requestId,
          targetId,
          companyName,
          type: "geographic_hiring_spread",
          jobs,
          boards,
          observedFacts: [
            `${String(jobs.length)} current postings span ${String(locationSet.size)} distinct public location labels.`,
          ],
          inference: "The public postings show geographic hiring spread across multiple locations.",
          ruleId: "geographic-hiring-spread",
          concepts: [...locationSet],
          observedAt: input.observedAt,
          limitations: [
            "Without historical data, geographic spread is not confirmed geographic expansion.",
          ],
        }),
      );
    }

    const remoteJobs = jobs.filter((job) => job.workplaceType === "remote");
    if (remoteJobs.length >= 3 && remoteJobs.length / jobs.length >= 0.3) {
      signals.push(
        createSignal({
          request: input.request,
          requestId: input.jobCollection.requestId,
          targetId,
          companyName,
          type: "remote_hiring_pattern",
          jobs: remoteJobs,
          boards,
          observedFacts: [
            `${String(remoteJobs.length)} of ${String(jobs.length)} current postings are explicitly remote.`,
          ],
          inference: "The current public postings suggest a meaningful remote-hiring pattern.",
          ruleId: "remote-hiring-pattern",
          concepts: ["remote", ...remoteJobs.map((job) => job.roleFamily ?? "")],
          observedAt: input.observedAt,
        }),
      );
    }

    if (jobs.length >= 10) {
      signals.push(
        createSignal({
          request: input.request,
          requestId: input.jobCollection.requestId,
          targetId,
          companyName,
          type: "high_current_hiring_volume",
          jobs,
          boards,
          observedFacts: [
            `${String(jobs.length)} active public postings were observed in the current snapshot.`,
          ],
          inference:
            "The current public job-board snapshot shows a high volume of active postings.",
          ruleId: "high-current-hiring-volume",
          concepts: unique(jobs.map((job) => job.roleFamily ?? "")),
          observedAt: input.observedAt,
          limitations: ["No comparison to an earlier period is made."],
        }),
      );
    }

    for (const [family, count] of Object.entries(counts) as Array<[RoleFamilyV1, number]>) {
      const familyJobs = jobs.filter((job) => job.roleFamily === family);
      if (
        count >= 2 &&
        familyJobs.some((job) => LEADERSHIP_LEVELS.has(job.seniority ?? "unknown"))
      ) {
        signals.push(
          createSignal({
            request: input.request,
            requestId: input.jobCollection.requestId,
            targetId,
            companyName,
            type: "new_function_possible",
            jobs: familyJobs,
            boards,
            observedFacts: [
              `A leadership posting and at least one additional ${family.replaceAll("_", " ")} role were observed.`,
            ],
            inference: `The current public postings may indicate development of a ${family.replaceAll("_", " ")} function.`,
            ruleId: `new-function-possible:${family}`,
            concepts: [family.replaceAll("_", " ")],
            observedAt: input.observedAt,
            limitations: [
              "Without historical evidence, the function cannot be described as definitely new.",
            ],
          }),
        );
      }
    }
  }

  const orderedSignals = signals.sort(
    (left, right) =>
      left.targetId.localeCompare(right.targetId) ||
      left.type.localeCompare(right.type) ||
      left.signalId.localeCompare(right.signalId),
  );
  const familyTotals = new Map<RoleFamilyV1, number>();
  for (const company of companies) {
    for (const [family, count] of Object.entries(company.roleFamilyCounts) as Array<
      [RoleFamilyV1, number]
    >) {
      familyTotals.set(family, (familyTotals.get(family) ?? 0) + count);
    }
  }
  const repeatedTechnologies = unique(
    companies.flatMap((company) => company.repeatedTechnologies.map((item) => item.technology)),
  );
  const artifactWithoutId: Omit<HiringSignalsArtifactV1, "artifactId"> = {
    schemaVersion: "1.0",
    artifactKind: "hiring_signals.v1",
    requestId: input.jobCollection.requestId,
    jobCollectionArtifactId: input.jobCollection.artifactId,
    jobCollectionDigest: canonicalDigest(input.jobCollection),
    rulesVersion: HIRING_SIGNAL_RULES_VERSION,
    taxonomyVersion: ROLE_TAXONOMY_VERSION,
    technologyLexiconVersion: TECHNOLOGY_LEXICON_VERSION,
    companies,
    signals: orderedSignals,
    summary: {
      companiesAnalyzed: companies.length,
      signalsGenerated: orderedSignals.length,
      highConfidenceSignals: orderedSignals.filter((signal) => signal.confidence >= 0.75).length,
      mediumConfidenceSignals: orderedSignals.filter(
        (signal) => signal.confidence >= 0.5 && signal.confidence < 0.75,
      ).length,
      lowConfidenceSignals: orderedSignals.filter((signal) => signal.confidence < 0.5).length,
      dominantRoleFamilies: [...familyTotals.entries()]
        .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
        .slice(0, 5)
        .map(([family]) => family),
      repeatedTechnologies,
    },
    limitations: [
      "Hiring signals are deterministic interpretations of current public postings, not historical trend analysis.",
      "No signal proves budget, expansion, vendor replacement, approved projects, or purchase intent.",
    ],
    warnings: [],
  };
  return HiringSignalsArtifactV1Schema.parse({
    ...artifactWithoutId,
    artifactId: deterministicHiringSignalsId(artifactWithoutId),
  });
}
