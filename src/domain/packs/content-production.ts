import { createIndustryPack } from "../pack-factory.js";

export const contentProductionPack = createIndustryPack({
  id: "content-production",
  label: "Content production",
  vocabulary: ["video editing", "podcast", "post-production", "content operations"],
  entityTypes: ["agency", "media_company", "creator_business"],
  buyers: ["Head of Content", "Head of Production", "Founder"],
  users: ["Editor", "Producer", "Content Operations Lead"],
  pains: ["editing backlog", "slow turnaround", "capacity"],
  triggers: ["hiring editor", "new content series", "production expansion"],
  competitors: ["editing agency", "freelancer"],
  workarounds: ["manual handoff", "freelance roster"],
  exclusions: ["full internal team", "long-term vendor"],
  sourceZones: ["forums_communities", "job_boards", "company_websites", "review_sites"],
});
