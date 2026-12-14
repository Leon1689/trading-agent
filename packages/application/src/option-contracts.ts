import {
  OptionContractCandidatesSchema,
  OptionContractQuerySchema,
} from '../../contracts/src/option-contracts.ts';
import type {
  OptionContractCandidates,
  OptionContractLookupPorts,
  OptionContractQuery,
} from '../../domain/src/option-contracts.ts';

const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
function checkpoint(context: { signal?: AbortSignal; assertCurrent?(): void }): void {
  context.signal?.throwIfAborted();
  context.assertCurrent?.();
}
function mismatch(message: string): Error & { code: string; status: number } {
  return Object.assign(new Error(message), { code: 'CONTRACT_MISMATCH', status: 409 });
}

/** Lookup never edits a draft, chooses an option conid, previews or submits an order. */
export async function lookupOptionContracts(
  rawInput: OptionContractQuery,
  context: { signal?: AbortSignal; assertCurrent?(): void },
  ports: OptionContractLookupPorts,
): Promise<OptionContractCandidates> {
  const input = OptionContractQuerySchema.parse(rawInput);
  checkpoint(context);
  const matches = (await ports.search(input.symbol, context.signal)).filter(
    (row) => row.symbol === input.symbol,
  );
  checkpoint(context);
  const distinct = new Map(matches.map((row) => [row.conid, row]));
  const underlyings = [...distinct.values()];
  const underlyingConid =
    input.underlyingConid ?? (underlyings.length === 1 ? underlyings[0]?.conid : undefined);
  if (input.underlyingConid && !distinct.has(input.underlyingConid)) {
    throw mismatch('指定的标的合约与精确代码搜索结果不匹配。');
  }
  const result: OptionContractCandidates = {
    kind: 'OPTION',
    query: { ...input, underlyingConid: underlyingConid ?? null },
    underlyings,
    contracts: [],
    filteredCount: 0,
    source: 'IBKR',
    receivedAt: new Date(ports.now()).toISOString(),
    selectionRequired: true,
  };
  if (underlyingConid === undefined) return OptionContractCandidatesSchema.parse(result);
  const month = `${months[Number(input.expiration.slice(5, 7)) - 1]}${input.expiration.slice(2, 4)}`;
  const candidates = await ports.options({ ...input, underlyingConid, month }, context.signal);
  checkpoint(context);
  const contracts = new Map<number, (typeof candidates)[number]>();
  for (const row of candidates) {
    if (
      row.symbol !== input.symbol ||
      row.expiration !== input.expiration ||
      row.right !== input.right ||
      Number(row.strike) !== Number(input.strike)
    ) {
      result.filteredCount += 1;
      continue;
    }
    const previous = contracts.get(row.conid);
    if (previous && JSON.stringify(previous) !== JSON.stringify(row)) {
      throw mismatch('同一合约编号返回不一致元数据，须人工核对。');
    }
    contracts.set(row.conid, row);
  }
  result.contracts = [...contracts.values()];
  result.receivedAt = new Date(ports.now()).toISOString();
  return OptionContractCandidatesSchema.parse(result);
}
