const SENSITIVE_KEYS = new Set([
  "authorization",
  "x-subscription-token",
  "discovery_tavily_api_key",
  "discovery_brave_api_key",
  "headers",
]);

export function redactSensitiveString(value: string, secrets: readonly string[] = []): string {
  let redacted = value.replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]");
  for (const secret of secrets) {
    if (secret.length > 0) redacted = redacted.split(secret).join("[REDACTED]");
  }
  return redacted;
}

export function redactSensitiveValue(value: unknown, secrets: readonly string[] = []): unknown {
  if (typeof value === "string") return redactSensitiveString(value, secrets);
  if (Array.isArray(value)) return value.map((entry) => redactSensitiveValue(entry, secrets));
  if (value === null || typeof value !== "object") return value;
  const redacted: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    redacted[key] = SENSITIVE_KEYS.has(key.toLowerCase())
      ? "[REDACTED]"
      : redactSensitiveValue(entry, secrets);
  }
  return redacted;
}

export function safeErrorMessage(error: unknown, secrets: readonly string[] = []): string {
  const message = error instanceof Error ? error.message : String(error);
  return redactSensitiveString(message, secrets);
}
