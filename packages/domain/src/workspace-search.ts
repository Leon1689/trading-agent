export type SearchKind = 'CHAT' | 'STRATEGY' | 'NOTIFICATION';
export interface SearchInput {
  query: string;
  kinds: SearchKind[];
  allowedScopes: string[];
  includeArchived: boolean;
  includeDeleted: boolean;
  limit: number;
  offset: number;
}
export interface SearchDocument {
  kind: SearchKind;
  id: string;
  title: string;
  text: string;
  updatedAt: string | null;
  requiredScopes: readonly string[];
  archived: boolean;
  deleted: boolean;
}
export interface SearchHit {
  kind: SearchKind;
  id: string;
  title: string;
  excerpt: string;
  updatedAt: string | null;
}
export interface SearchResult {
  items: SearchHit[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  complete: boolean;
}
export interface SearchPorts {
  read(
    kind: SearchKind,
    selectedAccountId?: string | null,
  ): { items: readonly SearchDocument[]; complete: boolean };
}
