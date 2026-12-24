package com.bladebook.core.service;

import com.bladebook.core.domain.LateFee;
import com.bladebook.core.accesslog.AccessLog;
import com.bladebook.core.data.BookingRepository;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.data.ClientLinks;
import com.bladebook.core.data.FamilyPaymentRepository;
import com.bladebook.core.data.FamilyPaymentRepository.OwnLesson;
import com.bladebook.core.data.FamilyPaymentRepository.Target;
import com.bladebook.core.data.FamilyRepository;
import com.bladebook.core.data.LinkedCoach;
import com.bladebook.core.data.LinkedSkater;
import com.bladebook.core.domain.AvailableTime;
import com.bladebook.core.domain.CoachPayProfile;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.FamilyAccount;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.Payment;
import com.bladebook.core.domain.PaymentReport;
import com.bladebook.core.domain.PaymentTypes;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.Skater;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * The family's Payments page (ADR-MASTER section 12; FeatureDecriptions/Family Pay Buttons.md): what it owes each coach, and
 * its own reports of having paid. BladeBook never moves money, and a report never sets {@code paymentStatus}: only the
 * coach's confirmation does.
 */
public final class FamilyPaymentService {

    /** {@code OWED}: attendance recorded, or cancelled late. {@code PENDING}: not recorded yet, whether or not it has started. */
    public enum Shown { OWED, PENDING, PAID, WAIVED }

    /** Why a lesson is owed or pending. Null once it's paid or waived. */
    public enum Why { PRESENT, NO_SHOW, CANCELLED_LATE, NOT_STARTED, NOT_RECORDED }

    /**
     * One lesson at what it owes: the skater's share of its price and {@code lateFeeMinor}, its late-payment fee, 0 if none or
     * waived alone. {@code amountMinor} is null if the price can't be read. {@code key} names
     * it when reporting. {@code canPay}: it has started and is still unpaid. {@code report}: only while unpaid.
     */
    public record Row(String key, String studentId, String studentName, LocalDate date, LocalTime startTime, int durationMinutes,
                      Integer amountMinor, String currency, Shown status, Why why, boolean canPay, PaymentReport report, int lateFeeMinor) {
    }

    /**
     * One coach's section. {@code toPay}: owed and pending, unreported. {@code done}: reported, paid and waived.
     * {@code hasOlder}: more paid or waived lessons than are listed.
     */
    public record CoachSection(String coachId, CoachPayProfile coach, List<Payment.Via> choices, List<Row> toPay, List<Row> done,
                               boolean hasOlder) {
    }

    /** What a report covered: the total to pay, worked out here from the stored prices. */
    public record Reported(long totalMinor, String currency, PaymentReport report) {
    }

    /** One of the family's lessons, as the page names it. */
    public record LessonRef(String studentId, String key) {
    }

    /** Paid and waived lessons are listed this far back until Show older is pressed. */
    static final int SETTLED_DAYS = 90;
    static final String CHANGED = "One of these lessons has changed. Nothing was reported. Check the list and try again.";
    static final String SETTLED = "Your coach has already marked this lesson, so your report can’t be taken back.";
    private static final String MISSING = "That lesson couldn’t be found. Reload the page.";

    private final ClientLinks links;
    private final FamilyPaymentRepository payments;
    private final BookingRepository bookings;
    private final FamilyRepository families;
    private final Clock clock;

    public FamilyPaymentService(ClientLinks links, FamilyPaymentRepository payments, BookingRepository bookings, FamilyRepository families,
                                Clock clock) {
        this.links = links;
        this.payments = payments;
        this.bookings = bookings;
        this.families = families;
        this.clock = clock;
    }

    /** @param older every paid and waived lesson still kept, not just the last {@value #SETTLED_DAYS} days' */
    public List<CoachSection> view(ClientContext ctx, boolean older) {
        FamilyAccount account = families.account(ctx).orElseThrow(() -> DomainException.notFound("Finish signing up first."));
        Instant now = clock.instant();
        List<OwnLesson> all = payments.lessons(ctx, latestDate(now));
        List<CoachSection> out = new ArrayList<>();
        for (LinkedCoach coach : families.linkedCoaches(ctx)) {
            Optional<CoachPayProfile> profile = families.payProfile(ctx, coach);
            if (profile.isPresent()) {
                out.add(section(ctx, account, coach, profile.get(), all, older, now));
            }
        }
        out.sort(Comparator.comparing((CoachSection section) -> section.coach().firstName(), String.CASE_INSENSITIVE_ORDER)
                .thenComparing(section -> section.coach().lastName(), String.CASE_INSENSITIVE_ORDER));
        log(ctx, out);
        return out;
    }

