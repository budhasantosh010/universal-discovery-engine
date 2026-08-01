export interface ArchitectureBenchmarkMetrics {
  contractValid: boolean;
  expectedFixtureRecall: number;
  relevantFixturePrecision: number;
  deduplicationCorrect: boolean;
  sourceZoneDiversity: number;
  coverageGapDisclosure: boolean;
  stableOutputOrdering: boolean;
}
