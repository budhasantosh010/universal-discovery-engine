export interface ExecutionErrorV1 {
  executionId: string;
  planId: string;
  providerId?: string;
  code: string;
  message: string;
}
