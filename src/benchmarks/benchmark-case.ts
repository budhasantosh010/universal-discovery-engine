export interface ArchitectureBenchmarkCase {
  id: string;
  requestPath: string;
  expectedDomainPackId: string;
  expectedMinimumResults: number;
}
