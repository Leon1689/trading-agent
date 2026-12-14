export interface WatchlistFields {
  key: string;
  title: string;
  platform?: string;
  marketId?: string;
  symbol?: string;
}
export interface WatchlistRecord extends WatchlistFields {
  id: string;
  revision: number;
  removed: boolean;
  updatedAt?: string;
}
export interface WatchlistQuery {
  limit: number;
  offset: number;
}
export interface WatchlistPage {
  items: WatchlistRecord[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}
export interface WatchlistContext {
  actor: string;
  allowedScopes?: readonly string[];
  signal?: AbortSignal;
}
export interface WatchlistDependencies {
  records: {
    get(id: string): WatchlistRecord | null;
    save(
      id: string,
      value: WatchlistFields & { removed: boolean },
      revision: number,
    ): WatchlistRecord;
    search(query: WatchlistQuery): WatchlistPage;
  };
  transaction<T>(work: () => T): T;
  audit(input: { operation: string; id: string; revision: number; actor: string }): void;
}
