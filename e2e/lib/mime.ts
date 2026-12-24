// Reads one stored email, as SES wrote it to the test mail bucket: the raw message, headers then body. Only what the
// flows need: who it was to, its subject, and its text, with quoted-printable and base64 parts decoded.

export interface Message {
  /** Every address in To, lowercased. */
  readonly to: readonly string[];
  readonly from: string;
  readonly subject: string;
  /** The plain-text part; when there is none, the HTML part with its tags taken out. */
  readonly text: string;
  readonly html: string;
}

interface Part {
  readonly headers: ReadonlyMap<string, string>;
  readonly body: string;
}

/** The raw message is bytes; one character per byte keeps every offset right until a part is decoded. */
const BYTES = 'latin1';

function splitPart(raw: string): Part {
  const breakAt = raw.search(/\r?\n\r?\n/);
  const head = breakAt < 0 ? raw : raw.slice(0, breakAt);
  const body = breakAt < 0 ? '' : raw.slice(breakAt).replace(/^\r?\n\r?\n/, '');
  const headers = new Map<string, string>();
  // A header carried over to the next line starts that line with a space or tab.
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    // The first To, Subject and From are the message's own.
    if (!headers.has(name)) headers.set(name, value);
  }
  return { headers, body };
}

function parameter(headerValue: string, name: string): string | undefined {
  const found = new RegExp(`;\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]*))`, 'i').exec(headerValue);
  return found ? found[1] ?? found[2] : undefined;
}

function decodeQuotedPrintable(body: string): Buffer {
  const joined = body.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let index = 0; index < joined.length; index++) {
    const hex = joined[index] === '=' ? joined.slice(index + 1, index + 3) : '';
    if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
      bytes.push(parseInt(hex, 16));
      index += 2;
    } else {
      bytes.push(joined.charCodeAt(index) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

function decodeBody(part: Part): string {
  const encoding = (part.headers.get('content-transfer-encoding') ?? '7bit').toLowerCase();
  const bytes = encoding === 'base64' ? Buffer.from(part.body.replace(/\s+/g, ''), 'base64')
    : encoding === 'quoted-printable' ? decodeQuotedPrintable(part.body)
      : Buffer.from(part.body, BYTES);
  const charset = (parameter(part.headers.get('content-type') ?? '', 'charset') ?? 'utf-8').toLowerCase();
  return bytes.toString(charset === 'iso-8859-1' || charset === 'latin1' ? 'latin1' : 'utf8');
}

/** Every text part, by its type, looking inside multipart parts. */
function textParts(part: Part, found: Map<string, string>): void {
  const contentType = part.headers.get('content-type') ?? 'text/plain';
  const type = contentType.split(';')[0]!.trim().toLowerCase();
  if (type.startsWith('multipart/')) {
    const boundary = parameter(contentType, 'boundary');
    if (!boundary) return;
    const pieces = part.body.split(`--${boundary}`);
    // Before the first boundary is a preamble; after the closing one (`--boundary--`) an epilogue.
    for (const piece of pieces.slice(1)) {
      if (piece.startsWith('--')) break;
      textParts(splitPart(piece.replace(/^\r?\n/, '')), found);
    }
    return;
  }
  if ((type === 'text/plain' || type === 'text/html') && !found.has(type)) found.set(type, decodeBody(part));
}

/** `=?UTF-8?B?…?=` and `=?UTF-8?Q?…?=` words in a header. */
function decodeHeaderWords(value: string): string {
  return value
    .replace(/(\?=)\s+(=\?)/g, '$1$2')
    .replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_whole, charset: string, kind: string, text: string) => {
      const bytes = kind.toLowerCase() === 'b' ? Buffer.from(text, 'base64') : decodeQuotedPrintable(text.replace(/_/g, ' '));
      return bytes.toString(/^(iso-8859-1|latin1)$/i.test(charset) ? 'latin1' : 'utf8');
    });
}

function addresses(headerValue: string): string[] {
  return (headerValue.match(/[^\s<>,;:"']+@[^\s<>,;:"']+/g) ?? []).map((address) => address.toLowerCase());
}

/** Tags out, the usual entities back to characters, runs of blank space to one. Links keep their address. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<a\b[^>]*\bhref\s*=\s*"([^"]*)"[^>]*>/gi, ' $1 ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '\'')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseMessage(raw: Buffer): Message {
  const whole = splitPart(raw.toString(BYTES));
  const found = new Map<string, string>();
  textParts(whole, found);
  const html = found.get('text/html') ?? '';
  return {
    to: addresses(whole.headers.get('to') ?? ''),
    from: decodeHeaderWords(whole.headers.get('from') ?? ''),
    subject: decodeHeaderWords(whole.headers.get('subject') ?? ''),
    text: found.get('text/plain') ?? htmlToText(html),
    html,
  };
}

/** The one 6-digit code in a message's text. More than one different code, or none, is an error. */
export function sixDigitCode(message: Message): string {
  const codes = [...new Set(message.text.match(/(?<![\d#])\d{6}(?!\d)/g) ?? [])];
  if (codes.length !== 1) throw new Error(`expected one 6-digit code in "${message.subject}", found ${codes.length}`);
  return codes[0]!;
}

/** Every link in the message's text whose address starts with `prefix`, in order, without repeats. */
export function linksStarting(message: Message, prefix: string): string[] {
  const all = `${message.text} ${htmlToText(message.html)}`.match(/https?:\/\/[^\s<>"')\]]+/g) ?? [];
  return [...new Set(all.filter((link) => link.startsWith(prefix)))];
}
