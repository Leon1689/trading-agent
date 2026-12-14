import { inspectEvents } from '../../domain/src/files.ts';
import type {
  EventInspection,
  FileImportInput,
  FileData,
  FilePorts,
  FileRecord,
} from '../../domain/src/files.ts';

export class FileService {
  private readonly ports: FilePorts;
  constructor(ports: FilePorts) {
    this.ports = ports;
  }

  import(input: FileImportInput): FileRecord {
    const prepared = this.ports.prepare(input);
    return this.ports.records.save(this.ports.newId(), prepared);
  }
  async importDocument(
    input: FileImportInput,
    prepare: (input: FileImportInput, signal?: AbortSignal) => Promise<FileData>,
    signal?: AbortSignal,
  ): Promise<FileRecord> {
    signal?.throwIfAborted();
    const prepared = await prepare(input, signal);
    signal?.throwIfAborted();
    return this.ports.records.save(this.ports.newId(), prepared);
  }
  list(): Array<Omit<FileRecord, 'content' | 'dataBase64' | 'parsed' | 'pdf'>> {
    return this.ports.records.list(this.ports.listLimit).map((record) => {
      const {
        content: _content,
        dataBase64: _dataBase64,
        parsed: _parsed,
        pdf,
        ...summary
      } = record;
      if (!pdf) return summary;
      const { pages: _pages, ...pdfSummary } = pdf;
      return { ...summary, pdf: pdfSummary };
    });
  }
  get(id: string): FileRecord {
    return this.ports.records.require(id);
  }
  inspectEvents(id: string): EventInspection & { fileId: string; checksum: string } {
    const file = this.ports.records.require(id);
    if (!file.parsed) throw this.ports.fail('NOT_EVENTS', '该附件未解析为事件数组。');
    return {
      fileId: file.id,
      checksum: file.checksum,
      ...inspectEvents(file.parsed, this.ports.fail),
    };
  }
  saveReport(input: { name: string; content: string }): FileRecord {
    return this.import({ ...input, mimeType: 'text/markdown' });
  }
  exportChat(id: string): FileRecord {
    const chat = this.ports.chats.read(id);
    return this.saveReport({
      name: `chat-${id}.md`,
      content: `# ${chat.title}\n\n${chat.messages.map((message) => `## ${message.role}\n\n${message.content}`).join('\n\n')}\n`,
    });
  }
}
