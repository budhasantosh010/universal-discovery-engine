import type { LiveProviderId } from "../config/index.js";
import type { LiveProviderExecutionRecordV1 } from "./live-provider-execution-record.js";

export class LiveProviderExecutionStore {
  readonly #records: LiveProviderExecutionRecordV1[] = [];
  readonly #warnings: string[] = [];

  record(record: LiveProviderExecutionRecordV1): void {
    this.#records.push(structuredClone(record));
  }

  warning(message: string): void {
    if (message.trim().length > 0) this.#warnings.push(message.trim());
  }

  list(): LiveProviderExecutionRecordV1[] {
    return structuredClone(this.#records);
  }

  warnings(): string[] {
    return [...new Set(this.#warnings)];
  }

  latest(providerId: LiveProviderId, queryId: string): LiveProviderExecutionRecordV1 | undefined {
    return this.#records
      .toReversed()
      .find((record) => record.providerId === providerId && record.queryId === queryId);
  }
}
