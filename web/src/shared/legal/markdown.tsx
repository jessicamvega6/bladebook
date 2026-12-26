/**
 * Shows the published legal texts, which are Markdown files. It reads only what those files use: headings, paragraphs,
 * numbered and bulleted lists (one inside another), quotes, tables, rules, bold, and code for a blank not filled in yet.
 * A line ending in \ breaks. It makes React elements, never HTML from a string. A test checks that no published text
 * uses anything else.
 */
import { Fragment, type ReactNode } from 'react';

function inline(text: string): ReactNode {
  return text.split(/(\*\*[\s\S]+?\*\*|`[^`]+`)/).map((part, index) => {
    if (part.startsWith('**') && part.length > 4) return <b key={index}>{inline(part.slice(2, -2))}</b>;
    if (part.startsWith('`') && part.length > 2) return <code key={index}>{part.slice(1, -1)}</code>;
    return <Fragment key={index}>{part}</Fragment>;
  });
}

function paragraph(lines: string[]): ReactNode {
  return lines.join('\n').split(/\\\n/).map((piece, index) => (
    <Fragment key={index}>{index > 0 && <br />}{inline(piece.replace(/\n/g, ' '))}</Fragment>
  ));
}

const HEADING = /^(#{1,3}) (.+)$/;
const ITEM = /^(\d+\.|-) +/;
const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());

function blocks(lines: string[]): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  const takeWhile = (wanted: (line: string) => boolean) => {
    const from = at;
    while (at < lines.length && wanted(lines[at]!)) at += 1;
    return lines.slice(from, at);
  };
  while (at < lines.length) {
    const line = lines[at]!;
    const key = at;
    const heading = HEADING.exec(line);
    if (!line.trim()) {
      at += 1;
    } else if (heading) {
      at += 1;
      const text = inline(heading[2]!);
      out.push(heading[1] === '#' ? <h1 key={key} className="h1">{text}</h1>
        : heading[1] === '##' ? <h2 key={key}>{text}</h2> : <h3 key={key}>{text}</h3>);
    } else if (/^---+$/.test(line)) {
      at += 1;
      out.push(<hr key={key} className="hr" />);
    } else if (line.startsWith('>')) {
      out.push(<blockquote key={key}>{blocks(takeWhile((next) => next.startsWith('>')).map((quoted) => quoted.replace(/^> ?/, '')))}</blockquote>);
    } else if (line.startsWith('|')) {
      const [head, , ...rows] = takeWhile((next) => next.startsWith('|'));
      out.push(
        <div key={key} className="legal__table">
          <table>
            <thead><tr>{cells(head!).map((cell, column) => <th key={column} scope="col">{inline(cell)}</th>)}</tr></thead>
            <tbody>{rows.map((row, index) => <tr key={index}>{cells(row).map((cell, column) => <td key={column}>{inline(cell)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
    } else if (ITEM.test(line)) {
      const numbered = /^\d/.test(line);
      const start = numbered ? Number.parseInt(line, 10) : undefined;
      const items: ReactNode[] = [];
      while (at < lines.length && ITEM.test(lines[at]!) && /^\d/.test(lines[at]!) === numbered) {
        const indent = ITEM.exec(lines[at]!)![0].length;
        const first = lines[at]!.slice(indent);
        const itemKey = at;
        at += 1;
        // The item goes on while lines are indented under it, blank lines between them included.
        const rest = takeWhile((next) => !next.trim() || /^\s{2,}/.test(next));
        items.push(<li key={itemKey}>{blocks([first, ...rest.map((next) => next.replace(new RegExp(`^\\s{0,${indent}}`), ''))])}</li>);
      }
      out.push(numbered ? <ol key={key} start={start}>{items}</ol> : <ul key={key}>{items}</ul>);
    } else {
      const text = takeWhile((next) => !!next.trim() && !HEADING.test(next) && !ITEM.test(next) && !/^(---+$|>|\|)/.test(next));
      out.push(<p key={key}>{paragraph(text)}</p>);
    }
  }
  return out;
}

export const Markdown = ({ text }: { text: string }) => <div className="legal">{blocks(text.split('\n'))}</div>;
