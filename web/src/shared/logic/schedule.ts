/**
 * The weekly editor's rules, in step with backend/core (Slots, ScheduleRules, Weeks). Both pass the same
 * hand-written cases in schedule-cases.json at the repo root (ADR-013 decision 3b), messages included,
 * so what the editor shows live is what the server says on save.
 *
 * Times are the coach's local "HH:mm". Days are 0 (Sunday) to 6 (Saturday).
 */

export const LESSON_LENGTHS = [30, 45, 60, 90, 120] as const;
/** The most skaters per lesson a coach may choose (ADR-026 d1). */
export const MAX_SKATERS = 2;
export const MAX_NAME = 40;
export const MAX_PRICE_MINOR = 999_999;
/** Where slots run to when a block's end is blank (ADR-008 d4). */
export const DEFAULT_END = '19:00';
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December'] as const;

/** One block as the coach edits it (a "tab", ADR-008 d3). Any field may be blank while editing. */
export interface Template {
  seq: number;
  name: string;
  startTime: string | null;
  endTime: string | null;
  lessonMinutes: number | null;
  priceMinor: number | null;
  maxSkaters: number | null;
  iceType: string | null;
  days: number[];
  /** Slots switched off, by day: {"1": ["07:00"]}. */
  off: Record<string, string[]>;
}

export interface Block {
  seq: number;
  startTime: string;
  endTime: string;
}

// ------------------------------------------------------------------ times

export const toMinutes = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export const toTime = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Every quarter hour from 12:00 AM to 11:45 PM (ADR-MASTER section 6). */
export const QUARTER_HOURS: string[] = Array.from({ length: 96 }, (_, quarter) => toTime(quarter * 15));

const hour12 = (minutes: number) => { const hour = Math.floor(minutes / 60) % 12; return hour === 0 ? 12 : hour; };
const meridiem = (minutes: number) => (minutes < 720 ? 'AM' : 'PM');
const clock = (minutes: number) =>
  (minutes % 60 === 0 ? `${hour12(minutes)}` : `${hour12(minutes)}:${String(minutes % 60).padStart(2, '0')}`);

/** "6:30 AM". */
export const formatTime = (time: string): string => {
  const minutes = toMinutes(time);
  return `${hour12(minutes)}:${String(minutes % 60).padStart(2, '0')} ${meridiem(minutes)}`;
};

/** "6–11:30 AM", "10 AM–5 PM": the first meridiem is dropped when both match. */
export function range(start: string, end: string): string {
  const ma = toMinutes(start), mb = toMinutes(end);
  return meridiem(ma) === meridiem(mb)
    ? `${clock(ma)}–${clock(mb)} ${meridiem(mb)}`
    : `${clock(ma)} ${meridiem(ma)}–${clock(mb)} ${meridiem(mb)}`;
}

// ------------------------------------------------------------------ slots

/** Back-to-back slots from start to end (or 7:00 PM); a blank length gives 30-minute slots. */
export function slots(start: string | null, end: string | null, minutes: number | null): string[] {
  if (!start) return [];
  const len = minutes && minutes > 0 ? minutes : 30;
  const to = toMinutes(end ?? DEFAULT_END);
  const out: string[] = [];
  for (let slotStart = toMinutes(start); slotStart + len <= to; slotStart += len) out.push(toTime(slotStart));
  return out;
}

const effectiveEnd = (template: Template) => template.endTime ?? DEFAULT_END;
const templateSlots = (template: Template) => slots(template.startTime, effectiveEnd(template), template.lessonMinutes);
export const isOff = (template: Template, day: number, slot: string) => (template.off[String(day)] ?? []).includes(slot);

/** Contiguous runs of the slots left on, as [start, end] minutes. */
function runs(template: Template, day: number): Array<[number, number]> {
  const len = template.lessonMinutes ?? 30;
  const out: Array<[number, number]> = [];
  let cur: [number, number] | null = null;
  for (const slot of templateSlots(template)) {
    if (isOff(template, day, slot)) { cur = null; continue; }
    const slotStart = toMinutes(slot);
    if (cur && cur[1] === slotStart) cur[1] = slotStart + len;
    else { cur = [slotStart, slotStart + len]; out.push(cur); }
  }
  return out;
}

