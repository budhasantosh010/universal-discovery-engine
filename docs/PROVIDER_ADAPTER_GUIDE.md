# Provider adapter guide

A provider implements `DiscoveryProvider`, declares a category and `ProviderCapabilityV1`, and returns `RawSearchResultV1` records.

Provider rules:

1. Never make undeclared network calls.
2. Never silently change provider preference or discovery mode.
3. Preserve query, provider, source-zone, and method provenance.
4. Throw structured `ProviderError` values with stable codes.
5. Return provider-specific payload only in optional `raw`.
6. Do not score buyer intent or identify contacts.
7. Add capability, selector, failure, normalization, and contract tests.

Only `fixture_search_provider` exists in this milestone. Live adapters remain future work and require explicit approval.
