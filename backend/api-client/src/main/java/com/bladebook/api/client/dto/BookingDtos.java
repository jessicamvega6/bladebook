package com.bladebook.api.client.dto;

import com.bladebook.core.domain.BookingOutcome;
import com.bladebook.core.domain.BookingRequest;
import com.bladebook.core.service.BookingService;
import com.bladebook.core.service.CancellationService;

import java.util.List;

/**
 * The booking pages' calls (ADR-MASTER section 7). Dates are the coach's local dates ({@code 2026-11-16}) and
 * times the coach's local times ({@code 06:00}), always shown with the coach's time zone.
 */
public final class BookingDtos {

    private BookingDtos() {
    }

    public record TimeDto(String date, String startTime, String endTime, int durationMinutes, int priceMinor, String currency,
                          int blockSeq, String blockName, boolean free, boolean started, boolean shareable) {
    }

    public record LessonDto(String coachId, String coachFirstName, String studentId, String studentName, String date,
                            String startTime, int durationMinutes, String startsAtUtc, String coachTz) {
        public static LessonDto of(BookingService.FamilyLesson lesson) {
            return new LessonDto(lesson.coachId(), lesson.coachFirstName(), lesson.studentId(), lesson.studentName(),
                    lesson.date().toString(), lesson.startTime().toString(), lesson.durationMinutes(),
                    lesson.startsAtUtc().toString(), lesson.coachTz());
        }
    }

    /**
     * A lesson on My bookings: the family's share of the price, and the lesson's own notice period. {@code share}: who it's
     * shared with (Batch 11), as far as the family may know.
     */
    public record MyLessonDto(String coachId, String coachFirstName, String studentId, String studentName, String date,
                              String startTime, int durationMinutes, String startsAtUtc, String coachTz, Integer priceMinor,
                              String currency, int requiredNoticeHours, String attendance, String recurrenceId, int intervalWeeks,
                              ShareDto share) {
        public static MyLessonDto of(BookingService.MyLesson myLesson) {
            BookingService.FamilyLesson lesson = myLesson.lesson();
            BookingService.ShareView shareView = myLesson.share();
            return new MyLessonDto(lesson.coachId(), lesson.coachFirstName(), lesson.studentId(), lesson.studentName(),
                    lesson.date().toString(), lesson.startTime().toString(), lesson.durationMinutes(),
                    lesson.startsAtUtc().toString(), lesson.coachTz(), myLesson.priceMinor(), myLesson.currency(),
                    myLesson.requiredNoticeHours(), myLesson.attendance(), myLesson.recurrenceId(), myLesson.intervalWeeks(),
                    new ShareDto(shareView.partnerName(), shareView.partnerStatus(), shareView.inviteId(),
                            shareView.answerBy() == null ? null : shareView.answerBy().toString(),
                            shareView.fullPriceMinor(), shareView.shareable(), shareView.freedPlace(), shareView.joined()));
        }
    }

    /**
     * {@code partnerStatus}: INVITED, BOOKED, CHECKED_IN, NO_SHOW, LEFT (left in time, waiting for this family's answer by
     * {@code answerBy}), or how an invitation ended: DECLINED, WITHDRAWN, EXPIRED. {@code inviteId}: this family's own
     * invitation, to withdraw it.
     */
    public record ShareDto(String partnerName, String partnerStatus, String inviteId, String answerBy, Integer fullPriceMinor,
                           boolean shareable, boolean freedPlace, boolean joined) {
    }

    public record MyBookingsResponse(List<MyLessonDto> upcoming, List<MyLessonDto> recent, List<MySeriesDto> series) {
        public static MyBookingsResponse of(BookingService.MyBookings bookings) {
            return new MyBookingsResponse(bookings.upcoming().stream().map(MyLessonDto::of).toList(),
                    bookings.recent().stream().map(MyLessonDto::of).toList(),
                    bookings.series().stream().map(MySeriesDto::of).toList());
        }
    }

