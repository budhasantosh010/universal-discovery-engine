export class ProviderError extends Error {
  constructor(
    readonly code: "NO_COMPATIBLE_PROVIDER" | "PROVIDER_FAILURE" | "MALFORMED_PROVIDER_RESULT",
    message: string,
    readonly providerId?: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}