function timesValid(template: Template): boolean {
  if (!template.startTime || template.lessonMinutes == null) return false;
  if (!(LESSON_LENGTHS as readonly number[]).includes(template.lessonMinutes)) return false;
  if (template.endTime && toMinutes(template.endTime) <= toMinutes(template.startTime)) return false;
  return templateSlots(template).length > 0;
}

/** Each day's stored blocks: one per contiguous run of slots left on (ADR-008 d4). */
export function templateBlocks(templates: Template[]): Record<string, Block[]> {
  const out: Record<string, Block[]> = {};
  for (const template of templates) {
    if (!timesValid(template)) continue;
    for (const day of template.days) {
      for (const [runStart, runEnd] of runs(template, day)) {
        (out[String(day)] ??= []).push({ seq: template.seq, startTime: toTime(runStart), endTime: toTime(runEnd) });
      }
    }
  }
  for (const day of Object.keys(out)) out[day].sort((left, right) => toMinutes(left.startTime) - toMinutes(right.startTime));
  return out;
}

/** How many lessons a template makes on a day. */
export const lessonsOn = (template: Template, day: number): number =>
  timesValid(template) && template.days.includes(day)
    ? templateSlots(template).filter((slot) => !isOff(template, day, slot)).length
    : 0;

// ------------------------------------------------------------- validation

export const label = (template: Template): string => (template.name.trim() ? template.name.trim() : `Block ${template.seq}`);

/** Everything that stops a save, worded as the server words it. Empty means it can be saved. */
export function problems(templates: Template[]): string[] {
  if (!templates.length) return ['Add at least one block.'];
  const out: string[] = [];
  const seqs = new Set<number>();
  for (const template of templates) {
    if (template.seq <= 0 || seqs.has(template.seq)) {
      out.push('Two blocks have the same number. Reload the page and try again.');
      break;
    }
    seqs.add(template.seq);
  }
  for (const template of templates) {
    const labelText = label(template);
    const name = template.name.trim();
    if (name.length > MAX_NAME) out.push(`A block name can be up to ${MAX_NAME} characters.`);
    else if (/[\u0000-\u001f\u007f-\u009f]/.test(name)) out.push('A block name has a character it can’t hold.');
    const lengthOk = template.lessonMinutes != null
      && (LESSON_LENGTHS as readonly number[]).includes(template.lessonMinutes);
    if (!template.startTime) out.push(`${labelText} needs a start time.`);
    if (!lengthOk) out.push(`${labelText} needs a lesson length.`);
    if (template.startTime && lengthOk) {
      if (!template.endTime && toMinutes(template.startTime) >= toMinutes(DEFAULT_END)) {
        out.push(`${labelText} needs an end time.`);
      } else if (template.endTime && toMinutes(template.endTime) <= toMinutes(template.startTime)) {
        out.push(`${labelText} ends before it starts.`);
      } else if (!templateSlots(template).length) {
        out.push(`${labelText} is too short for one ${template.lessonMinutes}-minute lesson.`);
      }
    }
    if (!template.days.length) out.push(`${labelText} has no days selected. Pick at least one day.`);
    if (template.priceMinor == null || template.priceMinor < 0) out.push(`${labelText} needs a price.`);
    else if (template.priceMinor > MAX_PRICE_MINOR) out.push(`${labelText}’s price must be under $10,000.`);
    if (template.maxSkaters == null || template.maxSkaters < 1 || template.maxSkaters > MAX_SKATERS) {
      out.push(`${labelText} can have 1 or ${MAX_SKATERS} skaters per lesson.`);
    }
    if (!template.iceType) out.push(`${labelText} has no ice type. Pick one.`);
    if (timesValid(template) && template.days.length && template.days.every((day) => runs(template, day).length === 0)) {
      out.push(`Every time in ${labelText} is switched off. Switch some back on, or delete the block.`);
    }
  }
  for (let day = 0; day < 7; day++) {
    for (let index = 0; index < templates.length; index++) {
      const first = templates[index];
      if (!timesValid(first) || !first.days.includes(day)) continue;
      for (let otherIndex = index + 1; otherIndex < templates.length; otherIndex++) {
        const second = templates[otherIndex];
        if (!timesValid(second) || !second.days.includes(day)) continue;
        const clash = runs(first, day).some(([as, ae]) => runs(second, day).some(([bs, be]) => as < be && bs < ae));
        if (clash) {
          out.push(`${DAYS_LONG[day]}: ${label(first)} (${range(first.startTime!, effectiveEnd(first))}) and `
            + `${label(second)} (${range(second.startTime!, effectiveEnd(second))}) overlap in time.`);
        }
      }
    }
  }
  return out;
}

