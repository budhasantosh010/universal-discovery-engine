export interface DiscoveryClock {
  now(): string;
}

export const systemDiscoveryClock: DiscoveryClock = {
  now: () => new Date().toISOString(),
};
