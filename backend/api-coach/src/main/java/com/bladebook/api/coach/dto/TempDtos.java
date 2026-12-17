package com.bladebook.api.coach.dto;

import com.bladebook.core.domain.BlockTemplate;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.IceType;
import com.bladebook.core.domain.PriceChange;
import com.bladebook.core.domain.TempSchedule;
import com.bladebook.core.service.ScheduleChangeService;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * Time off, special schedules, the save preview and the save status (Batch 6). A special schedule's blocks use the
 * weekly {@link ScheduleDtos.TemplateDto}, with {@code days} ignored and {@code off} keyed by date:
 * {@code {"2026-12-22": ["10:00"]}}.
 */
public final class TempDtos {

    private TempDtos() {
    }

    /** {@code kind}: {@code TIME_OFF} or {@code SPECIAL}. {@code tempId} is null for a new one. */
    public record TempDto(String tempId, String kind, String name, String displayName, String startDate, String endDate,
                          List<ScheduleDtos.TemplateDto> templates) {

        public static TempDto of(TempSchedule temp) {
            List<ScheduleDtos.TemplateDto> ts = new ArrayList<>();
            for (BlockTemplate block : temp.templates()) {
                Map<String, List<String>> off = new TreeMap<>();
                temp.off().getOrDefault(block.seq(), Map.of()).forEach((date, times) ->
                        off.put(date.toString(), times.stream().sorted().map(LocalTime::toString).toList()));
                ts.add(new ScheduleDtos.TemplateDto(block.seq(), block.name(), block.startTime().toString(),
                        block.effectiveEnd().toString(), block.lessonMinutes(), block.priceMinor(), block.maxSkaters(),
                        block.iceType().name(), List.of(), off));
            }
            return new TempDto(temp.tempId(), temp.kind().name(), temp.name(), temp.displayName(), temp.startDate().toString(),
                    temp.endDate().toString(), ts);
        }

        public TempSchedule toTemp() {
            TempSchedule.Kind tempKind;
            if ("TIME_OFF".equals(kind)) {
                tempKind = TempSchedule.Kind.TIME_OFF;
            } else if ("SPECIAL".equals(kind)) {
                tempKind = TempSchedule.Kind.SPECIAL;
            } else {
                throw DomainException.invalid("kind", "Choose time off or a special schedule.");
            }
            List<BlockTemplate> blocks = new ArrayList<>();
            Map<Integer, Map<LocalDate, Set<LocalTime>>> off = new HashMap<>();
            if (tempKind == TempSchedule.Kind.SPECIAL) {
                for (ScheduleDtos.TemplateDto template : templates == null ? List.<ScheduleDtos.TemplateDto>of() : templates) {
                    blocks.add(new BlockTemplate(template.seq(), template.name(),
                            ScheduleDtos.time("startTime", template.startTime()),
                            ScheduleDtos.time("endTime", template.endTime()),
                            template.lessonMinutes(), template.priceMinor(), template.maxSkaters(),
                            IceType.parse(template.iceType()), Set.of(), Map.of()));
                    Map<LocalDate, Set<LocalTime>> byDate = new HashMap<>();
                    if (template.off() != null) {
                        template.off().forEach((dateKey, times) -> {
                            Set<LocalTime> ts = new HashSet<>();
                            for (String slot : times == null ? List.<String>of() : times) {
                                ts.add(ScheduleDtos.time("off", slot));
                            }
                            byDate.put(date(dateKey), ts);
                        });
                    }
                    off.put(template.seq(), byDate);
                }
            }
            return new TempSchedule(tempId, tempKind, name, startDate == null || startDate.isBlank() ? null : date(startDate),
                    endDate == null || endDate.isBlank() ? null : date(endDate), blocks, off);
        }
    }

    public record WhoDto(String studentId, String name, String familyId) {
    }

    public record ImpactDto(String date, String startTime, int durationMinutes, int priceMinor, Integer newPriceMinor, List<WhoDto> skaters) {
        static ImpactDto of(ScheduleChangeService.Impact impact) {
            return new ImpactDto(impact.date().toString(), impact.startTime().toString(), impact.durationMinutes(),
                    impact.priceMinor(), impact.newPriceMinor(),
                    impact.skaters().stream().map(who -> new WhoDto(who.studentId(), who.name(), who.familyId())).toList());
        }
    }

    public record BigChangeDto(int seq, String label, int fromMinor, int toMinor, int percent, boolean cut) {
        static BigChangeDto of(PriceChange change) {
            return new BigChangeDto(change.seq(), change.label(), change.fromMinor(), change.toMinor(), change.percent(),
                    change.cut());
        }
    }

    /** The review page: what the save will cancel and re-price, what an increase won't reach, and big price changes. */
    public record PreviewDto(List<ImpactDto> cancel, List<ImpactDto> reprice, List<ImpactDto> kept, List<ImpactDto> checkedIn, int families,
                             List<BigChangeDto> big) {
        public static PreviewDto of(ScheduleChangeService.Preview preview) {
            return new PreviewDto(preview.cancel().stream().map(ImpactDto::of).toList(),
                    preview.reprice().stream().map(ImpactDto::of).toList(), preview.kept().stream().map(ImpactDto::of).toList(),
                    preview.checkedIn().stream().map(ImpactDto::of).toList(), preview.families(),
                    preview.big().stream().map(BigChangeDto::of).toList());
        }
    }

    /** The newest schedule change's batch. {@code exists} false when no save has touched a booking yet. */
    public record StatusDto(boolean exists, String createdAt, String executionStatus, int lessonCount, int clientCount, boolean stuck,
                            List<ImpactDto> passed, List<ImpactDto> checkedIn) {
        public static StatusDto of(java.util.Optional<ScheduleChangeService.Status> status) {
            return status.map(current -> new StatusDto(true, current.batch().createdAt().toString(),
                            current.batch().executionStatus().name(), current.batch().lessonCount(),
                            current.batch().clientCount(), current.stuck(), lines(current.passed()), lines(current.checkedIn())))
                    .orElse(new StatusDto(false, null, null, 0, 0, false, List.of(), List.of()));
        }

        private static List<ImpactDto> lines(List<com.bladebook.core.domain.CancellationLine> lines) {
            return lines.stream().map(line -> new ImpactDto(line.lessonDate().toString(), line.startTime().toString(),
                    line.durationMinutes(), line.priceMinor(), null,
                    List.of(new WhoDto(line.studentId(), line.studentName(), line.clientId())))).toList();
        }
    }

    private static LocalDate date(String text) {
        try {
            return LocalDate.parse(text);
        } catch (DateTimeParseException | NullPointerException error) {
            throw DomainException.invalid("dates", "That date isn’t valid.");
        }
    }
}
