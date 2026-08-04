export interface ExtractionErrorDetails {
  retryable?: boolean;
  statusCode?: number;
  retryAfterMs?: number;
  safeFailureMessage?: string;
}

export class ExtractionError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: ExtractionErrorDetails = {},
  ) {
    super(message);
    this.name = "ExtractionError";
  }
}

export function safeExtractionMessage(error: unknown): string {
  if (error instanceof ExtractionError) return error.message;
  return "The public page could not be extracted safely.";
}
