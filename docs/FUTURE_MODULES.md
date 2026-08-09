# Future modules — reserved, not implemented

- semantic compiler;
- ontology;
- embeddings interface;
- knowledge graph;
- dynamic unknown-domain pack builder;
- selective public-page fetcher;
- crawl frontier;
- Crawl4AI integration;
- deep extraction;
- source-specific adapters for Reddit, YouTube, GitHub, job boards, procurement, maps, reviews, and PDFs;
- SearXNG deployment;
- source lineage;
- claim extraction;
- contradiction detection;
- recursive expansion;
- information-gain planning;
- learned provider routing;
- contact enrichment;
- explicit V1-to-V2 compatibility adapter.

These are extension points, not blanket current-runtime behavior. The list predates later C1 work: selected public-page extraction, structured document parsing, public hiring, Reddit community intelligence, GitHub developer intelligence, YouTube video/transcript intelligence, and the C1-J.5 universal `specialized` source framework are now implemented under their own bounded contracts.

C1-J.5 does not authorize a top-level `research` family. Tech/AI is only Pack #1 inside `specialized`; future specialist packs may add regulated/industry-specific source descriptors without changing the family boundary. Future work may expand the trusted data-only pack registry, but downloaded content may never self-register executable adapters or arbitrary follow-up URLs.

Still-future items include OCR implementation, browser/JavaScript rendering, arbitrary recursive/full-domain crawling, learned routing, contact enrichment, outreach, monitoring/scheduling, and C1-JF/later milestones.
