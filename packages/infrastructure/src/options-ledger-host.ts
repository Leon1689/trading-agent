import { createHash, randomUUID } from 'node:crypto';
import { OptionsLedger } from '../../application/src/options-ledger.ts';
import { SqliteOptionsLedgerRepository } from './options-ledger-sqlite.ts';

/** Composition root preserving the public Ledger(path) constructor and diagnostic DB handle. */
export class Ledger extends OptionsLedger {
  readonly db: SqliteOptionsLedgerRepository['db'];
  constructor(path: string, options: { eventOrigin?: () => unknown } = {}) {
    const repository = new SqliteOptionsLedgerRepository(path, options);
    super({
      repository,
      id: randomUUID,
      now: () => new Date().toISOString(),
      hash: (text) => createHash('sha256').update(text).digest('hex'),
    });
    this.db = repository.db;
  }
}
