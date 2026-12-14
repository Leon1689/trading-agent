export interface ShareSource {
  sourceType: 'chat' | 'file';
  sourceId: string;
  sourceRevision: number;
  title: string;
  content: string;
}
export interface SharePreviewInput {
  sourceType: 'chat' | 'file';
  sourceId: string;
  expiresInHours: number;
}
export interface SharePreview extends ShareSource {
  expiresInHours: number;
  redaction: 'ACCOUNT_IDENTIFIERS_AND_CREDENTIAL_LINES';
  previewHash: string;
  removed: { accountIdentifiers: number; credentialLines: number };
}
export interface ShareCreateInput extends SharePreviewInput {
  sourceRevision: number;
  previewHash: string;
  accepted: true;
}
export interface SharePreviewPorts {
  sources: { read(input: SharePreviewInput): ShareSource };
  shares: {
    create(input: SharePreview): {
      id: string;
      revision: number;
      title: string;
      expiresAt: string;
      urlPath: string;
      mode: 'LOCAL_LINK_SNAPSHOT';
    };
  };
  hash(value: unknown): string;
  fail(code: string, message: string, status?: number): Error;
}

export function redactShareText(text: string): {
  text: string;
  accountIdentifiers: number;
  credentialLines: number;
} {
  let accountIdentifiers = 0;
  let credentialLines = 0;
  const accounts = text.replace(/\b(?:DU|U)\d{1,18}\b/g, () => {
    accountIdentifiers++;
    return '[账户ID已隐藏]';
  });
  const clean = accounts
    .split('\n')
    .map((line) => {
      if (
        /(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token|private[_ -]?key|password|authorization)\s*[:=]/i.test(
          line,
        )
      ) {
        credentialLines++;
        return '[匹配凭据格式的一行已隐藏]';
      }
      return line;
    })
    .join('\n');
  return { text: clean, accountIdentifiers, credentialLines };
}
