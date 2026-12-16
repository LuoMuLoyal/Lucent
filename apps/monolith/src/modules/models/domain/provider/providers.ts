import type {
  ProviderPatch,
  ProviderRecord,
  ProviderWrite,
  StoredCursor,
} from './provider.js';

export abstract class ProviderRepository {
  abstract list(
    userId: string,
    limit: number,
    cursor: StoredCursor | null,
  ): Promise<ProviderRecord[]>;
  abstract findOwned(
    userId: string,
    id: string,
  ): Promise<ProviderRecord | null>;
  abstract create(input: ProviderWrite): Promise<ProviderRecord>;
  abstract update(
    userId: string,
    id: string,
    patch: ProviderPatch,
  ): Promise<ProviderRecord | null>;
  abstract delete(userId: string, id: string): Promise<boolean>;
}
