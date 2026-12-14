import { observePublicAlert } from './public-alerts.ts';
import { stockObservation, newsObservation } from '../../domain/src/alert-observations.ts';
import { readAlertNumber, readPredictionAlertPrice } from '../../domain/src/alerts.ts';
import { createRunDiagnostics } from '../../domain/src/run-diagnostics.ts';
import type { RunDiagnostics } from '../../domain/src/run-diagnostics.ts';
import type {
  AlertDependencies,
  AlertInput,
  AlertRecord,
  AlertSourceData,
} from '../../domain/src/alerts.ts';

/** Price observation and notification use cases; no broker or order command is available. */
export class AlertService {
  private readonly dependencies: AlertDependencies;

  constructor(dependencies: AlertDependencies) {
    this.dependencies = dependencies;
  }

  create(input: AlertInput): AlertRecord {
    const { settings, fail, records } = this.dependencies;
    if (
      input.publicTarget?.kind === 'EVENTS' &&
      Date.parse(input.publicTarget.since) > this.dependencies.now()
    )
      throw fail('NEWS_WINDOW_INVALID', '公开事件提醒起始时间不能来自未来。');
    if (input.event && Date.parse(input.event.since) > this.dependencies.now())
      throw fail('NEWS_WINDOW_INVALID', '新闻提醒起始时间不能来自未来。');
    if (input.intervalMs < settings.minIntervalMs)
      throw fail('INVALID_ALERT', '提醒周期低于调度器下限。');
    return records.save(
      this.dependencies.newId(),
      {
        ...input,
        enabled: true,
        nextRunAt: this.dependencies.now(),
        previousMatched: false,
        ...(input.event || input.publicTarget?.kind === 'EVENTS' ? { lastEventKeys: [] } : {}),
        lastCheckedAt: null,
        lastError: null,
        delivery: 'LOCAL_INBOX',
        schedulerRunning: settings.enabled,
      },
      0,
    );
  }

  list(): AlertRecord[] {
    return this.dependencies.records.list(this.dependencies.settings.listLimit).map((record) => ({
      ...record,
      schedulerRunning: this.dependencies.settings.enabled,
    }));
  }

  update(input: { id: string; revision: number; enabled: boolean }): AlertRecord {
    const record = this.dependencies.records.require(input.id);
    return this.dependencies.records.save(
      record.id,
      {
        ...record,
        enabled: input.enabled,
        nextRunAt: this.dependencies.now(),
      },
      input.revision,
    );
  }

  private readSource(
    record: AlertRecord,
    signal: AbortSignal | undefined,
    diagnostics: RunDiagnostics,
  ): Promise<AlertSourceData> {
    switch (record.sourceOperation) {
      case 'market.policy':
      case 'market.disclosures':
      case 'predict.orderbook':
      case 'market.twseStocks':
        if (!record.publicTarget || !this.dependencies.sources.publicRead)
          throw this.dependencies.fail('ALERT_SOURCE_UNAVAILABLE', '公开提醒来源未接入。', 503);
        return this.dependencies.sources.publicRead(
          record.sourceOperation,
          record.sourceArgs,
          signal,
          diagnostics,
        );
      case 'market.quote':
        return this.dependencies.sources.stockQuote(record.sourceArgs, signal, diagnostics);
      case 'predict.detail':
        return this.dependencies.sources.predictionDetail(record.sourceArgs, signal, diagnostics);
      case 'market.news': {
        if (!record.event || !this.dependencies.sources.marketNews)
          throw this.dependencies.fail('NEWS_SOURCE_UNAVAILABLE', '新闻提醒源未接入。', 503);
        const now = this.dependencies.now();
        const lower = Math.max(
          Date.parse(record.event.since),
          now - record.event.lookbackHours * 3600_000,
        );
        return this.dependencies.sources.marketNews(
          {
            ...record.sourceArgs,
            from: new Date(lower - 86400_000).toISOString().slice(0, 10),
            to: new Date(now + 86400_000).toISOString().slice(0, 10),
          },
          signal,
          diagnostics,
        );
      }
    }
  }

