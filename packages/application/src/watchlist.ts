import type { WatchlistPage } from '../../domain/src/watchlist.ts';
import { assertTrading } from '../../domain/src/trading-error.ts';
import type {
  WatchlistFields,
  WatchlistContext,
  WatchlistDependencies,
  WatchlistQuery,
  WatchlistRecord,
} from '../../domain/src/watchlist.ts';

/** Saved research references have no market, broker, order or strategy execution port. */
export class WatchlistService {
  private readonly ports: WatchlistDependencies;
  constructor(ports: WatchlistDependencies) {
    this.ports = ports;
  }
  private authorize(context: WatchlistContext): void {
    context.signal?.throwIfAborted();
    assertTrading(
      context.actor === 'human' ||
        (context.actor === 'model' && context.allowedScopes?.includes('portfolio')),
      'SCOPE_DENIED',
      '收藏需要私人研究权限。',
      403,
    );
  }
  search(query: WatchlistQuery, context: WatchlistContext): WatchlistPage {
    this.authorize(context);
    return this.ports.records.search(query);
  }
  add(input: WatchlistFields, context: WatchlistContext): WatchlistRecord {
    this.authorize(context);
    assertTrading(
      context.actor === 'human' || context.allowedScopes?.includes('researchWrite'),
      'SCOPE_DENIED',
      '保存收藏需要研究写入权限。',
      403,
    );
    return this.ports.transaction(() => {
      const previous = this.ports.records.get(input.key);
      if (previous) {
        for (const field of ['platform', 'marketId', 'symbol'] as const)
          assertTrading(
            previous[field] === input[field],
            'WATCHLIST_CONFLICT',
            '同一收藏标识指向不同来源，不能覆盖。',
            409,
          );
        if (!previous.removed) return previous;
      }
      const saved = this.ports.records.save(
        input.key,
        { ...input, removed: false },
        previous?.revision ?? 0,
      );
      this.ports.audit({
        operation: 'watchlist.add',
        id: saved.id,
        revision: saved.revision,
        actor: context.actor,
      });
      return saved;
    });
  }
  remove(input: { id: string; revision: number }, context: WatchlistContext): WatchlistRecord {
    this.authorize(context);
    assertTrading(context.actor === 'human', 'HUMAN_REQUIRED', '移除收藏需要界面操作。', 403);
    return this.ports.transaction(() => {
      const row = this.ports.records.get(input.id);
      assertTrading(row, 'NOT_FOUND', '收藏不存在。', 404);
      assertTrading(
        row.revision === input.revision,
        'VERSION_CONFLICT',
        '收藏已经变化，请刷新后核对。',
        409,
      );
      if (row.removed) return row;
      const saved = this.ports.records.save(row.id, { ...row, removed: true }, row.revision);
      this.ports.audit({
        operation: 'watchlist.remove',
        id: saved.id,
        revision: saved.revision,
        actor: context.actor,
      });
      return saved;
    });
  }
}
