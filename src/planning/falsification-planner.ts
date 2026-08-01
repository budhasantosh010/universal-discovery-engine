export interface FalsificationPlanV1 {
  hypothesis: string;
  negativeQueries: string[];
  failureCondition: string;
}

export function buildFalsificationPlan(subject: string, buyers: string[]): FalsificationPlanV1 {
  const buyer = buyers[0] ?? "organization";
  return {
    hypothesis: `${buyer} has an active need for ${subject}`,
    negativeQueries: [
      `${buyer} already has internal team ${subject}`,
      `${buyer} signed long-term vendor ${subject}`,
      `${buyer} stopped using ${subject}`,
      `${buyer} closed relevant department`,
    ],
    failureCondition:
      "Credible current evidence shows the need is already resolved, cancelled, or contradicted.",
  };
}
