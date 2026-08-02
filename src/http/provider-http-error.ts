export class ProviderHttpError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: {
      providerId: string;
      attempts: number;
      retryable: boolean;
      rateLimited: boolean;
      statusCode?: number;
      retryAfterMs?: number;
    },
  ) {
    super(message);
    this.name = "ProviderHttpError";
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      providerId: this.details.providerId,
      attempts: this.details.attempts,
      retryable: this.details.retryable,
      rateLimited: this.details.rateLimited,
      ...(this.details.statusCode === undefined ? {} : { statusCode: this.details.statusCode }),
    };
  }
}
