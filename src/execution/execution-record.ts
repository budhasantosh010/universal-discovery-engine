import type { ProviderCategory, SearchMethod, SourceZone } from "../contracts/index.js";
import type { LiveProviderExecutionRecordV1 } from "./live-provider-execution-record.js";

export interface ExecutionRecordV1 {
  executionId: string;
  planId: string;
  providerId?: string;
  providerCategory?: ProviderCategory;
  sourceZone: SourceZone;
  searchMethod: SearchMethod;
  query: string;
  startedAt: string;
  completedAt: string;
  success: boolean;
  resultCount: number;
  estimatedCost: number;
  attempts?: number;
  statusCode?: number;
  rateLimited?: boolean;
  providerUsage?: NonNullable<LiveProviderExecutionRecordV1["providerUsage"]>;
  error?: { code: string; message: string };
}