    public record CancelBody(String coachId, String studentId, String date, String startTime) {
    }

    /**
     * {@code late}: inside the notice period, so the coach is told. {@code leave}: RELEASE, WITHDRAW (an unanswered invitation
     * ended with it), IN_TIME (the other family is asked) or LATE (the other skater keeps their share).
     */
    public record CancelResponse(String outcome, boolean late, String coachFirstName, String studentName, String date, String startTime,
                                 String leave) {
        public static CancelResponse of(CancellationService.FamilyCancel familyCancel) {
            return new CancelResponse(familyCancel.outcome().name(), familyCancel.late(), familyCancel.coachFirstName(),
                    familyCancel.studentName(), familyCancel.date().toString(), familyCancel.startTime().toString(),
                    familyCancel.leave().name());
        }
    }

    /**
     * What families are told in advance about paying this coach late (Batch 38). {@code feeMinor} and {@code feeDays} are null
     * with the fee off, {@code blockDays} with the booking pause off.
     */
    public record LateTermsDto(Integer feeMinor, String currency, Integer feeDays, Integer blockDays) {
    }

    /**
     * {@code skaterLessons}: the skater's lessons with every coach, for the clash warning (Batch 19). {@code bookingPaused}: the
     * family can't book with this coach until its balance is paid (Batch 39).
     */
    public record PageResponse(String coachFirstName, String coachLastName, String coachTimezone, int requiredNoticeHours,
                               LateTermsDto late, String today, String now, String windowFirst, String windowLast, boolean hasSchedule,
                               List<TimeDto> times, List<LessonDto> familyLessons, List<SpecialDto> specials,
                               List<LessonDto> skaterLessons, boolean bookingPaused) {
        public static PageResponse of(BookingService.BookingPage page) {
            return new PageResponse(page.coachFirstName(), page.coachLastName(), page.coachTimezone(), page.requiredNoticeHours(),
                    new LateTermsDto(page.late().feeMinor(), page.late().currency(), page.late().feeDays(), page.late().blockDays()),
                    page.today().toString(), page.now().toString(), page.windowFirst().toString(), page.windowLast().toString(),
                    page.hasSchedule(),
                    page.times().stream().map(time -> new TimeDto(time.date().toString(), time.startTime().toString(),
                            time.endTime().toString(), time.durationMinutes(), time.priceMinor(), time.currency(),
                            time.blockSeq(), time.blockName(), time.free(), time.started(), time.shareable())).toList(),
                    page.familyLessons().stream().map(LessonDto::of).toList(),
                    page.specials().stream().map(special -> new SpecialDto(special.kind(), special.name(),
                            special.startDate().toString(), special.endDate().toString())).toList(),
                    page.skaterLessons().stream().map(LessonDto::of).toList(), page.paused());
        }
    }

    /** The coach's time off ({@code TIME_OFF}) or special schedule ({@code SPECIAL}): the day view says so (G-24). */
    public record SpecialDto(String kind, String name, String startDate, String endDate) {
    }

    public record PickBody(String date, String startTime) {
    }

    /** One request per coach. The website makes {@code idempotencyKey} and resends it on a retry. */
    /** {@code repeat}: each pick repeats every {@code everyWeeks} weeks up to {@code until} (Batch 9). */
    /** {@code shareCode}: share every pick that can be shared with that skater (Batch 11); blank books them private. */
    public record BookBody(String coachId, String studentId, String idempotencyKey, List<PickBody> picks, Boolean repeat,
                           Integer everyWeeks, String until, String shareCode) {
        public BookingRequest toRequest() {
            List<BookingRequest.PickInput> in = picks == null ? null
                    : picks.stream().map(pick -> pick == null ? null
                            : new BookingRequest.PickInput(pick.date(), pick.startTime())).toList();
            return BookingRequest.parse(coachId, studentId, idempotencyKey, in, repeat, everyWeeks, until);
        }
    }

