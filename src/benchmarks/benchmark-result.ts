import type { ArchitectureBenchmarkMetrics } from "./benchmark-metrics.js";

export interface ArchitectureBenchmarkResult {
  caseId: string;
  passed: boolean;
  metrics: ArchitectureBenchmarkMetrics;
  failures: string[];
}
