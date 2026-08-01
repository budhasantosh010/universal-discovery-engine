import type { SourceAtlasEntryV1 } from "./source-atlas-entry.js";

export class SourceAtlas {
  constructor(readonly entries: SourceAtlasEntryV1[]) {}
}
