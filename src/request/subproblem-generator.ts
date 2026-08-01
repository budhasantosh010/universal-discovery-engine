import type { DiscoveryRequestV1, SearchSubproblemV1 } from "../contracts/index.js";

const CUSTOMER_SUBPROBLEMS: Omit<SearchSubproblemV1, "id">[] = [
  {
    label: "Direct intent",
    objective: "Find explicit demand or purchase language",
    signalIntent: "direct_purchase",
    preferredSourceZones: ["general_web", "forums_communities"],
    negative: false,
  },
  {
    label: "Hiring and procurement",
    objective: "Find active hiring or procurement signals",
    signalIntent: "hiring",
    preferredSourceZones: ["job_boards", "procurement_tenders"],
    negative: false,
  },
  {
    label: "Complaints and workarounds",
    objective: "Find pain, complaints, or manual workarounds",
    signalIntent: "complaint",
    preferredSourceZones: ["review_sites", "forums_communities"],
    negative: false,
  },
  {
    label: "Directories",
    objective: "Find relevant entity directories",
    signalIntent: "general_relevance",
    preferredSourceZones: ["business_directories", "company_websites"],
    negative: false,
  },
  {
    label: "Disconfirming evidence",
    objective: "Find evidence that contradicts active need",
    signalIntent: "negative_evidence",
    preferredSourceZones: ["company_websites", "news_media"],
    negative: true,
  },
];

const PROCUREMENT_SUBPROBLEMS: Omit<SearchSubproblemV1, "id">[] = [
  {
    label: "Procurement portals",
    objective: "Identify official procurement portals",
    signalIntent: "procurement",
    preferredSourceZones: ["procurement_tenders", "rfp_award_databases"],
    negative: false,
  },
  {
    label: "Current tenders",
    objective: "Find current relevant tenders",
    signalIntent: "procurement",
    preferredSourceZones: ["procurement_tenders"],
    negative: false,
  },
  {
    label: "Awards and budgets",
    objective: "Find award and budget evidence",
    signalIntent: "general_relevance",
    preferredSourceZones: ["rfp_award_databases", "funding_grants_budgets"],
    negative: false,
  },
  {
    label: "Departments",
    objective: "Find responsible departments",
    signalIntent: "general_relevance",
    preferredSourceZones: ["public_records", "company_websites"],
    negative: false,
  },
  {
    label: "Disconfirming evidence",
    objective: "Find closed or awarded opportunities",
    signalIntent: "negative_evidence",
    preferredSourceZones: ["rfp_award_databases"],
    negative: true,
  },
];

export function generateSubproblems(request: DiscoveryRequestV1): SearchSubproblemV1[] {
  const templates =
    request.goal === "procurement_discovery" ? PROCUREMENT_SUBPROBLEMS : CUSTOMER_SUBPROBLEMS;
  return templates.map((template, index) => ({
    ...template,
    id: `${request.requestId ?? "request"}_sub_${String(index + 1)}`,
  }));
}
