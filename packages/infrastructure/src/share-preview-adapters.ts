import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { SharePreviewService } from '../../application/src/share-preview.ts';
import {
  ShareCreateInputSchema,
  SharePreviewInputSchema,
} from '../../contracts/src/share-preview.ts';

interface ShareStore {
  require(kind: string, id: string): unknown;
  put(kind: string, id: string, value: object, revision: number): unknown;
  append(event: object): void;
  transaction<T>(work: () => T): T;
}
const chatSchema = z.object({
  id: z.string(),
  revision: z.number().int().positive(),
  title: z.string(),
  status: z.string(),
  deleted: z.boolean().optional(),
  messages: z.array(z.object({ role: z.string(), content: z.string() })),
});
const fileSchema = z.object({
  id: z.string(),
  revision: z.number().int().positive(),
  name: z.string(),
  content: z.string(),
});
const savedSchema = z.object({ id: z.string(), revision: z.number().int().positive() });
export function createSharePreviewAdapter(input: {
  store: ShareStore;
  now(): number;
  maxTextBytes: number;
  fail(code: string, message: string, status?: number): Error;
}): Readonly<SharePreviewAdapter> {
  const hash = (value: unknown): string =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
    const result = schema.safeParse(value);
    if (!result.success) throw input.fail('VALIDATION_FAILED', '分享参数或来源记录无效。');
    return result.data;
  };
  const service = new SharePreviewService({
    sources: {
      read: (args) => {
        let title: string;
        let content: string;
        let revision: number;
        if (args.sourceType === 'chat') {
          const chat = parse(chatSchema, input.store.require('chat', args.sourceId));
          if (chat.status === 'RUNNING' || chat.deleted)
            throw input.fail('CHAT_BUSY', '会话正在运行或已删除，不能分享。', 409);
          title = chat.title;
          content = chat.messages
            .map((message) => `## ${message.role}\n\n${message.content}`)
            .join('\n\n');
          revision = chat.revision;
        } else {
          const file = parse(fileSchema, input.store.require('file', args.sourceId));
          title = file.name;
          content = file.content;
          revision = file.revision;
        }
        if (Buffer.byteLength(content) > input.maxTextBytes)
          throw input.fail('BODY_TOO_LARGE', '分享文本超过配置限额。', 413);
        return {
          sourceType: args.sourceType,
          sourceId: args.sourceId,
          sourceRevision: revision,
          title,
          content,
        };
      },
    },
    shares: {
      create: (preview) =>
        input.store.transaction(() => {
          const current = parse(
            savedSchema,
            input.store.require(preview.sourceType, preview.sourceId),
          );
          if (current.revision !== preview.sourceRevision)
            throw input.fail('VERSION_CONFLICT', '分享来源在确认时改变，请重新预览。', 409);
          const token = randomBytes(32).toString('base64url');
          const id = createHash('sha256').update(token).digest('hex');
          const expiresAt = new Date(
            input.now() + preview.expiresInHours * 3_600_000,
          ).toISOString();
          const saved = parse(
            savedSchema,
            input.store.put(
              'share',
              id,
              { ...preview, expiresAt, revoked: false, mode: 'LOCAL_LINK_SNAPSHOT' },
              0,
            ),
          );
          input.store.append({
            operation: 'share.create',
            actor: 'human',
            status: 'OK',
            shareId: id,
            sourceType: preview.sourceType,
            sourceId: preview.sourceId,
            sourceRevision: preview.sourceRevision,
            previewHash: preview.previewHash,
          });
          return {
            ...saved,
            title: preview.title,
            expiresAt,
            urlPath: `/share/${token}`,
            mode: 'LOCAL_LINK_SNAPSHOT' as const,
          };
        }),
    },
    hash,
    fail: input.fail,
  });
  const assertHuman = (context: { actor: 'human'; authority: 'HUMAN_UI' }): void => {
    if (context.actor !== 'human' || context.authority !== 'HUMAN_UI')
      throw input.fail('PERMISSION_DENIED', '创建分享需要本人在界面确认。', 403);
  };
  return Object.freeze({
    preview(value: unknown, context: { actor: 'human'; authority: 'HUMAN_UI' }) {
      assertHuman(context);
      return service.preview(parse(SharePreviewInputSchema, value));
    },
    create(value: unknown, context: { actor: 'human'; authority: 'HUMAN_UI' }) {
      assertHuman(context);
      return service.create(parse(ShareCreateInputSchema, value));
    },
  });
}

/** Validated adapter inputs; output types stay owned by the application service. */
export interface SharePreviewAdapter {
  preview(
    value: unknown,
    context: { actor: 'human'; authority: 'HUMAN_UI' },
  ): ReturnType<SharePreviewService['preview']>;
  create(
    value: unknown,
    context: { actor: 'human'; authority: 'HUMAN_UI' },
  ): ReturnType<SharePreviewService['create']>;
}
