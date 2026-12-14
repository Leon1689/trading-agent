export function magnitude(amount: bigint): bigint {
  return amount < 0n ? -amount : amount;
}
type ExposureBucket<T> = { labels: Set<string>; gross: bigint; signed: bigint; contributions: T[] };

/** Abs before grouping keeps offsetting long and short pieces in the concentration denominator. */
export class ExposureGroups<T> {
  private readonly values = new Map<string, ExposureBucket<T>>();
  add(id: string, label: string, amount: bigint, contribution: T): void {
    const bucket = this.values.get(id) ?? {
      labels: new Set<string>(),
      gross: 0n,
      signed: 0n,
      contributions: [],
    };
    bucket.labels.add(label);
    bucket.signed += amount;
    bucket.gross += magnitude(amount);
    bucket.contributions.push(contribution);
    this.values.set(id, bucket);
  }
  ordered(): [string, ExposureBucket<T>][] {
    return [...this.values].sort(([a, left], [b, right]) =>
      left.gross === right.gross ? a.localeCompare(b, 'en') : left.gross > right.gross ? -1 : 1,
    );
  }
}
