const CHALLENGE_MARKERS = [
  "captcha",
  "verify you are human",
  "unusual traffic",
  "automated requests",
  "access denied",
  "challenge",
  "blocked request",
];

export function startpageChallengeDetected(html: string): boolean {
  const normalized = html.toLowerCase();
  return CHALLENGE_MARKERS.some((marker) => normalized.includes(marker));
}
