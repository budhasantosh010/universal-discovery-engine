import type { SearchResultsArtifactV2 } from "../contracts/index.js";
import { writeJsonAtomically } from "./write-json-atomically.js";

export async function writeArtifactAtomically(
  path: string,
  artifact: SearchResultsArtifactV2,
): Promise<void> {
  await writeJsonAtomically(path, artifact);
}
