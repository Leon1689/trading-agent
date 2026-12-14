export interface OptionContractQuery {
  symbol: string;
  expiration: string;
  right: 'CALL' | 'PUT';
  strike: string;
  underlyingConid?: number;
}

export interface UnderlyingCandidate {
  conid: number;
  symbol: string;
  description: string | null;
}

export interface OptionContractCandidate {
  conid: number;
  symbol: string;
  expiration: string;
  right: 'CALL' | 'PUT';
  strike: string;
  multiplier: number | null;
  currency: string | null;
  tradingClass: string | null;
}

export interface OptionContractCandidates {
  kind: 'OPTION';
  query: Omit<OptionContractQuery, 'underlyingConid'> & { underlyingConid: number | null };
  underlyings: UnderlyingCandidate[];
  contracts: OptionContractCandidate[];
  filteredCount: number;
  source: 'IBKR';
  receivedAt: string;
  selectionRequired: true;
}

export interface OptionContractLookupPorts {
  search(symbol: string, signal?: AbortSignal): Promise<UnderlyingCandidate[]>;
  options(
    input: OptionContractQuery & { underlyingConid: number; month: string },
    signal?: AbortSignal,
  ): Promise<OptionContractCandidate[]>;
  now(): number;
}
