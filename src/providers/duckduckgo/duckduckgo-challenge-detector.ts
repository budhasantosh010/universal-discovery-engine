const CHALLENGE_MARKERS = [
  "captcha",
  "automated queries",
  "unusual traffic",
  "anomaly detected",
  "please verify you are a human",
  "bots use duckduckgo too",
  "challenge-form",
];

export function duckDuckGoChallengeDetected(html: string): boolean {
  const normalized = html.toLowerCase();
  return CHALLENGE_MARKERS.some((marker) => normalized.includes(marker));
}
