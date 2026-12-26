/**
 * Quick date ranges for the coach's Payments and Lessons pages: one tap fills From and To.
 * Dates are the coach's own calendar dates ("YYYY-MM-DD"), worked out from today in the coach's time zone.
 */
import { addDays, monthEnd, monthStart, weekStart } from '../../shared/logic/schedule';

export interface DateRange { from: string; to: string }

/** The longest range the server lists in one go, counted from the first day to the last. */
const LONGEST_RANGE_DAYS = 365;

/** Today alone. */
export const todayRange = (today: string): DateRange => ({ from: today, to: today });
/** The Sunday-to-Saturday week today falls in. */
export const thisWeekRange = (today: string): DateRange => ({ from: weekStart(today), to: addDays(weekStart(today), 6) });
/** The first to the last day of today's month. */
export const thisMonthRange = (today: string): DateRange => ({ from: monthStart(today), to: monthEnd(monthStart(today)) });
/** As far back as one range can reach, up to today: where every lesson still unpaid is looked for. */
export const allUnpaidRange = (today: string): DateRange => ({ from: addDays(today, -LONGEST_RANGE_DAYS), to: today });

export interface RangePreset { label: string; range: DateRange; on: boolean }

/** A row of range buttons. The one matching the dates on screen shows as pressed. */
export function RangePresets({ presets, onPick }: { presets: RangePreset[]; onPick: (preset: RangePreset) => void }) {
  return (
    <div className="range-presets" role="group" aria-label="Quick date ranges">
      {presets.map((preset) => (
        <button key={preset.label} type="button" className={`range-presets__opt${preset.on ? ' is-on' : ''}`} aria-pressed={preset.on}
          onClick={() => onPick(preset)}>{preset.label}</button>
      ))}
    </div>
  );
}

/** Whether these dates are exactly this range. */
export const sameRange = (range: DateRange, from: string, to: string): boolean => range.from === from && range.to === to;