    private CoachSection section(ClientContext ctx, FamilyAccount account, LinkedCoach coach, CoachPayProfile profile, List<OwnLesson> all,
                                 boolean older, Instant now) {
        LocalDate today = LocalDate.ofInstant(now, ZoneId.of(profile.coachTimezone()));
        List<OwnLesson> listed = new ArrayList<>();
        boolean hasOlder = false;
        for (OwnLesson lesson : all) {
            if (!lesson.coachId().equals(coach.coachId()) || lesson.date().isAfter(today)) {
                continue;
            }
            if (lesson.status() == Payment.Status.UNPAID) {
                // Too old for the coach to mark paid, so a report on it could never be confirmed.
                if (!Payment.viewOnly(lesson.date(), today)) {
                    listed.add(lesson);
                }
            } else if (older || !lesson.date().isBefore(today.minusDays(SETTLED_DAYS))) {
                listed.add(lesson);
            } else {
                hasOlder = true;
            }
        }
        Map<String, AvailableTime> times = times(ctx, coach, listed);
        List<Row> toPay = new ArrayList<>();
        List<Row> done = new ArrayList<>();
        for (OwnLesson lesson : listed) {
            Row row = row(lesson, account, profile, times, now);
            (lesson.status() == Payment.Status.UNPAID && lesson.report() == null ? toPay : done).add(row);
        }
        Comparator<Row> newestFirst = Comparator.comparing(Row::date).thenComparing(Row::startTime).reversed()
                .thenComparing(Row::studentName);
        toPay.sort(newestFirst);
        done.sort(newestFirst);
        return new CoachSection(coach.coachId(), profile, PaymentReport.choices(profile.payments(), profile.currency()), toPay, done, hasOlder);
    }

    /**
     * Reports the lessons paid, all or none, and returns the total to pay. Each skater passes the write link check, and each
     * lesson must be the family's own, unpaid, started, and recent enough for the coach to confirm.
     *
     * @param shownMinor the total the page showed: a different one now (a late-payment fee added since) reports nothing, so a
     *                   payment app never opens with an amount the family didn't see. Null from a page that doesn't send it
     */
    public Reported report(ClientContext ctx, String coachId, List<LessonRef> lessons, String viaText, Long shownMinor) {
        List<LessonRef> wanted = lessons == null ? List.of() : List.copyOf(new LinkedHashSet<>(lessons));
        if (wanted.isEmpty()) {
            throw DomainException.invalid("lessons", "Tick the lessons you’re paying for.");
        }
        if (wanted.size() > PaymentReport.MAX_LESSONS) {
            throw DomainException.invalid("lessons", "Pay for up to " + PaymentReport.MAX_LESSONS + " lessons at a time.");
        }
        Map<String, LinkedSkater> skaters = new LinkedHashMap<>();
        for (LessonRef ref : wanted) {
            if (!skaters.containsKey(ref.studentId())) {
                skaters.put(ref.studentId(), links.requireActive(ctx, coachId, ref.studentId(), "report-paid"));
            }
        }
        LinkedCoach coach = skaters.values().iterator().next().coach();
        CoachPayProfile profile = families.payProfile(ctx, coach).orElseThrow(() -> DomainException.noSuchItem(MISSING));
        Payment.Via via = PaymentReport.via(viaText, profile.payments(), profile.currency());
        Instant now = clock.instant();
        LocalDate today = LocalDate.ofInstant(now, ZoneId.of(profile.coachTimezone()));
        List<OwnLesson> own = own(ctx, coachId, wanted, now);
        for (OwnLesson lesson : own) {
            if (lesson.status() != Payment.Status.UNPAID) {
                throw DomainException.conflict(CHANGED);
            }
            Payment.checkChangeable(lesson.date(), today);
            if (!started(lesson, profile, now)) {
                throw DomainException.conflict("You can pay for a lesson once it has started.");
            }
        }
        Map<String, AvailableTime> times = times(ctx, coach, own);
        long total = 0;
        for (OwnLesson lesson : own) {
            Integer amount = amount(lesson, times);
            if (amount == null) {
                throw DomainException.conflict(CHANGED);
            }
            total += amount;
        }
        if (shownMinor != null && shownMinor != total) {
            throw DomainException.conflict(CHANGED);
        }
        if (!payments.report(ctx, own.stream().map(lesson -> new Target(skaters.get(lesson.studentId()), lesson.key())).toList(), via, now)) {
            throw DomainException.conflict(CHANGED);
        }
        return new Reported(total, profile.currency(), new PaymentReport(via, now));
    }

    /** For tests: with no total shown. */
    Reported report(ClientContext ctx, String coachId, List<LessonRef> lessons, String viaText) {
        return report(ctx, coachId, lessons, viaText, null);
    }

    /** Takes a report back, at any time until the coach marks the lesson paid or waives it. */
    public void undoReport(ClientContext ctx, String coachId, LessonRef ref) {
        LinkedSkater skater = links.requireActive(ctx, coachId, ref.studentId(), "undo-report-paid");
        OwnLesson lesson = own(ctx, coachId, List.of(ref), clock.instant()).get(0);
        if (!payments.undoReport(ctx, skater, lesson.key())) {
            throw DomainException.conflict(SETTLED);
        }
    }

    // ---------------------------------------------------------------------- helpers

