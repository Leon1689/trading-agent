import { createHash, randomUUID } from 'node:crypto';
import { CompatibilityBoundary } from '../../application/src/compatibility-boundary.ts';
import {
  accountsCompatibility,
  type AccountsCompatibilityPorts,
} from '../../application/src/compatibility/accounts.ts';
import {
  assistantCompatibility,
  type AssistantCompatibilityPorts,
} from '../../application/src/compatibility/assistant.ts';
import {
  researchCompatibility,
  type ResearchCompatibilityPorts,
} from '../../application/src/compatibility/research.ts';
import {
  conversationsCompatibility,
  type ConversationsCompatibilityPorts,
} from '../../application/src/compatibility/conversations.ts';
import {
  workspaceCompatibility,
  type WorkspaceCompatibilityPorts,
} from '../../application/src/compatibility/workspace.ts';
import {
  notificationsCompatibility,
  type NotificationsCompatibilityPorts,
} from '../../application/src/compatibility/notifications.ts';
import {
  filesCompatibility,
  type FilesCompatibilityPorts,
} from '../../application/src/compatibility/files.ts';
import {
  reconciliationCompatibility,
  type ReconciliationCompatibilityPorts,
} from '../../application/src/compatibility/reconciliation.ts';
import { ledgerCompatibility } from '../../application/src/compatibility/ledger.ts';
import {
  marketCompatibility,
  type MarketCompatibilityPorts,
} from '../../application/src/compatibility/market.ts';
import { calculationCompatibility } from '../../application/src/compatibility/calculations.ts';
import {
  executionCompatibility,
  localExecutionCompatibility,
  type ExecutionCompatibilityPorts,
  type LocalExecutionCompatibilityPorts,
} from '../../application/src/compatibility/execution.ts';
import { LegacyLedgerService, type LegacyLedgerPort } from '../../application/src/legacy-ledger.ts';
import type {
  CompatibilityBoundaryPorts,
  CompatibilityInput,
} from '../../domain/src/compatibility.ts';

export interface CompatibilityAdapterPorts {
  run?: CompatibilityBoundaryPorts['run'];
  catalog: unknown;
  validate: CompatibilityBoundaryPorts['validate'];
  audit: CompatibilityBoundaryPorts['audit'];
  isClosing(): boolean;
  accounts: AccountsCompatibilityPorts;
  assistant: AssistantCompatibilityPorts;
  research: ResearchCompatibilityPorts;
  conversations: ConversationsCompatibilityPorts;
  workspace: WorkspaceCompatibilityPorts;
  notifications: NotificationsCompatibilityPorts;
  files: FilesCompatibilityPorts;
  reconciliation: ReconciliationCompatibilityPorts;
  market: MarketCompatibilityPorts;
  execution: ExecutionCompatibilityPorts;
  localExecution: LocalExecutionCompatibilityPorts;
  ledger: LegacyLedgerPort | null;
  news(input: CompatibilityInput): unknown;
}
export function createCompatibilityAdapter(
  ports: CompatibilityAdapterPorts,
): CompatibilityBoundary {
  const hash = (value: unknown): string =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const ledger = new LegacyLedgerService(ports.ledger);
  return new CompatibilityBoundary({
    catalog: ports.catalog,
    validate: ports.validate,
    audit: ports.audit,
    ...(ports.run ? { run: ports.run } : {}),
    isClosing: ports.isClosing,
    id: randomUUID,
    hash,
    groups: [
      accountsCompatibility(ports.accounts),
      assistantCompatibility(ports.assistant),
      researchCompatibility(ports.research),
      conversationsCompatibility(ports.conversations),
      workspaceCompatibility(ports.workspace),
      notificationsCompatibility(ports.notifications),
      filesCompatibility(ports.files),
      reconciliationCompatibility(ports.reconciliation),
      executionCompatibility(ports.execution),
      localExecutionCompatibility(ports.localExecution),
      marketCompatibility(ports.market),
      ledgerCompatibility({
        ledger: {
          read: () => ledger.read(),
          propose: (input, signal) => ledger.propose(input, signal),
        },
      }),
      calculationCompatibility({ id: randomUUID, hash, news: ports.news }),
    ],
  });
}
