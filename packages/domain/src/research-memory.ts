export interface ResearchMemoryEntry {
  id: string;
  version: number;
  category: 'OUTPUT' | 'RESEARCH' | 'WHEEL' | 'RISK';
  text: string;
  source: { kind: 'USER_ENTRY'; note: string; capturedAt: string };
  createdAt: string;
  updatedAt: string;
}
export interface ResearchMemoryBook {
  id: 'personal';
  revision: number;
  entries: ResearchMemoryEntry[];
  updatedAt?: string;
}
export interface ResearchMemoryContext {
  revision: number;
  entries: ResearchMemoryEntry[];
}
export interface ResearchMemoryAuthority {
  authority: string;
  allowedScopes?: readonly string[];
  signal?: AbortSignal;
}
export interface ResearchMemoryPorts {
  records: {
    get(): ResearchMemoryBook;
    save(entries: ResearchMemoryEntry[], revision: number): ResearchMemoryBook;
  };
  transaction<T>(work: () => T): T;
  audit(event: { operation: string; entryId: string; version: number; bookRevision: number }): void;
  now(): number;
  newId(): string;
}
