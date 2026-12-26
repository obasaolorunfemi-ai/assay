/* Error log: keep each thing your checks caught, if you ask for it.
   Assay stores nothing by itself. This is for an app that wants its own record: it holds the caught items in memory and hands each one to `onEntry`,
   so you can write it wherever you decide. Nothing is sent anywhere. Unlike a tally, it holds TEXT (the citation, quote, figure or claim), so look
   after it as you would the drafts themselves. */
import type { Bucket } from './types.js';
import { itemsOf, kindOf, type Reportable } from './tally.js';

export interface CaughtError {
  /** When it was added (ISO time). */
  at: string;
  /** The check: "citations", "quotes"… */
  check: string;
  /** Assay's word for what happened: "notfound", "missing", "figure-mismatch"… */
  kind: string;
  /** `failed`: do not rely on it. `check`: a person should look, which includes what could not be checked ("unavailable", "limit"). */
  bucket: Extract<Bucket, 'check' | 'failed'>;
  message: string;
  /** What was checked: the citation, quote, figure, claim, link, DOI or line. */
  text: string;
}

export interface ErrorLogOptions {
  /** Called with each new entry: write it to your own store here. It may be async. */
  onEntry?: (entry: CaughtError) => unknown;
  /** Called when `onEntry` throws or rejects. The check itself carries on either way. */
  onEntryError?: (error: unknown, entry: CaughtError) => void;
  /** The most entries held in memory; the oldest go first. Default 1000. */
  max?: number;
  /** The most characters of `text` and of `message` kept. Default 500. */
  maxChars?: number;
  now?: () => Date;
}

export interface ErrorFilter { check?: string; kind?: string; bucket?: CaughtError['bucket']; since?: Date | string }

export interface ErrorLog {
  /** Keep what was caught in any Assay report. Passing the log to `createTally({ log })` does this for you. */
  add(name: string, report: Reportable): void;
  /** What is held, oldest first. */
  entries(filter?: ErrorFilter): CaughtError[];
  /** How many old entries were dropped to stay within `max`. */
  dropped(): number;
  /** Waits for any `onEntry` still running: call it before your process or request ends. */
  flush(): Promise<void>;
  clear(): void;
}

const str = (x: unknown) => (typeof x === 'string' ? x : '');

function textOf(verdict: unknown): string {
  const v = (verdict ?? {}) as Record<string, any>;
  if (v.claim && typeof v.claim === 'object') {
    const c = v.claim;
    // A gate claim has words; a figure to verify has parts.
    if (typeof c.text === 'string') return c.text;
    return `${[c.subject ?? c.indicator, c.geo, c.period].filter(Boolean).join(' ')}: ${c.value}${c.unit ? ` ${c.unit}` : ''}`;
  }
  // `source` is last: on most verdicts it names the database that answered, and only a reference verdict uses it for the words checked.
  return str(v.citation?.tag) || str(v.citation) || str(v.claim) || str(v.quote) || str(v.figure?.raw) || str(v.url) || str(v.doi) || str(v.name) || str(v.term) || str(v.line) || str(v.source);
}

export function createErrorLog(opts: ErrorLogOptions = {}): ErrorLog {
  const max = Math.max(1, Math.floor(opts.max ?? 1000));
  const maxChars = Math.max(1, Math.floor(opts.maxChars ?? 500));
  let held: CaughtError[] = [];
  let lost = 0;
  const writing = new Set<Promise<unknown>>();

  function hand(entry: CaughtError) {
    if (!opts.onEntry) return;
    const failed = (e: unknown) => { try { opts.onEntryError?.(e, entry); } catch { /* nothing more to do */ } };
    try {
      const r = opts.onEntry({ ...entry }) as PromiseLike<unknown> | undefined;
      if (r && typeof r.then === 'function') {
        const p: Promise<unknown> = Promise.resolve(r).catch(failed).finally(() => writing.delete(p));
        writing.add(p);
      }
    } catch (e) { failed(e); }
  }

  return {
    add(name, report) {
      const at = (opts.now?.() ?? new Date()).toISOString();
      for (const { bucket, verdict } of itemsOf(report)) {
        if (bucket !== 'check' && bucket !== 'failed') continue;
        const v = (verdict ?? {}) as Record<string, unknown>;
        const entry: CaughtError = { at, check: name, kind: kindOf(verdict), bucket, message: (str(v.message) || str(v.reason)).slice(0, maxChars), text: textOf(verdict).slice(0, maxChars) };
        held.push(entry);
        if (held.length > max) { held.shift(); lost++; }
        hand(entry);
      }
    },
    entries(f = {}) {
      const since = f.since === undefined ? '' : new Date(f.since).toISOString();
      return held.filter((e) => (!f.check || e.check === f.check) && (!f.kind || e.kind === f.kind) && (!f.bucket || e.bucket === f.bucket) && e.at >= since).map((e) => ({ ...e }));
    },
    dropped: () => lost,
    flush: async () => { while (writing.size) await Promise.all(writing); },
    clear() { held = []; lost = 0; },
  };
}
