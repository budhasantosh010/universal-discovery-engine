import type { SourceZone } from "../contracts/index.js";
import type { SourceAtlasEntryV1 } from "./source-atlas-entry.js";

export function filterSourceAtlas(
  entries: SourceAtlasEntryV1[],
  packIds: string[],
  zones: SourceZone[],
): SourceAtlasEntryV1[] {
  return entries.filter(
    (entry) =>
      zones.includes(entry.sourceZone) &&
      (entry.supportedDomainPackIds.some((id) => packIds.includes(id)) ||
        entry.supportedDomainPackIds.includes("generic-business")),
  );
}
