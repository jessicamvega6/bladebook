// The flows' mailbox: the test mail bucket, read with the AWS CLI under whatever AWS sign-in the run has (on GitHub
// Actions, the reader role, which can do nothing else). Every call names the bucket's owner, so a bucket of the same
// name in another account is never read.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseMessage, type Message } from './mime.ts';
import { checkTarget, DEV, type BucketTag, type Target } from './target.ts';

interface Listed { readonly Key: string; readonly LastModified: string }

function aws(args: readonly string[]): Buffer {
  return execFileSync('aws', args, { maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

/** Reads the bucket's tags and refuses anything but dev built from seed data. Run once, before any flow. */
export function refuseUnlessDevOnSeedData(target: Target = DEV): void {
  const answer = JSON.parse(aws(['s3api', 'get-bucket-tagging', '--bucket', target.mailBucket,
    '--expected-bucket-owner', target.account, '--output', 'json']).toString('utf8')) as { TagSet?: BucketTag[] };
  checkTarget(answer.TagSet ?? []);
}

export interface WaitOptions {
  /** How long to keep looking, in milliseconds. */
  readonly timeoutMs?: number;
  /** Only a message this accepts counts; others to the same address are left for a later wait. */
  readonly matching?: (message: Message) => boolean;
}

export class Mailbox {
  /** Messages already fetched, by key: the bucket is listed again on every look, each message fetched once. */
  private readonly fetched = new Map<string, Message | null>();
  private readonly target: Target;
  private readonly since: number;
  /** Where a message is held while it's read: an owner-only temporary folder, each file deleted once parsed. */
  private readonly folder = mkdtempSync(join(tmpdir(), 'bladebook-e2e-mail-'));

  /** {@code since}: messages stored before this (less a minute, for clocks that differ) are another run's. */
  constructor(since: Date = new Date(), target: Target = DEV) {
    this.target = target;
    this.since = since.getTime() - 60_000;
  }

  private look(): void {
    const listed = JSON.parse(aws(['s3api', 'list-objects-v2', '--bucket', this.target.mailBucket, '--prefix', this.target.mailPrefix,
      '--expected-bucket-owner', this.target.account, '--query', 'Contents[].{Key: Key, LastModified: LastModified}',
      '--output', 'json']).toString('utf8') || 'null') as Listed[] | null;
    for (const object of listed ?? []) {
      if (this.fetched.has(object.Key) || Date.parse(object.LastModified) < this.since) continue;
      let message: Message | null = null;
      try {
        const saved = join(this.folder, `${this.fetched.size}.eml`);
        aws(['s3api', 'get-object', '--bucket', this.target.mailBucket, '--key', object.Key,
          '--expected-bucket-owner', this.target.account, saved]);
        message = parseMessage(readFileSync(saved));
        rmSync(saved, { force: true });
      } catch {
        // Anything that can't be fetched and read as a message is never looked at again.
      }
      this.fetched.set(object.Key, message);
    }
  }

  /** Every message to the address that has arrived so far, oldest first as the bucket lists them. */
  sentTo(address: string, matching: (message: Message) => boolean = () => true): Message[] {
    this.look();
    const wanted = address.toLowerCase();
    return [...this.fetched.values()]
      .filter((message): message is Message => message !== null && message.to.includes(wanted) && matching(message));
  }

  /** The newest matching message to the address, looking every 3 seconds until one arrives or the time runs out. */
  async waitFor(address: string, options: WaitOptions = {}): Promise<Message> {
    const deadline = Date.now() + (options.timeoutMs ?? 120_000);
    for (;;) {
      const found = this.sentTo(address, options.matching);
      if (found.length) return found[found.length - 1]!;
      if (Date.now() >= deadline) throw new Error(`no matching email to ${address} arrived in time`);
      await new Promise((resolve) => setTimeout(resolve, 3_000));
    }
  }
}
