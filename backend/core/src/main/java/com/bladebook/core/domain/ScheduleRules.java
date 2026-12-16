package com.bladebook.core.domain;

import java.time.DayOfWeek;
import java.time.LocalTime;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * The weekly editor's rules (ADR-008 decisions 2a, 3, 4, 5 and 8; ADR-MASTER section 6): block
 * templates become the stored per-day blocks, the stored blocks become templates again for editing, and
 * {@link #problems} says what stops a save. Shared with {@code web/src/shared/logic/schedule.ts}; both
 * pass {@code schedule-cases.json}, messages included.
 *
 * <p><b>Back to templates</b> (settled in Batch 2; the ADRs don't say how the editor reopens a saved
 * week): every block a template makes keeps the template's {@code seq}, so the blocks are grouped by
 * {@code seq} again. The days are the days with a block, the start and end the earliest start and latest
 * end, and a slot inside that range with no block on a day is switched off on that day.
 */
public final class ScheduleRules {

    /** ADR-008 decision 5. */
    public static final List<Integer> LESSON_LENGTHS = List.of(30, 45, 60, 90, 120);
    /** The most skaters per lesson a coach may choose, held as a setting (ADR-026 decision 1). */
    public static final int MAX_SKATERS = 2;
    /** ADR-008 decision 2a. */
    public static final int MAX_NAME = 40;
    /** Prices are under $10,000 (settled in Batch 2). */
    public static final int MAX_PRICE_MINOR = 999_999;

    /** Sunday first, as the calendars show it. */
    static final List<DayOfWeek> WEEK = List.of(DayOfWeek.SUNDAY, DayOfWeek.MONDAY, DayOfWeek.TUESDAY,
            DayOfWeek.WEDNESDAY, DayOfWeek.THURSDAY, DayOfWeek.FRIDAY, DayOfWeek.SATURDAY);

    private ScheduleRules() {
    }

    // ------------------------------------------------------------- validation

    /** Everything that stops a save, in the order the editor lists it. Empty means it can be saved. */
    public static List<String> problems(List<BlockTemplate> templates) {
        List<String> out = new ArrayList<>();
        if (templates.isEmpty()) {
            out.add("Add at least one block.");
            return out;
        }
        Set<Integer> seqs = new HashSet<>();
        for (BlockTemplate template : templates) {
            if (template.seq() <= 0 || !seqs.add(template.seq())) {
                out.add("Two blocks have the same number. Reload the page and try again.");
                break;
            }
        }
        for (BlockTemplate template : templates) {
            String label = template.label();
            String name = template.name().trim();
            if (name.length() > MAX_NAME) {
                out.add("A block name can be up to " + MAX_NAME + " characters.");
            } else if (name.chars().anyMatch(Character::isISOControl)) {
                out.add("A block name has a character it can’t hold.");
            }
            boolean lengthOk = template.lessonMinutes() != null && LESSON_LENGTHS.contains(template.lessonMinutes());
            if (template.startTime() == null) {
                out.add(label + " needs a start time.");
            }
            if (!lengthOk) {
                out.add(label + " needs a lesson length.");
            }
            if (template.startTime() != null && lengthOk) {
                if (template.endTime() == null && !template.startTime().isBefore(Slots.DEFAULT_END)) {
                    out.add(label + " needs an end time.");
                } else if (template.endTime() != null && !template.endTime().isAfter(template.startTime())) {
                    out.add(label + " ends before it starts.");
                } else if (slots(template).isEmpty()) {
                    out.add(label + " is too short for one " + template.lessonMinutes() + "-minute lesson.");
                }
            }
            if (template.days().isEmpty()) {
                out.add(label + " has no days selected. Pick at least one day.");
            }
            if (template.priceMinor() == null || template.priceMinor() < 0) {
                out.add(label + " needs a price.");
            } else if (template.priceMinor() > MAX_PRICE_MINOR) {
                out.add(label + "’s price must be under $10,000.");
            }
            if (template.maxSkaters() == null || template.maxSkaters() < 1 || template.maxSkaters() > MAX_SKATERS) {
                out.add(label + " can have 1 or " + MAX_SKATERS + " skaters per lesson.");
            }
            if (template.iceType() == null) {
                out.add(label + " has no ice type. Pick one.");
            }
            if (timesValid(template) && !template.days().isEmpty()
                    && template.days().stream().allMatch(day -> runs(template, day).isEmpty())) {
                out.add("Every time in " + label + " is switched off. Switch some back on, or delete the block.");
            }
        }
        out.addAll(overlaps(templates));
        return out;
    }

    private static List<String> overlaps(List<BlockTemplate> templates) {
        List<String> out = new ArrayList<>();
        for (DayOfWeek day : WEEK) {
            for (int index = 0; index < templates.size(); index++) {
                BlockTemplate block = templates.get(index);
                if (!timesValid(block) || !block.days().contains(day)) {
                    continue;
                }
                for (int laterIndex = index + 1; laterIndex < templates.size(); laterIndex++) {
                    BlockTemplate laterBlock = templates.get(laterIndex);
                    if (timesValid(laterBlock) && laterBlock.days().contains(day)
                            && overlap(runs(block, day), runs(laterBlock, day))) {
                        out.add(dayName(day) + ": " + block.label() + " (" + range(block.startTime(), block.effectiveEnd())
                                + ") and " + laterBlock.label() + " ("
                                + range(laterBlock.startTime(), laterBlock.effectiveEnd()) + ") overlap in time.");
                    }
                }
            }
        }
        return out;
    }

    private static boolean overlap(List<int[]> runs, List<int[]> otherRuns) {
        for (int[] run : runs) {
            for (int[] otherRun : otherRuns) {
                if (run[0] < otherRun[1] && otherRun[0] < run[1]) {
                    return true;
                }
            }
        }
        return false;
    }

    // ------------------------------------------------------- templates → blocks

    /**
     * Each day's stored blocks, in time order: one per contiguous run of slots left on. Templates whose
     * times aren't valid make none.
     */
    public static Map<DayOfWeek, List<ScheduleBlock>> blocks(List<BlockTemplate> templates) {
        Map<DayOfWeek, List<ScheduleBlock>> out = new EnumMap<>(DayOfWeek.class);
        for (BlockTemplate template : templates) {
            if (!timesValid(template)) {
                continue;
            }
            String name = template.name().trim().isEmpty() ? null : template.name().trim();
            for (DayOfWeek day : template.days()) {
                for (int[] run : runs(template, day)) {
                    out.computeIfAbsent(day, ignored -> new ArrayList<>()).add(new ScheduleBlock(template.seq(), name,
                            Slots.time(run[0]), Slots.time(run[1]), template.lessonMinutes(),
                            template.priceMinor() == null ? 0 : template.priceMinor(), 0,
                            template.maxSkaters() == null ? 1 : template.maxSkaters(), template.iceType()));
                }
            }
        }
        out.values().forEach(dayBlocks -> dayBlocks.sort(Comparator.comparing(ScheduleBlock::startTime)));
        return out;
    }

    /**
     * The schedule to store.
     *
     * @throws DomainException INVALID on field {@code blocks}, every problem on its own line
     */
    public static WeeklySchedule toWeekly(List<BlockTemplate> templates, long scheduleVersion) {
        List<String> problems = problems(templates);
        if (!problems.isEmpty()) {
            throw DomainException.invalid("blocks", String.join("\n", problems));
        }
        return new WeeklySchedule(blocks(templates), scheduleVersion);
    }

    // ------------------------------------------------------- blocks → templates

    /** The templates the editor shows for a stored schedule, ordered by {@code seq}. See the class note. */
    public static List<BlockTemplate> fromWeekly(WeeklySchedule weekly) {
        Map<Integer, Map<DayOfWeek, List<ScheduleBlock>>> bySeq = new TreeMap<>();
        for (DayOfWeek day : WEEK) {
            for (ScheduleBlock block : weekly.blocksOn(day)) {
                bySeq.computeIfAbsent(block.seq(), ignored -> new EnumMap<>(DayOfWeek.class))
                        .computeIfAbsent(day, ignored -> new ArrayList<>()).add(block);
            }
        }
        List<BlockTemplate> out = new ArrayList<>();
        bySeq.forEach((seq, days) -> {
            ScheduleBlock first = days.values().iterator().next().get(0);
            LocalTime start = LocalTime.MAX;
            LocalTime end = LocalTime.MIN;
            for (List<ScheduleBlock> bs : days.values()) {
                for (ScheduleBlock block : bs) {
                    start = block.startTime().isBefore(start) ? block.startTime() : start;
                    end = block.endTime().isAfter(end) ? block.endTime() : end;
                }
            }
            List<LocalTime> all = Slots.expand(start, end, first.lessonMinutes());
            Map<DayOfWeek, Set<LocalTime>> off = new EnumMap<>(DayOfWeek.class);
            days.forEach((day, bs) -> {
                Set<LocalTime> dayOff = new HashSet<>();
                for (LocalTime slot : all) {
                    if (bs.stream().noneMatch(block -> !slot.isBefore(block.startTime()) && slot.isBefore(block.endTime()))) {
                        dayOff.add(slot);
                    }
                }
                off.put(day, dayOff);
            });
            out.add(new BlockTemplate(seq, first.blockName() == null ? "" : first.blockName(), start, end,
                    first.lessonMinutes(), first.priceMinor(), first.maxSkaters(), first.iceType(),
                    EnumSet.copyOf(days.keySet()), off));
        });
        return out;
    }

    /** One above the highest {@code seq}: numbers are never renumbered (ADR-008 decision 2a). */
    public static int nextSeq(List<BlockTemplate> templates) {
        return templates.stream().mapToInt(BlockTemplate::seq).max().orElse(0) + 1;
    }

    // ---------------------------------------------------------------- wording

    /** {@code 6–11:30 AM}, {@code 10 AM–5 PM}: the first meridiem is dropped when both match. */
    public static String range(LocalTime from, LocalTime to) {
        String ma = meridiem(from);
        String mb = meridiem(to);
        return ma.equals(mb) ? clock(from) + "–" + clock(to) + " " + mb : clock(from) + " " + ma + "–" + clock(to) + " " + mb;
    }

    private static String clock(LocalTime time) {
        int hour = time.getHour() % 12 == 0 ? 12 : time.getHour() % 12;
        return time.getMinute() == 0 ? Integer.toString(hour) : hour + ":" + String.format("%02d", time.getMinute());
    }

    private static String meridiem(LocalTime time) {
        return time.getHour() < 12 ? "AM" : "PM";
    }

    private static String dayName(DayOfWeek day) {
        return day.getDisplayName(TextStyle.FULL, Locale.US);
    }

    // ---------------------------------------------------------------- helpers

    private static boolean timesValid(BlockTemplate template) {
        if (template.startTime() == null || template.lessonMinutes() == null
                || !LESSON_LENGTHS.contains(template.lessonMinutes())) {
            return false;
        }
        if (template.endTime() != null && !template.endTime().isAfter(template.startTime())) {
            return false;
        }
        return !slots(template).isEmpty();
    }

    private static List<LocalTime> slots(BlockTemplate template) {
        return Slots.expand(template.startTime(), template.effectiveEnd(), template.lessonMinutes());
    }

    /** Contiguous runs of the slots left on, as {start, end} minutes. */
    private static List<int[]> runs(BlockTemplate template, DayOfWeek day) {
        List<int[]> out = new ArrayList<>();
        int len = template.lessonMinutes();
        int[] cur = null;
        for (LocalTime slot : slots(template)) {
            if (template.isOff(day, slot)) {
                cur = null;
                continue;
            }
            int minutes = Slots.minutes(slot);
            if (cur != null && cur[1] == minutes) {
                cur[1] = minutes + len;
            } else {
                cur = new int[] {minutes, minutes + len};
                out.add(cur);
            }
        }
        return out;
    }
}
