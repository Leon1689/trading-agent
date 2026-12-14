import { PredictionWatchInputSchema } from '../../../../../../packages/contracts/src/watchlist.ts';
import { TASK_INPUT_SCHEMAS } from '../../../../../../packages/contracts/src/trading-tasks.ts';

export function predictionWatchResearch(value: {
  platform?: string;
  marketId?: string;
  title: string;
}): ReturnType<typeof TASK_INPUT_SCHEMAS.research_prediction.parse> {
  const item = PredictionWatchInputSchema.parse({
    platform: value.platform,
    marketId: value.marketId,
    title: value.title,
  });
  return TASK_INPUT_SCHEMAS.research_prediction.parse({
    question: `研究收藏事件：${item.title}。核对结算规则、来源、时点和缺项。`,
    platforms: [item.platform],
    detailsOnly: true,
    eventIds: [{ platform: item.platform, id: item.marketId }],
    limit: 1,
  });
}
