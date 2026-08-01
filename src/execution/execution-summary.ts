import type { ExecutionRecordV1 } from "./execution-record.js";

export function summarizeExecutions(records: ExecutionRecordV1[]) {
  return {
    executed: records.length,
    succeeded: records.filter((record) => record.success).length,
    failed: records.filter((record) => !record.success).length,
    results: records.reduce((sum, record) => sum + record.resultCount, 0),
    estimatedCost: records.reduce((sum, record) => sum + record.estimatedCost, 0),
  };
}
