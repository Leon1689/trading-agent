import { redactShareText } from '../../domain/src/share-preview.ts';
import type {
  SharePreviewInput,
  SharePreview,
  ShareCreateInput,
  SharePreviewPorts,
} from '../../domain/src/share-preview.ts';

export class SharePreviewService {
  private readonly ports: SharePreviewPorts;
  constructor(ports: SharePreviewPorts) {
    this.ports = ports;
  }
  preview(input: SharePreviewInput): SharePreview {
    const source = this.ports.sources.read(input);
    const title = redactShareText(source.title);
    const content = redactShareText(source.content);
    const value = {
      ...source,
      title: title.text,
      content: content.text,
      expiresInHours: input.expiresInHours,
      redaction: 'ACCOUNT_IDENTIFIERS_AND_CREDENTIAL_LINES' as const,
      removed: {
        accountIdentifiers: title.accountIdentifiers + content.accountIdentifiers,
        credentialLines: title.credentialLines + content.credentialLines,
      },
    };
    return { ...value, previewHash: this.ports.hash(value) };
  }
  create(input: ShareCreateInput): {
    id: string;
    revision: number;
    title: string;
    expiresAt: string;
    urlPath: string;
    mode: 'LOCAL_LINK_SNAPSHOT';
  } {
    const preview = this.preview(input);
    if (
      input.accepted !== true ||
      input.sourceRevision !== preview.sourceRevision ||
      input.previewHash !== preview.previewHash
    ) {
      throw this.ports.fail('VERSION_CONFLICT', '分享来源或预览已变化，请重新预览后确认。', 409);
    }
    return this.ports.shares.create(preview);
  }
}
