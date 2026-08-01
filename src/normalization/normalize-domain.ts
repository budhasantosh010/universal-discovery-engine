export function normalizeDomain(url: string): string {
  return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
}
