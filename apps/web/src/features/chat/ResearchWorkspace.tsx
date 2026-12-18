import { IbkrOptionWorkbench } from './IbkrOptionResearch.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { ConversationStrategies } from './ConversationStrategies.tsx';
import { StrategyArena } from './StrategyArena.tsx';
import { CompoundingWorkbench } from './CompoundingWorkbench.tsx';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import type { SearchHit } from '../../app/UnifiedSearch.tsx';
import { TaskCard } from '../../shared/task-cards.tsx';
import { PredictionWatchlist } from './research/PredictionWatchlist.tsx';
import { StrategyTemplates } from './StrategyTemplates.tsx';
import { TaskWorkbench } from './TaskWorkbench.tsx';
import { ResearchLibrary } from './ResearchLibrary.tsx';
import { OrderCandidates } from './OrderCandidates.tsx';
import { OptionResearchWorkbench } from './OptionResearchWorkbench.tsx';
import { FilingsWorkbench } from './FilingsWorkbench.tsx';
import { EarningsCalendarWorkbench } from './EarningsCalendarWorkbench.tsx';

/** Parent keys this workspace by conversation, account and scopes; private results never cross contexts. */
export function ResearchWorkspace({
  client,
  accountId,
  selectionRevision,
  chatId,
  recentQuestion,
  refreshKey = '',
  scopes,
  searchTarget,
  onOrder,
}: {
  client: ApiClient;
  accountId: string;
  selectionRevision: number;
  chatId?: string;
  recentQuestion?: string;
  refreshKey?: string;
  scopes: string[];
  searchTarget?: SearchHit | null;
  onOrder: () => void;
}): ReactNode {
  const t = useI18n();
  const [selectedStrategy, setSelectedStrategy] = useState<string | undefined>();
  const [results, setResults] = useState<TaskResult[]>([]);
  const [library, setLibrary] = useState(false);
  const [watchlist, setWatchlist] = useState(false);
  useEffect(() => {
    if (searchTarget?.kind === 'STRATEGY') {
      setSelectedStrategy(searchTarget.id);
      setLibrary(true);
    }
  }, [searchTarget]);
  const addResult = (result: TaskResult): void => {
    setResults((current) => [result, ...current].slice(0, 20));
  };
  return (
    <>
      {chatId && (
        <ConversationStrategies
          client={client}
          chatId={chatId}
          scopes={scopes}
          refreshKey={refreshKey + ':' + (results[0]?.taskId ?? '')}
          onOpen={(id) => {
            setSelectedStrategy(id);
            setLibrary(true);
          }}
        />
      )}
      <StrategyArena
        client={client}
        scopes={scopes}
        accountId={accountId}
        selectionRevision={selectionRevision}
      />
      <StrategyTemplates client={client} chatId={chatId} scopes={scopes} onResult={addResult} />
      <button
        type="button"
        data-feature-target="watchlist"
        aria-expanded={watchlist}
        onClick={() => setWatchlist(!watchlist)}
      >
        {watchlist ? t('收起研究收藏') : t('打开研究收藏')}
      </button>
      {watchlist && <PredictionWatchlist client={client} scopes={scopes} onResult={addResult} />}
      <CompoundingWorkbench client={client} scopes={scopes} onResult={addResult} />
      <IbkrOptionWorkbench
        client={client}
        accountId={accountId}
        selectionRevision={selectionRevision}
        scopes={scopes}
      />
      <OptionResearchWorkbench client={client} scopes={scopes} />
      <FilingsWorkbench client={client} scopes={scopes} chatId={chatId} />
      <EarningsCalendarWorkbench client={client} scopes={scopes} />
      <TaskWorkbench
        selectionRevision={selectionRevision}
        recentQuestion={recentQuestion}
        client={client}
        chatId={chatId}
        scopes={scopes}
        accountId={accountId}
        onResult={addResult}
      />
      <button
        type="button"
        data-feature-target="library"
        aria-expanded={library}
        onClick={() => setLibrary(!library)}
      >
        {library ? t('收起资料与研究记录') : t('打开资料、策略版本与回测历史')}
      </button>
      {library && (
        <ResearchLibrary
          accountId={accountId}
          selectionRevision={selectionRevision}
          onOrder={onOrder}
          key={
            selectedStrategy ?? (searchTarget?.kind === 'STRATEGY' ? searchTarget.id : 'library')
          }
          client={client}
          scopes={scopes}
          openStrategyId={
            selectedStrategy ?? (searchTarget?.kind === 'STRATEGY' ? searchTarget.id : undefined)
          }
          onResult={addResult}
        />
      )}
      <div className="task-results" aria-live="polite">
        {results.map((result) => (
          <div key={result.taskId}>
            <TaskCard result={result} client={client} scopes={scopes} />
            {result.task === 'draft_order' && (
              <OrderCandidates
                client={client}
                initial={result}
                scopes={scopes}
                onOpenOrder={onOrder}
                onResult={(next) =>
                  setResults((current) =>
                    current.map((item) => (item.taskId === result.taskId ? next : item)),
                  )
                }
              />
            )}
          </div>
        ))}
      </div>
    </>
  );
}
