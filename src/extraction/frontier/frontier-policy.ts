export const FRONTIER_SCORING_WEIGHTS = Object.freeze({
  queryMatch: 0.25,
  sourceCredibility: 0.15,
  freshness: 0.1,
  entitySpecificity: 0.15,
  signalStrength: 0.2,
  novelty: 0.15,
  extractionCostPenalty: 0.1,
  platformRiskPenalty: 0.15,
  duplicationPenalty: 0.1,
});

export const MANUAL_ONLY_HOSTS = new Set([
  "linkedin.com",
  "www.linkedin.com",
  "facebook.com",
  "www.facebook.com",
  "instagram.com",
  "www.instagram.com",
  "x.com",
  "twitter.com",
  "www.twitter.com",
  "tiktok.com",
  "www.tiktok.com",
]);

export const BLOCKED_PATH_EXTENSIONS = [
  ".pdf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".zip",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".mp3",
  ".mp4",
  ".mov",
] as const;
