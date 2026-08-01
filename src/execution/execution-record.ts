import type { ProviderCategory, SearchMethod, SourceZone } from "../contracts/index.js";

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
  error?: { code: string; message: string };
}
