import { FIXTURE_SOURCE_ATLAS } from "./fixture-source-atlas.js";
import type { SourceAtlasEntryV1 } from "./source-atlas-entry.js";

export class SourceAtlasRegistry {
  private readonly entries = new Map<string, SourceAtlasEntryV1>();

  constructor(entries: SourceAtlasEntryV1[] = FIXTURE_SOURCE_ATLAS) {
    for (const entry of entries) this.entries.set(entry.id, entry);
  }

  list(): SourceAtlasEntryV1[] {
    return [...this.entries.values()];
  }
}