/** One above the highest seq: numbers are never reused or renumbered (ADR-008 d2a). */
export const nextSeq = (templates: Template[]): number =>
  templates.reduce((highest, template) => Math.max(highest, template.seq), 0) + 1;

// ------------------------------------------------------------------ money

/** "$50", "$45.01", "$1,250". Amounts are integer cents (ADR-MASTER section 3). */
export function formatMoney(minor: number): string {
  const whole = Math.floor(minor / 100).toLocaleString('en-US');
  return minor % 100 === 0 ? `$${whole}` : `$${whole}.${String(minor % 100).padStart(2, '0')}`;
}

/** A typed price in cents; null when blank; undefined when it can't be read. */
export function parseMoney(typed: string): number | null | undefined {
  const cleaned = typed.trim().replace(/^\$/, '').replace(/,/g, '');
  if (!cleaned) return null;
  const match = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return undefined;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

/** The odd-cents warning (ADR-031 d13): shown when a shared lesson's price doesn't split evenly. */
export function oddCentsWarning(priceMinor: number | null, maxSkaters: number | null): string | null {
  if (priceMinor == null || !maxSkaters || maxSkaters < 2 || priceMinor % maxSkaters === 0) return null;
  const base = Math.floor(priceMinor / maxSkaters), extra = priceMinor % maxSkaters;
  const shares = Array.from({ length: maxSkaters }, (_, index) => formatMoney(base + (index < extra ? 1 : 0)));
  const list = shares.length === 2 ? `${shares[0]} and ${shares[1]}` : `${shares.slice(0, -1).join(', ')} and ${shares[shares.length - 1]}`;
  const who = extra === 1 ? 'One family' : `${extra} families`;
  return `Split ${maxSkaters} ways, ${formatMoney(priceMinor)} is ${list}. ${who} will pay a cent more.`;
}

// ------------------------------------------------------------------ dates

/** Plain calendar dates as "YYYY-MM-DD", with no time zone in them. */
const parse = (iso: string) => {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
};
const iso = (dt: Date) => dt.toISOString().slice(0, 10);

export const addDays = (date: string, days: number): string => {
  const day = parse(date);
  day.setUTCDate(day.getUTCDate() + days);
  return iso(day);
};
export const dayOfWeek = (date: string): number => parse(date).getUTCDay();
/** The Sunday that starts the date's Sunday–Saturday week. */
export const weekStart = (date: string): string => addDays(date, -dayOfWeek(date));
export const monthStart = (date: string): string => `${date.slice(0, 8)}01`;
export const addMonths = (first: string, months: number): string => {
  const day = parse(first);
  day.setUTCMonth(day.getUTCMonth() + months, 1);
  return iso(day);
};
export const monthEnd = (first: string): string => addDays(addMonths(first, 1), -1);

/** "Nov 8". */
export const shortDate = (date: string): string => { const day = parse(date); return `${MONTHS[day.getUTCMonth()]} ${day.getUTCDate()}`; };
/** "Monday, November 9". */
export const longDate = (date: string): string => {
  const day = parse(date);
  return `${DAYS_LONG[day.getUTCDay()]}, ${MONTHS_LONG[day.getUTCMonth()]} ${day.getUTCDate()}`;
};

/** Today's date in the coach's time zone, never the browser's. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// ------------------------------------------------ time off and special schedules (Batch 6)

/** A special schedule shows one column per date, so it runs at most 31 days; time off at most 366 (TempRules). */
export const MAX_SPECIAL_DAYS = 31;
export const MAX_TIME_OFF_DAYS = 366;

/** Every date from {@code a} to {@code b} inclusive, at most {@code max}. */
export function datesBetween(from: string, to: string, max = MAX_TIME_OFF_DAYS + 1): string[] {
  const out: string[] = [];
  if (!from || !to || to < from) return out;
  for (let day = from; day <= to && out.length < max; day = addDays(day, 1)) out.push(day);
  return out;
}

/** "Dec 21", "Dec 21 – 27", "Nov 30 – Dec 4": the design's date ranges. */
export function dateRange(from: string, to: string): string {
  if (from === to) return shortDate(from);
  return from.slice(0, 7) === to.slice(0, 7)
    ? `${shortDate(from)} – ${Number(to.slice(8))}`
    : `${shortDate(from)} – ${shortDate(to)}`;
}

/** A special schedule's block on one date: the weekday's rules with that date's times off ({@code off} is keyed by date). */
export const forDate = (template: Template, date: string): Template => {
  const dow = dayOfWeek(date);
  return { ...template, days: [dow], off: { [String(dow)]: template.off[date] ?? [] } };
};

/** A special schedule's block checks: the weekly ones, on one day standing for every date, worded for dates. */
export function specialProblems(templates: Template[]): string[] {
  return problems(templates.map((template) => ({ ...template, days: [1], off: {} })))
    .map((problem) => (problem.startsWith('Monday: ') ? `On these dates, ${problem.slice('Monday: '.length)}` : problem));
}

export interface TempSummary { tempId: string; kind: 'TIME_OFF' | 'SPECIAL'; displayName: string; startDate: string; endDate: string }

/** The date checks the server makes (TempRules), worded the same, for the form before review. */
/** Time off whose first day is today or earlier has begun: its first day stays (G-30, Batch 21). */
export const timeOffStarted = (savedStart: string | null, today: string): boolean => !!savedStart && savedStart <= today;
export const TIME_OFF_STARTED = 'This time off has already started, so its first day stays.';

/** The dates from today on that are in range `included` but not in range `excluded`, as [first, last] runs (design: onlyIn()). */
export function onlyIn(included: { sd: string; ed: string }, excluded: { sd: string; ed: string }, today: string):
  Array<[string, string]> {
  const out: Array<[string, string]> = [];
  let run: [string, string] | null = null;
  for (const day of datesBetween(included.sd, included.ed)) {
    if (day >= today && (day < excluded.sd || day > excluded.ed)) {
      if (run) run[1] = day; else out.push(run = [day, day]);
    } else run = null;
  }
  return out;
}

/** "Nov 20 and Nov 27 – 28". */
export const runsText = (runs: Array<[string, string]>): string => runs.map(([from, to]) => dateRange(from, to)).join(' and ');

export function tempProblems(kind: TempSummary['kind'], name: string, sd: string, ed: string, others: TempSummary[], today: string,
  self: string | null, savedStart: string | null): string[] {
  const off = kind === 'TIME_OFF';
  const out: string[] = [];
  if (name.trim().length > MAX_NAME) out.push(`The name can be up to ${MAX_NAME} characters.`);
  if (!sd || !ed) { out.push(off ? 'Time off needs a first and last day.' : 'A special schedule needs a start and end date.'); return out; }
  if (ed < sd) { out.push(off ? 'The last day is before the first day.' : 'The end date is before the start date.'); return out; }
  // Editing time off (G-30, Batch 21): one that has begun keeps its first day, and its last day can't move before today.
  if (off && self && timeOffStarted(savedStart, today) && sd !== savedStart) out.push(TIME_OFF_STARTED);
  else if (sd < today && sd !== savedStart) out.push(off ? 'The first day off can’t be in the past.' : 'The start date can’t be in the past.');
  if (off && self && ed < today) out.push('The last day can’t be before today.');
  const days = datesBetween(sd, ed).length;
  if (off && days > MAX_TIME_OFF_DAYS) out.push(`Time off can be at most ${MAX_TIME_OFF_DAYS} days. Add another for the rest.`);
  else if (!off && days > MAX_SPECIAL_DAYS) out.push(`A special schedule can be at most ${MAX_SPECIAL_DAYS} days.`);
  for (const other of others) {
    if (other.tempId === self) continue;
    const overlapStart = sd > other.startDate ? sd : other.startDate, overlapEnd = ed < other.endDate ? ed : other.endDate;
    if (overlapStart <= overlapEnd) {
      out.push(`These dates overlap ${other.displayName} (${dateRange(other.startDate, other.endDate)}) on `
        + `${dateRange(overlapStart, overlapEnd)}. Edit ${other.displayName} to change those days, or choose dates outside it.`);
    }
  }
  return out;
}
