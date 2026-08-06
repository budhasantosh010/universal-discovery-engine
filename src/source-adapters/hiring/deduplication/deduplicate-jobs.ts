import type { NormalizedJobV1 } from "../../contracts/hiring.js";

const PROVIDER_PRIORITY: Record<NormalizedJobV1["sourceProviderId"], number> = {
  greenhouse_public_jobs: 7,
  ashby_public_jobs: 7,
  lever_public_jobs: 7,
  workable_public_jobs: 7,
  smartrecruiters_posting_api: 7,
  jobposting_jsonld: 5,
  generic_careers_page: 2,
};

function normalize(value: string | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

function locationKey(job: NormalizedJobV1): string {
  return job.locations
    .map((location) =>
      [location.city, location.region, location.country, location.rawText]
        .map(normalize)
        .filter(Boolean)
        .join("|"),
    )
    .sort()
    .join(";");
}

function keys(job: NormalizedJobV1): string[] {
  return [
    ...(job.sourceNativeId === undefined
      ? []
      : [`native:${job.sourceProviderId}:${job.boardId}:${job.sourceNativeId}`]),
    `job-url:${job.jobUrl}`,
    ...(job.applicationUrl === undefined ? [] : [`application-url:${job.applicationUrl}`]),
    `composite:${normalize(job.companyDomain ?? job.companyName)}:${normalize(job.title)}:${normalize(job.department)}:${locationKey(job)}:${job.descriptionHash ?? ""}`,
  ];
}

function canConservativelyMerge(left: NormalizedJobV1, right: NormalizedJobV1): boolean {
  if (
    normalize(left.companyDomain ?? left.companyName) !==
    normalize(right.companyDomain ?? right.companyName)
  )
    return false;
  if (normalize(left.title) !== normalize(right.title)) return false;
  if (normalize(left.department) !== normalize(right.department)) return false;
  if (locationKey(left) !== locationKey(right)) return false;
  if (
    left.descriptionHash !== undefined &&
    right.descriptionHash !== undefined &&
    left.descriptionHash !== right.descriptionHash
  )
    return false;
  return true;
}

function richerText(left: string | undefined, right: string | undefined): string | undefined {
  if (left === undefined) return right;
  if (right === undefined) return left;
  return right.length > left.length ? right : left;
}

function prefer(left: NormalizedJobV1, right: NormalizedJobV1): [NormalizedJobV1, NormalizedJobV1] {
  const leftPriority = PROVIDER_PRIORITY[left.sourceProviderId];
  const rightPriority = PROVIDER_PRIORITY[right.sourceProviderId];
  if (rightPriority > leftPriority) return [right, left];
  if (rightPriority < leftPriority) return [left, right];
  const leftRichness = Object.values(left).filter((value) => value !== undefined).length;
  const rightRichness = Object.values(right).filter((value) => value !== undefined).length;
  return rightRichness > leftRichness ? [right, left] : [left, right];
}

function merge(left: NormalizedJobV1, right: NormalizedJobV1): NormalizedJobV1 {
  const [primary, secondary] = prefer(left, right);
  const provenance = [...primary.provenance];
  for (const item of secondary.provenance) {
    if (
      !provenance.some(
        (existing) =>
          existing.providerId === item.providerId &&
          existing.boardId === item.boardId &&
          existing.sourceNativeId === item.sourceNativeId &&
          existing.sourceUrl === item.sourceUrl,
      )
    ) {
      provenance.push(item);
    }
  }
  const technologies = [...primary.technologyMentions];
  for (const mention of secondary.technologyMentions) {
    if (
      !technologies.some(
        (existing) =>
          existing.canonicalName === mention.canonicalName &&
          existing.sourceField === mention.sourceField,
      )
    ) {
      technologies.push(mention);
    }
  }
  const skills = [...primary.skillMentions];
  for (const mention of secondary.skillMentions) {
    if (
      !skills.some(
        (existing) =>
          existing.canonicalName === mention.canonicalName &&
          existing.sourceField === mention.sourceField,
      )
    ) {
      skills.push(mention);
    }
  }
  const locations = [...primary.locations];
  for (const location of secondary.locations) {
    const key = [location.rawText, location.city, location.region, location.country]
      .join("|")
      .toLowerCase();
    if (
      !locations.some(
        (existing) =>
          [existing.rawText, existing.city, existing.region, existing.country]
            .join("|")
            .toLowerCase() === key,
      )
    ) {
      locations.push(location);
    }
  }
  const conflicts: string[] = [];
  if (
    primary.publishedAt !== undefined &&
    secondary.publishedAt !== undefined &&
    primary.publishedAt !== secondary.publishedAt
  ) {
    conflicts.push(
      "Duplicate sources supplied different publication dates; the preferred provider date was retained.",
    );
  }
  if (
    primary.compensation !== undefined &&
    secondary.compensation !== undefined &&
    JSON.stringify(primary.compensation) !== JSON.stringify(secondary.compensation)
  ) {
    conflicts.push(
      "Duplicate sources supplied different public compensation fields; the preferred provider value was retained.",
    );
  }
  return {
    ...primary,
    ...(primary.sourceNativeId === undefined && secondary.sourceNativeId !== undefined
      ? { sourceNativeId: secondary.sourceNativeId }
      : {}),
    ...(richerText(primary.descriptionText, secondary.descriptionText) === undefined
      ? {}
      : {
          descriptionText: richerText(primary.descriptionText, secondary.descriptionText),
          descriptionHash:
            richerText(primary.descriptionText, secondary.descriptionText) ===
            primary.descriptionText
              ? primary.descriptionHash
              : secondary.descriptionHash,
        }),
    ...(richerText(primary.department, secondary.department) === undefined
      ? {}
      : { department: richerText(primary.department, secondary.department) }),
    ...(richerText(primary.team, secondary.team) === undefined
      ? {}
      : { team: richerText(primary.team, secondary.team) }),
    ...(richerText(primary.function, secondary.function) === undefined
      ? {}
      : { function: richerText(primary.function, secondary.function) }),
    ...(primary.employmentType === undefined && secondary.employmentType !== undefined
      ? { employmentType: secondary.employmentType }
      : {}),
    ...(primary.compensation === undefined && secondary.compensation !== undefined
      ? { compensation: secondary.compensation }
      : {}),
    ...(primary.publishedAt === undefined && secondary.publishedAt !== undefined
      ? { publishedAt: secondary.publishedAt }
      : {}),
    ...(primary.updatedAt === undefined && secondary.updatedAt !== undefined
      ? { updatedAt: secondary.updatedAt }
      : {}),
    ...(primary.validThrough === undefined && secondary.validThrough !== undefined
      ? { validThrough: secondary.validThrough }
      : {}),
    ...(primary.applicationUrl === undefined && secondary.applicationUrl !== undefined
      ? { applicationUrl: secondary.applicationUrl }
      : {}),
    workplaceType:
      primary.workplaceType === "unspecified" ? secondary.workplaceType : primary.workplaceType,
    locations: locations.slice(0, 25),
    technologyMentions: technologies.slice(0, 100),
    skillMentions: skills.slice(0, 250),
    provenance: provenance.slice(0, 100),
    limitations: [
      ...new Set([
        ...primary.limitations,
        ...secondary.limitations,
        ...conflicts,
        "Duplicate public job records were merged without dropping source provenance.",
      ]),
    ],
  };
}

export interface JobDeduplicationResult {
  jobs: NormalizedJobV1[];
  duplicatesRemoved: number;
}

export function deduplicateJobs(input: NormalizedJobV1[]): JobDeduplicationResult {
  const groups: NormalizedJobV1[] = [];
  const keyToIndex = new Map<string, number>();
  let duplicatesRemoved = 0;
  for (const job of input) {
    let index = keys(job)
      .map((key) => keyToIndex.get(key))
      .find((value) => value !== undefined);
    if (index === undefined) {
      index = groups.findIndex((candidate) => canConservativelyMerge(candidate, job));
      if (index < 0) index = undefined;
    }
    if (index === undefined) {
      const newIndex = groups.length;
      groups.push(job);
      keys(job).forEach((key) => keyToIndex.set(key, newIndex));
      continue;
    }
    const existing = groups[index];
    if (existing === undefined) {
      throw new Error("JOB_NORMALIZATION_FAILED: deduplication group was missing.");
    }
    const merged = merge(existing, job);
    groups[index] = merged;
    duplicatesRemoved += 1;
    keys(merged).forEach((key) => keyToIndex.set(key, index));
  }
  return {
    jobs: groups.sort(
      (left, right) =>
        left.companyName.localeCompare(right.companyName) ||
        left.title.localeCompare(right.title) ||
        left.jobUrl.localeCompare(right.jobUrl),
    ),
    duplicatesRemoved,
  };
}