  async evaluate(
    id: string,
    signal?: AbortSignal,
    traceId?: string,
    manual = true,
  ): Promise<Record<string, unknown>> {
    const { records, active, fail } = this.dependencies;
    if (active.has(id)) throw fail('ALERT_BUSY', '提醒正在检查。', 409);
    active.add(id);
    try {
      const initial = records.require(id);
      if (!initial.enabled) return { id, skipped: 'PAUSED' };
      const diagnostics = createRunDiagnostics({
        taskId: this.dependencies.newId(),
        traceId,
        now: this.dependencies.now(),
        manual,
      });
      this.dependencies.audit({ alertId: id, diagnostics, status: 'STARTED' });
      try {
        signal?.throwIfAborted();
        const response = await this.readSource(initial, signal, diagnostics);
        signal?.throwIfAborted();
        const sourceClock =
          initial.event || initial.publicTarget ? response.receivedAt : response.asOf;
        const sourceTime = typeof sourceClock === 'string' ? Date.parse(sourceClock) : NaN;
        const now = this.dependencies.now();
        if (
          !Number.isFinite(sourceTime) ||
          sourceTime > now ||
          now - sourceTime > initial.maxAgeMs
        ) {
          throw fail('STALE_ALERT_DATA', '提醒源数据时间未知、未来或已过期。');
        }
        const publicValue = initial.publicTarget
          ? observePublicAlert(initial, response, now, fail)
          : null;
        const seen = Array.isArray(initial.lastEventKeys)
          ? initial.lastEventKeys.filter((key): key is string => typeof key === 'string')
          : [];
        const news = initial.event ? newsObservation(response, initial.event, seen, now) : null;
        if (news?.failure)
          throw fail(news.failure, '新闻返回页、标的、原文或明确时区的发布时间无法核对。');
        const articles = news && news.failure === null ? news.articles : [];
        const observation = initial.stock
          ? stockObservation(response, initial.stock)
          : initial.prediction
            ? readPredictionAlertPrice(response, initial.prediction)
            : null;
        if (observation?.failure)
          throw fail(observation.failure, '提醒目标、币种/价格口径或来源时点无法核对。');
        const value =
          publicValue?.value ??
          (initial.event
            ? articles.length
            : observation && 'price' in observation
              ? observation.price
              : readAlertNumber(response, initial.field));
        if (value === null) throw fail('ALERT_DATA_MISSING', '提醒所需数值不可用。');
        if (initial.event && seen.length + articles.length > 10000)
          throw fail(
            'NEWS_DEDUP_LIMIT',
            '已达到新闻去重容量；请暂停并核对新的监测范围，不自动遗忘旧事件。',
          );
        if (response.mode?.toUpperCase() === 'SYNTHETIC')
          throw fail('SYNTHETIC_ALERT', '实时提醒不能使用合成数据。');
        if ((initial.prediction || initial.stock) && typeof initial.lastSourceAsOf === 'string') {
          const previousTime = Date.parse(initial.lastSourceAsOf);
          if (
            sourceTime < previousTime ||
            (sourceTime === previousTime && value !== initial.lastValue)
          )
            throw fail(
              'ALERT_OBSERVATION_CONFLICT',
              '提醒源时点倒退或同一时点的值冲突；未投递提醒。',
            );
        }
        const matched =
          publicValue?.matched ??
          (initial.comparator === 'gte' ? value >= initial.threshold : value <= initial.threshold);
        return records.transaction(() => {
          const current = records.require(id);
          if (current.revision !== initial.revision || !current.enabled) {
            throw fail('VERSION_CONFLICT', '提醒在查询期间已改变，本次结果未投递。', 409);
          }
          let notification: Record<string, unknown> | null = null;
          if (matched && (initial.event || publicValue?.newKeys || !initial.previousMatched)) {
            notification = this.dependencies.notifications.save({
              diagnostics,
              title: initial.name,
              alertId: id,
              value,
              threshold: initial.threshold,
              source: response.source,
              asOf: publicValue
                ? publicValue.asOf
                : initial.event
                  ? (articles
                      .map((article) => article.publishedAt)
                      .sort()
                      .at(-1) ?? null)
                  : response.asOf,
              observedAt: new Date(now).toISOString(),
              read: false,
              delivery: 'LOCAL_INBOX',
              ...publicValue?.notification,
              ...(initial.event
                ? {
                    event: initial.event,
                    articles,
                    receivedAt: response.receivedAt,
                    sourceScope: 'RETURNED_PAGE',
                    unit: 'NEW_ARTICLES',
                    timezone: initial.timezone,
                    message: `当前返回页发现${articles.length}篇未提醒过的新闻，达到${initial.threshold}篇阈值；不保证覆盖所有新闻，仅投递本地收件箱。`,
                  }
                : initial.stock
                  ? {
                      stock: initial.stock,
                      unit: initial.stock.currency,
                      timezone: initial.timezone,
                      message: `${initial.stock.symbol}价格 ${value} ${initial.stock.currency}；仅提醒，未创建或提交订单。`,
                    }
                  : {}),
              ...(initial.prediction
                ? {
                    prediction: initial.prediction,
                    unit: 'USD_PER_1_USD_PAYOUT',
                    timezone: initial.timezone,
                    message: `${initial.prediction.platform} / ${initial.prediction.marketId} / ${initial.prediction.outcomeLabel} / ${initial.prediction.quote}：${value} USD/每1 USD兑付；仅提醒，未下注或下单。`,
                  }
                : {}),
            });
          }
          const alert = records.save(
            id,
            {
              ...current,
              diagnostics,
              enabled: !(notification && current.once),
              previousMatched: matched,
              lastValue: value,
              ...publicValue?.state,
              ...(publicValue?.newKeys
                ? { lastEventKeys: notification ? [...seen, ...publicValue.newKeys] : seen }
                : {}),
              ...(initial.prediction || initial.stock ? { lastSourceAsOf: response.asOf } : {}),
              ...(initial.event
                ? {
                    lastSourceReceivedAt: response.receivedAt,
                    lastEventKeys: notification
                      ? [...seen, ...articles.map((article) => article.key)]
                      : seen,
                  }
                : {}),
              lastCheckedAt: new Date(now).toISOString(),
              nextRunAt: now + current.intervalMs,
              lastError: null,
            },
            current.revision,
          );
          this.dependencies.audit({ alertId: id, diagnostics, status: 'OK' });
          return { alert, matched, notification, diagnostics };
        });
      } catch (error) {
        const current = records.require(id);
        const rawCode = this.dependencies.failure(error).code;
        const code = signal?.aborted
          ? 'ALERT_ABORTED'
          : /^[A-Z][A-Z0-9_]{0,79}$/.test(rawCode)
            ? rawCode
            : 'ALERT_UNAVAILABLE';
        records.transaction(() => {
          if (!signal?.aborted && current.revision === initial.revision) {
            records.save(
              id,
              {
                ...current,
                diagnostics,
                lastError: {
                  code,
                  message: '本次提醒检查未完成，尚未确认触发。',
                },
                nextRunAt: this.dependencies.now() + current.intervalMs,
              },
              current.revision,
            );
          }
          this.dependencies.audit({
            alertId: id,
            diagnostics,
            status: signal?.aborted
              ? 'ABORTED'
              : current.revision !== initial.revision
                ? 'DISCARDED'
                : 'FAILED',
            code,
          });
        });
        signal?.throwIfAborted();
        throw error;
      }
    } finally {
      active.delete(id);
    }
  }

  async tick(signal?: AbortSignal): Promise<Array<Record<string, unknown>>> {
    const results: Array<Record<string, unknown>> = [];
    const { records, settings, active } = this.dependencies;
    for (const record of records.due(this.dependencies.now(), settings.listLimit)) {
      signal?.throwIfAborted();
      if (!record.enabled || record.nextRunAt > this.dependencies.now() || active.has(record.id))
        continue;
      try {
        results.push(await this.evaluate(record.id, signal, undefined, false));
      } catch (error) {
        signal?.throwIfAborted();
        results.push({ id: record.id, error: this.dependencies.failure(error) });
      }
    }
    return results;
  }
}