    /** One repeating pick's series. {@code weekday}: MONDAY…SUNDAY. */
    public record SeriesDto(String recurrenceId, String weekday, String startTime, int intervalWeeks, String first, String until) {
        public static SeriesDto of(BookingService.Series series) {
            return new SeriesDto(series.recurrenceId(), series.weekday().name(), series.startTime().toString(),
                    series.intervalWeeks(), series.first().toString(), series.until().toString());
        }
    }

    /** A series still running on My bookings. {@code requestKey}: the key of the booking request that made it. */
    public record MySeriesDto(String coachId, String recurrenceId, String studentId, String studentName, String coachFirstName,
                              String weekday, String startTime, int intervalWeeks, String endDate, int lessonsLeft, String lastLesson,
                              String requestKey) {
        public static MySeriesDto of(BookingService.SeriesView seriesView) {
            return new MySeriesDto(seriesView.recurrence().coachId(), seriesView.recurrence().recurrenceId(),
                    seriesView.recurrence().studentId(), seriesView.studentName(), seriesView.coachFirstName(),
                    seriesView.recurrence().weekday().name(), seriesView.recurrence().startTime().toString(),
                    seriesView.recurrence().intervalWeeks(),
                    seriesView.recurrence().endDate().toString(), seriesView.lessonsLeft(), seriesView.lastLesson().toString(),
                    seriesView.requestKey());
        }
    }

    /** {@code change}: END_EARLIER (with {@code endDate}), LESS_OFTEN (with {@code intervalWeeks}) or STOP. */
    public record SeriesChangeBody(String coachId, String recurrenceId, String change, String endDate, Integer intervalWeeks) {
    }

    public record SeriesChangedDto(int cancelled, boolean late, String coachFirstName, String studentName, String endDate, int intervalWeeks,
                                   String status) {
        public static SeriesChangedDto of(com.bladebook.core.service.RecurrenceService.Changed changed) {
            return new SeriesChangedDto(changed.cancelled(), changed.late(), changed.coachFirstName(), changed.studentName(),
                    changed.after().endDate().toString(), changed.after().intervalWeeks(), changed.after().status().name());
        }
    }

    /** {@code message} only for an unavailable date: the one wording for every cause (B1). */
    public record PickResultDto(String date, String startTime, String outcome, String message, Integer durationMinutes,
                                Integer priceMinor, String currency, String recurrenceId) {
    }

    /** {@code shared}: what the share code did, or null. */
    public record BookResponse(String coachFirstName, String studentName, List<PickResultDto> picks, List<SeriesDto> series,
                               SharedDto shared) {
        public static BookResponse of(BookingService.BookingResult result) {
            return new BookResponse(result.coachFirstName(), result.studentName(),
                    result.picks().stream().map(pick -> new PickResultDto(
                    pick.date().toString(), pick.startTime().toString(),
                    // Paused part-way through a request: not booked, with the reason in the message.
                    (pick.outcome() == BookingOutcome.PAUSED ? BookingOutcome.UNAVAILABLE : pick.outcome()).name(),
                    pick.outcome() == BookingOutcome.UNAVAILABLE ? BookingOutcome.UNAVAILABLE_MESSAGE
                            : pick.outcome() == BookingOutcome.PAUSED ? BookingOutcome.pausedMessage(result.coachFirstName()) : null,
                    pick.durationMinutes(), pick.priceMinor(), pick.currency(), pick.recurrenceId())).toList(),
                    result.series().stream().map(SeriesDto::of).toList(),
                    result.shared() == null ? null
                            : new SharedDto(result.shared().displayName(), result.shared().sibling(), result.shared().lessons()));
        }
    }

    /** An invitation sent to another family's skater ({@code sibling} false), or a sibling added directly. */
    public record SharedDto(String displayName, boolean sibling, int lessons) {
    }
}
