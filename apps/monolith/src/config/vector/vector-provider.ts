/**
 * Lucent-owned passage vector backend selection (`VECTOR_PROVIDER`).
 * Independent of LightRAG's `LIGHTRAG_VECTOR_STORAGE` in infra/lightrag/.env.
 */
export const VECTOR_PROVIDER_CHOICES = [
  'pgvector',
  'milvus',
  'qdrant',
  'chroma',
  'none',
] as const;

export type VectorProviderChoice = (typeof VECTOR_PROVIDER_CHOICES)[number];

export function normalizeVectorProvider(value: string): VectorProviderChoice {
  switch (value.trim()) {
    case 'milvus':
    case 'qdrant':
    case 'chroma':
    case 'none':
    case 'pgvector':
      return value.trim() as VectorProviderChoice;
    default:
      return 'pgvector';
  }
}
