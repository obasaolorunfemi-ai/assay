/* Tally: how many things your own app's checks have caught, what kind they were, and on which day.
   Assay itself never counts anything, sends anything, or phones home: a library that promises "no logging, no telemetry" cannot also keep a running score for its
   authors. If YOU want a counter ("12 invented citations blocked this month"), this is the piece: you feed it the reports your own code already has, it keeps
   only numbers and Assay's own words for what happened ("notfound", "figure-mismatch"), never the text, the citations or the quotes, and you decide where the
   numbers go and who sees them. To keep each caught item as well, give it an error log (see `errorlog`). */
import type { Bucket } from './types.js';
import type { ErrorLog } from './errorlog.js';

export interface TallyCounts { checked: number; ok: number; check: number; failed: number; skipped: number }
/** One check's counts. `byKind` counts only what was caught: items that failed or need a look. */
export interface CheckCounts extends TallyCounts { byKind: Record<string, number> }
export interface DayCounts extends TallyCounts { byCheck: Record<string, CheckCounts> }
export interface TallySnapshot extends DayCounts {
  /** The same counts for each day something was added, keyed by UTC date ("2026-01-31"). */
  byDay: Record<string, DayCounts>;
}
/** Counts saved earlier. A snapshot from a version without kinds or days is accepted. */
export type SavedCounts = TallyCounts & { byCheck?: Record<string, TallyCounts & { byKind?: Record<string, number> }>; byDay?: Record<string, SavedCounts> };

/** Any Assay report. */
export interface Reportable { verdicts?: Array<{ bucket: Bucket }>; violations?: unknown[] }

export interface Tally {
  /** Count the verdicts in any Assay report. `name` is the check ("citations", "quotes"…). */
  add(name: string, report: Reportable): void;
  /** Results that settled only after they were first counted (a `recheck`). They go to the error log and are not counted twice. */
  later?(name: string, report: Reportable): void;
  /** What has been counted so far. */
  snapshot(): TallySnapshot;
  /** Add counts that were kept elsewhere (another process, an earlier day), for example loaded from your own store. */
  merge(other: SavedCounts): void;
  /** The counts added since the last drain, which are then cleared. For `shareTally`: it sends only what has not been sent. */
  drain(): TallySnapshot;
  /** Put a drained snapshot back, when it could not be sent. */
  undrain(snapshot: SavedCounts): void;
  reset(): void;
}

export interface TallyOptions {
  /** Also keep each caught item, in a log of your own. */
  log?: ErrorLog;
  now?: () => Date;
}

const KEY = /^[a-z][a-z0-9-]{0,30}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The word a verdict uses for what happened. Only ever a short lower-case word, so a tally cannot be made to hold text. */
export function kindOf(verdict: unknown): string {
  const v = (verdict ?? {}) as Record<string, unknown>;
  const k = [v.status, v.state, v.outcome, v.code, v.kind].find((x) => typeof x === 'string') as string | undefined;
  return k !== undefined ? (KEY.test(k) ? k : 'other') : v.supported === false ? 'unsupported' : 'other';
}

/** The items in a report. A grounding report lists only what went wrong; each violation is one thing caught. */
export function itemsOf(report: Reportable): Array<{ bucket: Bucket; verdict: unknown }> {
  return report.verdicts ? report.verdicts.map((v) => ({ bucket: v.bucket, verdict: v })) : (report.violations ?? []).map((v) => ({ bucket: 'failed' as const, verdict: v }));
}

const zero = (): TallyCounts => ({ checked: 0, ok: 0, check: 0, failed: 0, skipped: 0 });
const emptyDay = (): DayCounts => ({ ...zero(), byCheck: {} });
const empty = (): TallySnapshot => ({ ...emptyDay(), byDay: {} });
const checkIn = (d: DayCounts, name: string): CheckCounts => (d.byCheck[name] ??= { ...zero(), byKind: {} });

function bump(c: TallyCounts, b: Bucket) {
  if (b === 'skip') { c.skipped++; return; }
  c.checked++;
  if (b === 'ok') c.ok++; else if (b === 'check') c.check++; else c.failed++;
}
function count(d: DayCounts, name: string, items: ReturnType<typeof itemsOf>) {
  const c = checkIn(d, name);
  for (const { bucket, verdict } of items) {
    bump(c, bucket); bump(d, bucket);
    if (bucket === 'check' || bucket === 'failed') { const k = kindOf(verdict); c.byKind[k] = (c.byKind[k] ?? 0) + 1; }
  }
}

const addCounts = (a: TallyCounts, b: TallyCounts) => { a.checked += b.checked | 0; a.ok += b.ok | 0; a.check += b.check | 0; a.failed += b.failed | 0; a.skipped += b.skipped | 0; };
function addDay(d: DayCounts, o: SavedCounts) {
  addCounts(d, o);
  for (const [name, v] of Object.entries(o.byCheck ?? {})) {
    if (!KEY.test(name)) continue;
    const c = checkIn(d, name);
    addCounts(c, v);
    for (const [k, n] of Object.entries(v.byKind ?? {})) if (KEY.test(k)) c.byKind[k] = (c.byKind[k] ?? 0) + (n | 0);
  }
}
function addSaved(t: TallySnapshot, o: SavedCounts) {
  addDay(t, o);
  for (const [day, v] of Object.entries(o.byDay ?? {})) if (DAY.test(day)) addDay((t.byDay[day] ??= emptyDay()), v);
}

export function createTally(opts: TallyOptions = {}): Tally {
  let all = empty();
  let pending = empty();
  // A log that breaks must not break the check that fed it.
  const keep = (name: string, report: Reportable) => { try { opts.log?.add(name, report); } catch { /* the counts still stand */ } };
  return {
    add(name, report) {
      if (!KEY.test(name)) throw new TypeError('a tally name is a short lower-case word such as "citations"');
      const items = itemsOf(report);
      const day = (opts.now?.() ?? new Date()).toISOString().slice(0, 10);
      for (const t of [all, pending]) { count(t, name, items); count((t.byDay[day] ??= emptyDay()), name, items); }
      keep(name, report);
    },
    later: keep,
    snapshot: () => structuredClone(all),
    merge: (o) => addSaved(all, o),
    drain() { const out = pending; pending = empty(); return out; },
    undrain: (o) => addSaved(pending, o),
    reset() { all = empty(); pending = empty(); },
  };
}
