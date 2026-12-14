import { z } from 'zod';
import { PublicAlertTargetSchema, publicAlertOps, verifiedPublicInput } from './public-alerts.ts';

export const alertInputSchema = z
  .object({
    name: z.string().trim().min(1).max(300),
    sourceOperation: z.enum(['market.quote', 'predict.detail', 'market.news', ...publicAlertOps]),
    publicTarget: PublicAlertTargetSchema.optional(),
    sourceArgs: z.record(z.string(), z.json()),
    field: z
      .string()
      .regex(/^[A-Za-z0-9_.]+$/)
      .refine(
        (value) =>
          !value
            .split('.')
            .some((part) => ['__proto__', 'prototype', 'constructor'].includes(part)),
      ),
    comparator: z.enum(['gte', 'lte']),
    threshold: z.number().finite(),
    intervalMs: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    maxAgeMs: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    once: z.boolean(),
    timezone: z
      .string()
      .min(1)
      .max(100)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: value });
          return true;
        } catch {
          return false;
        }
      })
      .optional(),
    stock: z
      .strictObject({
        symbol: z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,23}$/),
        currency: z.string().regex(/^[A-Z]{3}$/),
        quote: z.literal('price'),
      })
      .optional(),
    event: z
      .strictObject({
        kind: z.literal('NEWS'),
        symbol: z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,23}$/),
        keyword: z.string().trim().min(1).max(100).nullable(),
        since: z.string().datetime({ offset: true }),
        lookbackHours: z.number().int().min(1).max(168),
      })
      .optional(),
    prediction: z
      .strictObject({
        platform: z.enum(['kalshi', 'polymarket']),
        marketId: z.string().min(1).max(200),
        outcomeIndex: z.number().int().min(0).max(9999),
        outcomeLabel: z.string().min(1).max(2000),
        quote: z.enum(['price', 'bid', 'ask']),
      })
      .optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (!verifiedPublicInput(value))
      context.addIssue({
        code: 'custom',
        path: ['publicTarget'],
        message: 'Public alert identity, field, clock or threshold is invalid.',
      });
    if ([value.prediction, value.stock, value.event, value.publicTarget].filter(Boolean).length > 1)
      context.addIssue({ code: 'custom', message: 'Alert target types cannot be mixed.' });
    if (
      value.stock &&
      (!value.timezone ||
        value.sourceOperation !== 'market.quote' ||
        value.sourceArgs.symbol !== value.stock.symbol ||
        Object.keys(value.sourceArgs).some((key) => key !== 'symbol') ||
        value.field !== 'data.0.price' ||
        value.threshold <= 0)
    )
      context.addIssue({
        code: 'custom',
        path: ['stock'],
        message: 'Stock identity, currency, field and timezone must be explicit.',
      });
    if (value.sourceOperation === 'market.news' && !value.event)
      context.addIssue({
        code: 'custom',
        path: ['event'],
        message: 'News alerts require an event target.',
      });
    if (
      value.event &&
      (!value.timezone ||
        value.sourceOperation !== 'market.news' ||
        value.sourceArgs.symbol !== value.event.symbol ||
        value.sourceArgs.limit !== 100 ||
        Object.keys(value.sourceArgs).some((key) => !['symbol', 'limit'].includes(key)) ||
        value.field !== 'events.newCount' ||
        value.comparator !== 'gte' ||
        !Number.isInteger(value.threshold) ||
        value.threshold < 1 ||
        value.threshold > 100)
    )
      context.addIssue({
        code: 'custom',
        path: ['event'],
        message: 'News identity, count threshold, source page and timezone must be explicit.',
      });
    const target = value.prediction;
    if (!target) return;
    if (
      !value.timezone ||
      value.sourceOperation !== 'predict.detail' ||
      value.sourceArgs.platform !== target.platform ||
      value.sourceArgs.id !== target.marketId ||
      Object.keys(value.sourceArgs).some((key) => !['platform', 'id'].includes(key)) ||
      value.field !== `data.0.outcomes.${target.outcomeIndex}.${target.quote}` ||
      value.threshold < 0 ||
      value.threshold > 1 ||
      !(target.platform === 'polymarket' ? /^\d{1,30}$/ : /^[A-Z0-9_.-]{1,200}$/).test(
        target.marketId,
      )
    )
      context.addIssue({
        code: 'custom',
        path: ['prediction'],
        message: 'Prediction alert identity, quote path, timezone or USD payout unit is invalid.',
      });
  });
export const alertUpdateSchema = z
  .object({
    id: z.string().min(1).max(160),
    revision: z.number().int().positive(),
    enabled: z.boolean(),
  })
  .strict();
export const alertIdSchema = z.string().min(1).max(160);

/** Persisted notification links are revalidated at the display boundary. */
export const newsNotificationArticlesSchema = z
  .array(
    z.object({
      symbol: z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,23}$/),
      title: z.string().min(1).max(2000),
      url: z
        .string()
        .max(2048)
        .refine((value) => {
          try {
            const url = new URL(value);
            return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
          } catch {
            return false;
          }
        }),
      publisher: z.string().max(300).nullable(),
      publishedAt: z.string().datetime({ offset: true }),
    }),
  )
  .max(100);
