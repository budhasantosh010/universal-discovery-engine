export interface DiscoveryIdGenerator {
  next(prefix: string): string;
}

export class SequentialIdGenerator implements DiscoveryIdGenerator {
  private value = 0;
  next(prefix: string): string {
    this.value += 1;
    return `${prefix}_${String(this.value).padStart(4, "0")}`;
  }
}
