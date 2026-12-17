package com.bladebook.core.domain;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * The checks on time off and special schedules before review (ADR-MASTER section 6; FeatureDecriptions/Schedule
 * Creater.md, "Checks before review"; C_Coach Time Off.md). An overlap with another one is rejected, never warned
 * about, and the message names it, the dates they share, and the way out.
 *
 * <p>Lengths (settled in Batch 6): a special schedule runs at most 31 days, as many as the editor shows one column
 * each; time off at most 366.
 */
public final class TempRules {

    static final int MAX_SPECIAL_DAYS = 31;
    static final int MAX_TIME_OFF_DAYS = 366;
    /** The website's words too (web/src/shared/logic/schedule.ts TIME_OFF_STARTED). */
    static final String TIME_OFF_STARTED = "This time off has already started, so its first day stays.";

    private TempRules() {
    }

    /**
     * Everything that stops it being reviewed. Empty means it can be saved.
     *
     * @param others every other time off and special schedule the coach has (this one, by its id, is skipped)
     * @param savedStart the start it had when it was opened for editing, or {@code null} for a new one: an edit may
     *                   keep a start that has passed (a camp that's running), but can't move one into the past
     */
    public static List<String> problems(TempSchedule temp, List<TempSchedule> others, LocalDate today,
                                        LocalDate savedStart) {
        boolean off = temp.kind() == TempSchedule.Kind.TIME_OFF;
        List<String> out = new ArrayList<>();
        if (temp.name().length() > ScheduleRules.MAX_NAME) {
            out.add("The name can be up to " + ScheduleRules.MAX_NAME + " characters.");
        } else if (temp.name().chars().anyMatch(Character::isISOControl)) {
            out.add("The name has a character it can’t hold.");
        }
        if (temp.startDate() == null || temp.endDate() == null) {
            out.add(off ? "Time off needs a first and last day." : "A special schedule needs a start and end date.");
        } else if (temp.endDate().isBefore(temp.startDate())) {
            out.add(off ? "The last day is before the first day." : "The end date is before the start date.");
        } else {
            // Editing time off (G-30, Batch 21): once it has begun its first day stays, and its last day can't move
            // before today.
            boolean started = off && savedStart != null && !savedStart.isAfter(today);
            if (started && !temp.startDate().equals(savedStart)) {
                out.add(TIME_OFF_STARTED);
            } else if (temp.startDate().isBefore(today) && !temp.startDate().equals(savedStart)) {
                out.add(off ? "The first day off can’t be in the past." : "The start date can’t be in the past.");
            }
            if (off && savedStart != null && temp.endDate().isBefore(today)) {
                out.add("The last day can’t be before today.");
            }
            long days = temp.dates().size();
            if (off && days > MAX_TIME_OFF_DAYS) {
                out.add("Time off can be at most " + MAX_TIME_OFF_DAYS + " days. Add another for the rest.");
            } else if (!off && days > MAX_SPECIAL_DAYS) {
                out.add("A special schedule can be at most " + MAX_SPECIAL_DAYS + " days.");
            }
            for (TempSchedule other : others) {
                if (other.tempId().equals(temp.tempId())) {
                    continue;
                }
                LocalDate[] shared = temp.overlap(other);
                if (shared != null) {
                    out.add("These dates overlap " + other.displayName() + " (" + range(other.startDate(), other.endDate())
                            + ") on " + range(shared[0], shared[1]) + ". Edit " + other.displayName()
                            + " to change those days, or choose dates outside it.");
                }
            }
        }
        if (!off) {
            out.addAll(blockProblems(temp));
        }
        return out;
    }

    /** The weekly editor's block checks, on one day standing for every date, worded for dates. */
    private static List<String> blockProblems(TempSchedule temp) {
        List<BlockTemplate> asOneDay = temp.templates().stream().map(block -> new BlockTemplate(block.seq(), block.name(),
                block.startTime(), block.endTime(), block.lessonMinutes(), block.priceMinor(), block.maxSkaters(),
                block.iceType(), Set.of(DayOfWeek.MONDAY), null)).toList();
        String monday = DayOfWeek.MONDAY.getDisplayName(TextStyle.FULL, Locale.US) + ": ";
        return ScheduleRules.problems(asOneDay).stream().map(problem -> problem.startsWith(monday)
                ? "On these dates, " + problem.substring(monday.length()) : problem).toList();
    }

    /** {@code Dec 21 – 27}, {@code Nov 30 – Dec 4}, {@code Dec 21}: the design's date ranges. */
    public static String range(LocalDate from, LocalDate to) {
        String first = month(from) + " " + from.getDayOfMonth();
        if (from.equals(to)) {
            return first;
        }
        return from.getMonth() == to.getMonth() && from.getYear() == to.getYear()
                ? first + " – " + to.getDayOfMonth() : first + " – " + month(to) + " " + to.getDayOfMonth();
    }

    private static String month(LocalDate date) {
        return date.getMonth().getDisplayName(TextStyle.SHORT, Locale.US);
    }
}
