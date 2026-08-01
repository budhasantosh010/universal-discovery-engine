import type { DiscoveryRequestV1 } from "../contracts/index.js";

function unique(values: string[] | undefined): string[] | undefined {
  if (!values) return undefined;
  const normalized = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  return normalized.length > 0 ? normalized : undefined;
}

export function normalizeDiscoveryRequest(request: DiscoveryRequestV1): DiscoveryRequestV1 {
  const targetEntityTypes = unique(request.targetEntityTypes);
  const buyerHypotheses = unique(request.buyerHypotheses);
  const languages = unique(request.languages);
  const exclusions = unique(request.exclusions);
  const domainPackIds = unique(request.domainPackIds);

  return {
    ...request,
    description: request.description.replace(/\s+/g, " ").trim(),
    subject: {
      ...request.subject,
      ...(request.subject.name ? { name: request.subject.name.replace(/\s+/g, " ").trim() } : {}),
      description: request.subject.description.replace(/\s+/g, " ").trim(),
    },
    ...(targetEntityTypes ? { targetEntityTypes } : {}),
    ...(buyerHypotheses ? { buyerHypotheses } : {}),
    ...(languages ? { languages } : {}),
    ...(exclusions ? { exclusions } : {}),
    ...(domainPackIds ? { domainPackIds } : {}),
  };
}
