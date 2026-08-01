import type { DiscoveryProvider } from "./discovery-provider.js";

export class ProviderRegistry {
  private readonly providers = new Map<string, DiscoveryProvider>();

  constructor(providers: DiscoveryProvider[] = []) {
    for (const provider of providers) this.register(provider);
  }

  register(provider: DiscoveryProvider): void {
    if (this.providers.has(provider.id)) throw new Error(`Duplicate provider: ${provider.id}`);
    this.providers.set(provider.id, provider);
  }

  get(id: string): DiscoveryProvider | undefined {
    return this.providers.get(id);
  }

  list(): DiscoveryProvider[] {
    return [...this.providers.values()];
  }
}
