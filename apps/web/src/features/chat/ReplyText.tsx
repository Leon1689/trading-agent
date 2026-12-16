import { Fragment, type ReactNode } from 'react';

// Render only ordinary text, tables and a few inline marks. Never interpret HTML, images or model actions.
function inline(line: string): ReactNode {
  const tokens = line.split(
    /(\*\*[^*\n]{1,450}\*\*|`[^`\n]{1,200}`|\[[^\]\n]{1,175}\]\(https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d{1,10}\/\d{18}\/[a-zA-Z0-9_.-]{1,220}\.html?\)|https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d{1,10}\/\d{18}\/[a-zA-Z0-9_.-]{1,220}\.html?(?![\w/?#%]))/g,
  );
  return tokens.map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith('**')) return <b key={i}>{part.slice(2, -2)}</b>;
    if (part.startsWith('https:'))
      return (
        <a
          key={i}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
        >
          {part} ↗
        </a>
      );
    if (part.startsWith('[')) {
      const split = part.lastIndexOf('](');
      return (
        <a
          key={i}
          href={part.slice(split + 2, -1)}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
        >
          {part.slice(1, split)} ↗
        </a>
      );
    }
    return <code key={i}>{part.slice(1, -1)}</code>;
  });
}
function cells(line: string): string[] {
  return line
    .trim()
    .slice(1, -1)
    .split('|')
    .map((s) => s.trim());
}
const tableLine = (s: string): boolean => s.length <= 3000 && s.startsWith('|') && s.endsWith('|');
export function ReplyText({ answer }: { answer: string }): ReactNode {
  if (
    answer.length > 60000 ||
    (!/[\n\r#*\x60|\[]/.test(answer) && !answer.includes('https://www.sec.gov/'))
  )
    return <p>{answer}</p>;
  const lines = answer.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line) continue;
    const next = lines[i + 1]?.trim() ?? '';
    if (tableLine(line) && tableLine(next)) {
      const head = cells(line);
      const split = cells(next);
      if (
        head.length > 1 &&
        head.length <= 14 &&
        head.length === split.length &&
        split.every((c) => /^:?-{2,}:?$/.test(c))
      ) {
        const rows: string[][] = [];
        let end = i + 2;
        while (end < lines.length && rows.length < 150 && tableLine(lines[end]!.trim())) {
          const row = cells(lines[end]!);
          if (row.length !== head.length) break;
          rows.push(row);
          end++;
        }
        if (rows.length) {
          blocks.push(
            <div key={i} className="table-scroll reply-table" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    {head.map((c, j) => (
                      <th key={j} scope="col">
                        {inline(c)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, k) => (
                    <tr key={k}>
                      {row.map((c, j) => (
                        <td key={j}>{inline(c)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>,
          );
          i = end - 1;
          continue;
        }
      }
    }
    const h = /^#{1,5}\s+(.+)$/.exec(line);
    if (h) {
      blocks.push(<h4 key={i}>{inline(h[1]!)}</h4>);
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      blocks.push(
        <p className="reply-bullet" key={i}>
          {inline(line.slice(2))}
        </p>,
      );
      continue;
    }
    blocks.push(
      <Fragment key={i}>
        <p>{inline(lines[i]!)}</p>
      </Fragment>,
    );
  }
  return <div className="reply-text">{blocks}</div>;
}
