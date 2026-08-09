export class YouTubeAdapterError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "YouTubeAdapterError";
  }
}

export function safeYouTubeFailure(error: unknown): { code: string; message: string } {
  if (error instanceof YouTubeAdapterError) return { code: error.code, message: error.message };
  if (error instanceof Error)
    return { code: "YOUTUBE_UNKNOWN_FAILURE", message: error.message.slice(0, 500) };
  return { code: "YOUTUBE_UNKNOWN_FAILURE", message: "Unknown YouTube adapter failure." };
}
