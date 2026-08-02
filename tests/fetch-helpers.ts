export function fetchInputUrl(input: Parameters<typeof fetch>[0] | undefined): string {
  if (input === undefined) throw new Error("Expected a fetch input.");
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

export function fetchBodyText(body: RequestInit["body"]): string {
  return typeof body === "string" ? body : "";
}