    /** The family's own lessons for {@code wanted}, found in its own index; anything else is a plain "not found". */
    private List<OwnLesson> own(ClientContext ctx, String coachId, List<LessonRef> wanted, Instant now) {
        Map<LessonRef, OwnLesson> mine = new HashMap<>();
        for (OwnLesson lesson : payments.lessons(ctx, latestDate(now))) {
            if (lesson.coachId().equals(coachId)) {
                mine.put(new LessonRef(lesson.studentId(), lesson.key()), lesson);
            }
        }
        List<OwnLesson> out = new ArrayList<>();
        for (LessonRef ref : wanted) {
            OwnLesson lesson = mine.get(ref);
            if (lesson == null) {
                throw DomainException.noSuchItem(MISSING);
            }
            out.add(lesson);
        }
        return out;
    }

    /** No coach's time zone is ahead of UTC's date, so this covers every coach's today. */
    private static LocalDate latestDate(Instant now) {
        return LocalDate.ofInstant(now, ZoneOffset.UTC);
    }

    private Map<String, AvailableTime> times(ClientContext ctx, LinkedCoach coach, List<OwnLesson> lessons) {
        return bookings.timesAt(ctx, coach, lessons.stream().filter(lesson -> lesson.seat() != null)
                .map(lesson -> LessonTime.key(lesson.seat().lessonDate(), lesson.seat().startTime())).toList());
    }

    /** What the lesson owes: the skater's share, or on a late cancellation the share its line saved; and its late-payment fee. */
    private static Integer amount(OwnLesson lesson, Map<String, AvailableTime> times) {
        if (lesson.line() != null) {
            return LateFee.owed(lesson.line().priceMinor(), lesson.fee());
        }
        AvailableTime time = times.get(LessonTime.key(lesson.seat().lessonDate(), lesson.seat().startTime()));
        return time == null ? null : LateFee.owed(time.shareFor(lesson.studentId()), lesson.fee());
    }

    private static boolean started(OwnLesson lesson, CoachPayProfile coach, Instant now) {
        Instant start = lesson.seat() != null ? lesson.seat().startsAtUtc()
                : lesson.date().atTime(lesson.line().startTime()).atZone(ZoneId.of(coach.coachTimezone())).toInstant();
        return !start.isAfter(now);
    }

    private static Row row(OwnLesson lesson, FamilyAccount account, CoachPayProfile coach, Map<String, AvailableTime> times, Instant now) {
        boolean unpaid = lesson.status() == Payment.Status.UNPAID;
        boolean started = started(lesson, coach, now);
        Why why = why(lesson, started);
        Shown status = switch (lesson.status()) {
            case PAID -> Shown.PAID;
            case WAIVED -> Shown.WAIVED;
            case UNPAID -> why == Why.NOT_STARTED || why == Why.NOT_RECORDED ? Shown.PENDING : Shown.OWED;
        };
        Integer amount = amount(lesson, times);
        Seat seat = lesson.seat();
        String shortName = seat != null ? seat.studentName() : lesson.line().studentName();
        String name = account.skaters().stream().filter(skater -> skater.studentId().equals(lesson.studentId())).map(Skater::name)
                .findFirst().orElse(shortName);
        return new Row(lesson.key(), lesson.studentId(), name, lesson.date(), seat != null ? seat.startTime() : lesson.line().startTime(),
                seat != null ? seat.durationMinutes() : lesson.line().durationMinutes(), amount,
                seat != null ? coach.currency() : lesson.line().currency(), status, unpaid ? why : null,
                unpaid && started && amount != null, unpaid ? lesson.report() : null, LateFee.counted(lesson.fee()));
    }

    private static Why why(OwnLesson lesson, boolean started) {
        if (lesson.line() != null) {
            return Why.CANCELLED_LATE;
        }
        return switch (lesson.seat().seatStatus()) {
            case CHECKED_IN -> Why.PRESENT;
            case NO_SHOW -> Why.NO_SHOW;
            default -> started ? Why.NOT_RECORDED : Why.NOT_STARTED;
        };
    }

    /** One line for the coaches whose handles or payment note the response carries (ADR-MASTER section 18). */
    private static void log(ClientContext ctx, List<CoachSection> sections) {
        List<String> fields = new ArrayList<>();
        AccessLog.Ids ids = new AccessLog.Ids();
        for (CoachSection section : sections) {
            boolean note = section.coach().paymentInstructions() != null;
            boolean handle = java.util.Arrays.stream(PaymentTypes.Type.values())
                    .anyMatch(type -> section.coach().payments().handle(type).isPresent());
            if (note) {
                fields.add("paymentInstructions");
            }
            if (handle) {
                fields.add("payments.handle");
            }
            if (note || handle) {
                ids.add("coachId", section.coachId());
            }
        }
        if (!fields.isEmpty()) {
            AccessLog.familyRead(ctx, null, "family-payments", ids, new java.util.TreeSet<>(fields));
        }
    }
}
