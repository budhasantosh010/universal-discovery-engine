export class ProviderError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly providerId?: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}
