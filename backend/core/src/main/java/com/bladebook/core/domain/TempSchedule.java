package com.bladebook.core.domain;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Time off or a special schedule (ADR-MASTER section 6, "Temporary schedules"): a named range of dates that
 * replaces the weekly schedule. Stored as one {@code SCHEDULE#DATE#<date>} item per date, each carrying the
 * {@code tempId}, and this header, {@code SCHEDULE#TEMP#<tempId>}, written last.
 *
 * <p><b>Time off</b> has no blocks: every date in it has no lessons. A <b>special schedule</b>'s blocks apply to
 * every date in its range ({@code days} on its templates is ignored); a time switched off is switched off on one
 * date only, so {@code off} is kept per block and per date.
 */
public record TempSchedule(String tempId, Kind kind, String name, LocalDate startDate, LocalDate endDate,
                           List<BlockTemplate> templates, Map<Integer, Map<LocalDate, Set<LocalTime>>> off) {

    public enum Kind { TIME_OFF, SPECIAL }

    public TempSchedule {
        name = name == null ? "" : name.trim();
        templates = templates == null ? List.of() : List.copyOf(templates);
        Map<Integer, Map<LocalDate, Set<LocalTime>>> offCopy = new HashMap<>();
        if (off != null) {
            off.forEach((seq, byDate) -> {
                Map<LocalDate, Set<LocalTime>> datesOff = new HashMap<>();
                if (byDate != null) {
                    byDate.forEach((date, times) -> {
                        if (times != null && !times.isEmpty()) {
                            datesOff.put(date, Set.copyOf(times));
                        }
                    });
                }
                if (!datesOff.isEmpty()) {
                    offCopy.put(seq, Map.copyOf(datesOff));
                }
            });
        }
        off = Map.copyOf(offCopy);
    }

    public static String key(String tempId) {
        return "SCHEDULE#TEMP#" + tempId;
    }

    public String key() {
        return key(tempId);
    }

    /** The name the coach gave it, or what the design calls one without a name. */
    public String displayName() {
        if (!name.isBlank()) {
            return name;
        }
        return kind == Kind.TIME_OFF ? "Time off" : "Special schedule";
    }

    public List<LocalDate> dates() {
        List<LocalDate> out = new ArrayList<>();
        if (startDate != null && endDate != null) {
            for (LocalDate date = startDate; !date.isAfter(endDate); date = date.plusDays(1)) {
                out.add(date);
            }
        }
        return out;
    }

    public boolean covers(LocalDate date) {
        return !date.isBefore(startDate) && !date.isAfter(endDate);
    }

    /** The dates this and {@code other} share: the first and last, or {@code null} if none. */
    public LocalDate[] overlap(TempSchedule other) {
        LocalDate first = startDate.isAfter(other.startDate) ? startDate : other.startDate;
        LocalDate last = endDate.isBefore(other.endDate) ? endDate : other.endDate;
        return first.isAfter(last) ? null : new LocalDate[] {first, last};
    }

    /** The blocks on one of its dates: none for time off; a special schedule's blocks with that date's times off. */
    public List<ScheduleBlock> blocksOn(LocalDate date) {
        if (kind == Kind.TIME_OFF) {
            return List.of();
        }
        DayOfWeek dow = date.getDayOfWeek();
        List<BlockTemplate> onDate = new ArrayList<>();
        for (BlockTemplate template : templates) {
            Map<DayOfWeek, Set<LocalTime>> dayOff = new EnumMap<>(DayOfWeek.class);
            Set<LocalTime> times = off.getOrDefault(template.seq(), Map.of()).get(date);
            if (times != null) {
                dayOff.put(dow, times);
            }
            onDate.add(new BlockTemplate(template.seq(), template.name(), template.startTime(), template.endTime(),
                    template.lessonMinutes(), template.priceMinor(), template.maxSkaters(), template.iceType(),
                    Set.of(dow), dayOff));
        }
        return ScheduleRules.blocks(onDate).getOrDefault(dow, List.of());
    }

    /** Each of its dates with its blocks: what the {@code SCHEDULE#DATE#} items hold. */
    public Map<LocalDate, List<ScheduleBlock>> dateBlocks() {
        Map<LocalDate, List<ScheduleBlock>> out = new HashMap<>();
        dates().forEach(date -> out.put(date, blocksOn(date)));
        return out;
    }
}
