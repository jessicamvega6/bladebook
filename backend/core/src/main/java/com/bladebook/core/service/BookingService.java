package com.bladebook.core.service;

import com.bladebook.core.accesslog.AccessLog;
import com.bladebook.core.data.BookingRepository;
import com.bladebook.core.data.BookingRepository.CoachClock;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.data.ClientLinks;
import com.bladebook.core.data.FamilyRepository;
import com.bladebook.core.data.LinkedCoach;
import com.bladebook.core.data.LinkedSkater;
import com.bladebook.core.data.ShareRepository;
import com.bladebook.core.domain.AvailableTime;
import com.bladebook.core.domain.BookingOutcome;
import com.bladebook.core.domain.BookingRequest;
import com.bladebook.core.domain.BookingWindow;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.FamilyAccount;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.Recurrence;
import com.bladebook.core.domain.ScheduleBlock;
import com.bladebook.core.domain.ScheduleForDate;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.Skater;
import com.bladebook.core.domain.SkaterLink;
import com.bladebook.core.domain.WeeklySchedule;
import com.bladebook.core.domain.Weeks;

import java.time.Clock;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Booking, on the family side (ADR-MASTER section 7; FeatureDecriptions/Bookings:). Batch 4 books single dates, one
 * skater per lesson; Batch 9 adds repeating bookings, with their headers. Sharing is Batch 11.
 *
 * <p>Every call names a coach and a skater, and is refused unless the skater is the family's and {@code ACTIVE}
 * with that coach ({@link ClientLinks#requireActive}). Dates and "now" are the coach's.
 */
public final class BookingService {

    /**
     * One lesson time on the booking page. {@code free}: nobody holds it; who does is never shown. {@code shareable}: its
     * block takes 2 or more skaters, so the confirm pop-up offers the share box (never how many).
     */
    public record Time(LocalDate date, LocalTime startTime, LocalTime endTime, int durationMinutes, int priceMinor,
                       String currency, int blockSeq, String blockName, boolean free, boolean started, boolean shareable) {
    }

    /** One of the family's own lessons: any skater, with this coach (the booking page) or any coach (Home). */
    public record FamilyLesson(String coachId, String coachFirstName, String studentId, String studentName, LocalDate date,
                               LocalTime startTime, int durationMinutes, Instant startsAtUtc, String coachTz) {
    }

    /**
     * Everything the booking pages need for one coach and skater: the whole window at once. {@code skaterLessons} is the
     * skater's lessons with every coach, from today to the end of stored seats, for the clash warning:
     * a seat they're only invited to isn't one. {@code paused}: the family is blocked from booking with this coach.
     */
    public record BookingPage(String coachFirstName, String coachLastName, String coachTimezone, int requiredNoticeHours, BookingRepository.LateTerms late,
                              LocalDate today, LocalTime now, LocalDate windowFirst, LocalDate windowLast,
                              boolean hasSchedule, List<Time> times, List<FamilyLesson> familyLessons,
                              List<BookingRepository.Special> specials, List<FamilyLesson> skaterLessons, boolean paused) {

        public BookingPage {
            specials = List.copyOf(specials);
            skaterLessons = List.copyOf(skaterLessons);
            times = List.copyOf(times);
            familyLessons = List.copyOf(familyLessons);
        }
    }

    /** What happened to one pick. The length and price are {@code null} when the time no longer exists. */
    public record PickResult(LocalDate date, LocalTime startTime, BookingOutcome outcome, Integer durationMinutes,
                             Integer priceMinor, String currency, String recurrenceId) {
    }

    /** One repeating pick: its series, how often, and the dates it runs between. */
    public record Series(String recurrenceId, DayOfWeek weekday, LocalTime startTime, int intervalWeeks, LocalDate first, LocalDate until) {
    }

    public record BookingResult(String coachFirstName, String studentName, List<PickResult> picks, List<Series> series, Shared shared) {

        public BookingResult {
            picks = List.copyOf(picks);
            series = List.copyOf(series);
        }

        public BookingResult(String coachFirstName, String studentName, List<PickResult> picks, List<Series> series) {
            this(coachFirstName, studentName, picks, series, null);
        }
    }

    /**
     * What a share code did (design {@code bkShareResult}): an invitation to another family's skater, or a sibling added.
     * {@code lessons}: how many booked dates it shares.
     */
    public record Shared(String displayName, boolean sibling, int lessons) {
    }

    /**
     * One of the family's lessons on My bookings, priced at the family's share of its lesson time; {@code null} price if it
     * can't be read. {@code attendance}: {@code CHECKED_IN} or {@code NO_SHOW} once the coach records it, else {@code null}.
     * {@code recurrenceId} and {@code intervalWeeks}: the series it belongs to and how often that repeats now, or null and 0.
     * {@code share}: who it's shared with, as far as the family may know (Batch 11).
     */
    public record MyLesson(FamilyLesson lesson, Integer priceMinor, String currency, int requiredNoticeHours, String attendance,
                           String recurrenceId, int intervalWeeks, ShareView share) {

        public MyLesson(FamilyLesson lesson, Integer priceMinor, String currency, int requiredNoticeHours, String attendance,
                        String recurrenceId, int intervalWeeks) {
            this(lesson, priceMinor, currency, requiredNoticeHours, attendance, recurrenceId, intervalWeeks, ShareView.NONE);
        }
    }

    /**
     * A lesson's sharing, from the family's own seat and the lesson time (ADR-MASTER section 8): the other skater's display
     * name and status ({@code INVITED}, {@code BOOKED}, {@code CHECKED_IN}, {@code NO_SHOW}, {@code LEFT}, or how an
     * invitation ended: {@code DECLINED}, {@code WITHDRAWN}, {@code EXPIRED}); {@code inviteId} when this family invited
     * them; {@code answerBy} while the staying family's answer is waiting; {@code fullPriceMinor}, the lesson's whole price;
     * {@code freedPlace}, kept at the full price and open to a one-lesson invitation; {@code joined}, the family's skater joined
     * another family's lesson by invitation.
     */
    public record ShareView(String partnerName, String partnerStatus, String inviteId, Instant answerBy, Integer fullPriceMinor,
                            boolean shareable, boolean freedPlace, boolean joined) {

        public static final ShareView NONE = new ShareView(null, null, null, null, null, false, false, false);
    }

    /**
     * A series still running: its header, whose it is, and how many lessons are left. {@code requestKey}: the idempotency
     * key of the family's own request that booked it, so the website can tell a series an earlier, failed attempt booked.
     */
    public record SeriesView(Recurrence recurrence, String coachFirstName, String studentName, int lessonsLeft, LocalDate lastLesson,
                             String requestKey) {
    }

    /** My bookings: every lesson not started yet, soonest first, the last four that have, newest first, and the series. */
    public record MyBookings(List<MyLesson> upcoming, List<MyLesson> recent, List<SeriesView> series) {

        public MyBookings {
            upcoming = List.copyOf(upcoming);
            recent = List.copyOf(recent);
            series = List.copyOf(series);
        }
    }

    /** A booking key used again for a different request (ADR-MASTER section 7). The website never does this. */
    static final String KEY_REUSED = "This booking doesn’t match the one sent before. Reload the page and pick your times again.";

    /** How far back My bookings looks for Recent. Older lessons are archived. */
    static final int RECENT_DAYS = 366;
    static final int RECENT_SHOWN = 4;

    private final ClientLinks links;
    private final BookingRepository bookings;
    private final FamilyRepository families;
    private final Partners partners;
    private final SeatEvents events;
    private final Clock clock;

    public BookingService(ClientLinks links, BookingRepository bookings, FamilyRepository families, Clock clock) {
        this(links, bookings, families, null, clock, SeatEvents.NONE);
    }

    /** With sharing (Batch 11): share codes resolved through {@code shares}, and {@code events} told of every shared lesson. */
    public BookingService(ClientLinks links, BookingRepository bookings, FamilyRepository families, ShareRepository shares, Clock clock,
                          SeatEvents events) {
        this.links = links;
        this.bookings = bookings;
        this.families = families;
        this.partners = shares == null ? null : new Partners(links, families, shares);
        this.events = events;
        this.clock = clock;
    }

    /** The booking page for one skater with one coach: every lesson time in the window, and the family's own. */
    public BookingPage page(ClientContext ctx, String coachId, String studentId) {
        LinkedSkater skater = links.requireActive(ctx, coachId, studentId, "availability");
        CoachClock coach = coachOf(ctx, skater);
        Instant now = clock.instant();
        ZonedDateTime local = now.atZone(ZoneId.of(coach.coachTimezone()));
        BookingWindow window = BookingWindow.of(local.toLocalDate());

        List<AvailableTime> stored = bookings.times(ctx, skater.coach(), window.first(), window.last());
        WeeklySchedule weekly = bookings.weekly(ctx, skater.coach()).orElse(null);
        Map<LocalDate, List<ScheduleBlock>> overrides = bookings.overrides(ctx, skater.coach(), window.first(), window.last());
        List<Time> times = new ArrayList<>();
        for (AvailableTime lessonTime : stored) {
            times.add(new Time(lessonTime.lessonDate(), lessonTime.startTime(), lessonTime.endTime(), lessonTime.durationMinutes(),
                    lessonTime.shareFor(studentId), lessonTime.currency(), lessonTime.blockSeq(), blockName(lessonTime, weekly, overrides),
                    lessonTime.free(), !lessonTime.startsAtUtc().isAfter(now), lessonTime.shareable()));
        }
        boolean hasSchedule = !times.isEmpty() || (weekly != null && !weekly.isEmpty());

        FamilyAccount account = account(ctx);
        List<Seat> seats = lessonsOnly(bookings.familySeats(ctx, window.first(), Weeks.storeUntil(window.first())));
        List<FamilyLesson> mine = seats.stream()
                .filter(seat -> seat.coachId().equals(coachId) && !seat.lessonDate().isAfter(window.last()))
                .map(seat -> lesson(seat, account)).toList();
        List<FamilyLesson> skaters = seats.stream().filter(seat -> seat.studentId().equals(studentId))
                .map(seat -> lesson(seat, account)).toList();

        return new BookingPage(coach.firstName(), coach.lastName(), coach.coachTimezone(), coach.requiredNoticeHours(), coach.late(),
                local.toLocalDate(), local.toLocalTime().truncatedTo(ChronoUnit.MINUTES), window.first(), window.last(),
                hasSchedule, times, mine, bookings.specials(ctx, skater.coach(), window.first(), window.last()), skaters,
                account.links().stream().anyMatch(link -> link.coachId().equals(coachId) && link.bookingPaused()));
    }

    /**
     * Books each pick, one transaction per date. A pick that can't be booked doesn't stop the rest. One pick
     * outside the window refuses the whole request before anything is written.
     */
    public BookingResult book(ClientContext ctx, BookingRequest request) {
        return book(ctx, request, null);
    }

    /**
     * As above, sharing every date that can be shared with the skater whose share code is {@code shareCode} (ADR-MASTER
     * section 8, "Inviting"): another family's skater is invited, one invitation for every date; one of the family's own is
     * added directly. A code that doesn't check out refuses the whole request, before anything is written. Times whose
     * block takes one skater are booked private.
     */
    public BookingResult book(ClientContext ctx, BookingRequest request, String shareCode) {
        BookingResult out = bookShared(ctx, request, shareCode);
        if (out.shared() != null && out.shared().displayName() != null) {
            AccessLog.familyRead(ctx, null, "book-shared", new AccessLog.Ids().add("coachId", request.coachId()),
                    List.of("shared.displayName"));
        }
        return out;
    }

    private BookingResult bookShared(ClientContext ctx, BookingRequest request, String shareCode) {
        LinkedSkater skater = links.requireActive(ctx, request.coachId(), request.studentId(), "book");
        CoachClock coach = coachOf(ctx, skater);
        Instant now = clock.instant();
        // The picks must be inside the window; a series' later dates may run past it, up to 12 months.
        BookingWindow.at(now, ZoneId.of(coach.coachTimezone())).requireAll(request.dates());
        Partners.Resolved share = null;
        if (shareCode != null && !shareCode.isBlank()) {
            if (partners == null) {
                throw DomainException.invalid("shareCode", "Sharing isn’t available here.");
            }
            share = partners.resolve(ctx, skater, shareCode, Partners.inviteIdFor(request.idempotencyKey()));
        }

        // After every check that refuses the request, and before the first write.
        if (!bookings.claimKey(ctx, request.idempotencyKey(), request.fingerprint(shareCode), now)) {
            throw DomainException.conflict(KEY_REUSED);
        }

        List<BookingRequest.Occurrence> dates = request.occurrences();
        Map<String, AvailableTime> byKey = new HashMap<>();
        for (AvailableTime lessonTime
                : bookings.times(ctx, skater.coach(), dates.get(0).date(), dates.get(dates.size() - 1).date())) {
            byKey.put(lessonTime.key(), lessonTime);
        }
        List<PickResult> out = new ArrayList<>();
        List<String> bookedSeats = new ArrayList<>();
        int sharedDates = 0;
        for (BookingRequest.Occurrence occurrence : dates) {
            AvailableTime lessonTime = byKey.get(LessonTime.key(occurrence.date(), occurrence.startTime()));
            BookingOutcome outcome;
            if (lessonTime == null || !lessonTime.free()) {
                // Gone, or taken already: skip the write, and say whose by the family's own seat.
                outcome = bookings.attribute(ctx, skater, occurrence.date(), occurrence.startTime(), request.idempotencyKey());
                if (outcome == BookingOutcome.BOOKED) {
                    bookedSeats.add(Seat.key(occurrence.date(), occurrence.startTime(), skater.studentId()));
                }
            } else {
                BookingRepository.Partner partner = share != null && lessonTime.shareable() ? share.partner() : null;
                outcome = bookings.book(ctx, skater, lessonTime, request.idempotencyKey(), now, occurrence.recurrenceId(),
                        occurrence.intervalWeeks(), partner);
                // Blocked: refused once for the whole request, not once per date (Prevent Booking.md, spec 3.6). A block that
                // starts part-way through leaves the dates already booked, and every later one says why.
                if (outcome == BookingOutcome.PAUSED && bookedSeats.isEmpty()) {
                    throw DomainException.bookingPaused(coach.firstName());
                }
                if (outcome == BookingOutcome.BOOKED) {
                    bookedSeats.add(Seat.key(occurrence.date(), occurrence.startTime(), skater.studentId()));
                    if (partner != null && partner.sibling() != null) {
                        bookedSeats.add(Seat.key(occurrence.date(), occurrence.startTime(), partner.studentId()));
                    }
                }
                if (outcome == BookingOutcome.BOOKED && partner != null) {
                    sharedDates++;
                    events.seatsChanged(skater.coachId(), occurrence.date(), occurrence.startTime());
                }
            }
            out.add(lessonTime == null
                    ? new PickResult(occurrence.date(), occurrence.startTime(), outcome, null, null, null, occurrence.recurrenceId())
                    : new PickResult(occurrence.date(), occurrence.startTime(), outcome, lessonTime.durationMinutes(),
                            lessonTime.shareFor(skater.studentId()), lessonTime.currency(), occurrence.recurrenceId()));
        }
        List<Series> series = new ArrayList<>();
        if (request.repeat() != null) {
            Map<String, List<PickResult>> byRid = new java.util.LinkedHashMap<>();
            out.forEach(pick -> byRid.computeIfAbsent(pick.recurrenceId(), ignored -> new ArrayList<>()).add(pick));
            byRid.forEach((rid, rs) -> {
                PickResult first = rs.get(0);
                series.add(new Series(rid, first.date().getDayOfWeek(), first.startTime(), request.repeat().everyWeeks(), first.date(),
                        request.repeat().until()));
                // The header goes after the dates, only if one booked (ADR-MASTER section 7).
                if (rs.stream().anyMatch(pick -> pick.outcome() == BookingOutcome.BOOKED)) {
                    bookings.recurrences().putIfMissing(ctx, new Recurrence(skater.coachId(), rid, skater.studentId(), ctx.clientId(),
                            first.date().getDayOfWeek(), first.startTime(), request.repeat().everyWeeks(), request.repeat().until(), first.date(),
                            Recurrence.Status.ACTIVE));
                }
            });
        }
        // After the dates and the series headers: one confirmation for the whole request (LessonBooked matches the marker).
        if (!bookedSeats.isEmpty()) {
            bookings.markBooked(ctx, skater, request.idempotencyKey(), bookedSeats, now);
        }
        return new BookingResult(coach.firstName(), skater.studentName(), out, series,
                share == null || sharedDates == 0 ? null : new Shared(share.displayName(), share.sibling(), sharedDates));
    }

    /** The family's lessons with every coach from today on, soonest first and priced: Home's Today and Coming up. */
    public List<MyLesson> upcoming(ClientContext ctx) {
        List<MyLesson> out = buildUpcoming(ctx);
        logPartners(ctx, "lessons", out);
        return out;
    }

    private List<MyLesson> buildUpcoming(ClientContext ctx) {
        Instant now = clock.instant();
        // A day either side of UTC's today covers every coach's today; each seat is then held to its coach's.
        LocalDate from = LocalDate.ofInstant(now, ZoneOffset.UTC).minusDays(1);
        List<Seat> seats = lessonsOnly(bookings.familySeats(ctx, from, Weeks.storeUntil(from))).stream()
                .filter(seat -> !seat.lessonDate().isBefore(LocalDate.ofInstant(now, ZoneId.of(seat.coachTz()))))
                .sorted(Comparator.comparing(Seat::startsAtUtc)).toList();
        return priced(ctx, seats, account(ctx), headers(ctx));
    }

    /** My bookings (FeatureDecriptions/C_Client My Bookings.md), with every coach the family is approved with. */
    public MyBookings myBookings(ClientContext ctx) {
        MyBookings out = buildMyBookings(ctx);
        List<MyLesson> all = new java.util.ArrayList<>(out.upcoming());
        all.addAll(out.recent());
        logPartners(ctx, "bookings", all);
        return out;
    }

    private MyBookings buildMyBookings(ClientContext ctx) {
        Instant now = clock.instant();
        LocalDate today = LocalDate.ofInstant(now, ZoneOffset.UTC);
        List<Seat> seats = lessonsOnly(bookings.familySeats(ctx, today.minusDays(RECENT_DAYS), Weeks.storeUntil(today)));
        FamilyAccount account = account(ctx);
        Map<String, Recurrence> headers = repairHeaders(ctx, seats, now);
        List<MyLesson> upcoming = new ArrayList<>();
        List<MyLesson> recent = new ArrayList<>();
        for (MyLesson lesson : priced(ctx, seats, account, headers)) {
            (lesson.lesson().startsAtUtc().isAfter(now) ? upcoming : recent).add(lesson);
        }
        upcoming.sort(Comparator.comparing(lesson -> lesson.lesson().startsAtUtc()));
        recent.sort(Comparator.comparing((MyLesson lesson) -> lesson.lesson().startsAtUtc()).reversed());
        Map<String, String> requestKeys = new HashMap<>();
        // Never another family's key: a seat joined by invitation isn't one of this family's requests.
        seats.stream().filter(seat -> seat.recurrenceId() != null && seat.idempotencyKey() != null
                        && (seat.share().invitedByClientId() == null || seat.share().invitedByClientId().equals(ctx.clientId())))
                .forEach(seat -> requestKeys.putIfAbsent(seat.recurrenceId(), seat.idempotencyKey()));
        List<SeriesView> series = new ArrayList<>();
        for (Recurrence recurrence : headers.values()) {
            List<MyLesson> left = upcoming.stream()
                    .filter(lesson -> recurrence.recurrenceId().equals(lesson.recurrenceId())).toList();
            if (recurrence.status() == Recurrence.Status.ACTIVE && !left.isEmpty()) {
                MyLesson any = left.get(0);
                series.add(new SeriesView(recurrence, any.lesson().coachFirstName(), any.lesson().studentName(), left.size(),
                        left.get(left.size() - 1).lesson().date(), requestKeys.get(recurrence.recurrenceId())));
            }
        }
        series.sort(Comparator.comparing((SeriesView view) -> view.studentName()).thenComparing(view -> view.recurrence().weekday())
                .thenComparing(view -> view.recurrence().startTime()));
        return new MyBookings(upcoming, recent.subList(0, Math.min(RECENT_SHOWN, recent.size())), series);
    }

    /** The family's series headers, by recurrence ID. */
    private Map<String, Recurrence> headers(ClientContext ctx) {
        Map<String, Recurrence> out = new java.util.LinkedHashMap<>();
        bookings.recurrences().list(ctx).forEach(recurrence -> out.put(recurrence.recurrenceId(), recurrence));
        return out;
    }

    /**
     * Header repair (ADR-MASTER section 7): a series with a lesson still to come and no header gets one rebuilt from its seats,
     * written only if none exists. Returns every header, the rebuilt ones included.
     */
    private Map<String, Recurrence> repairHeaders(ClientContext ctx, List<Seat> seats, Instant now) {
        Map<String, Recurrence> out = headers(ctx);
        Map<String, List<Seat>> byRid = new java.util.LinkedHashMap<>();
        seats.stream().filter(seat -> seat.recurrenceId() != null).sorted(Comparator.comparing(Seat::startsAtUtc))
                .forEach(seat -> byRid.computeIfAbsent(seat.recurrenceId(), ignored -> new ArrayList<>()).add(seat));
        byRid.forEach((rid, ss) -> {
            if (out.containsKey(rid) || ss.stream().noneMatch(seat -> seat.startsAtUtc().isAfter(now))) {
                return;
            }
            Seat first = ss.get(0), last = ss.get(ss.size() - 1);
            Recurrence rebuilt = new Recurrence(first.coachId(), rid, first.studentId(), first.clientId(), first.lessonDate().getDayOfWeek(),
                    first.startTime(), Math.max(1, first.bookedIntervalWeeks()), last.lessonDate(), first.lessonDate(), Recurrence.Status.ACTIVE);
            bookings.recurrences().putIfMissing(ctx, rebuilt);
            out.put(rid, rebuilt);
        });
        return out;
    }

    /** Each seat as a lesson, at the family's share of its lesson time's price, read for the coaches it's approved with. */
    private List<MyLesson> priced(ClientContext ctx, List<Seat> seats, FamilyAccount account, Map<String, Recurrence> headers) {
        Map<String, Map<String, AvailableTime>> times = new HashMap<>();
        for (LinkedCoach coach : families.linkedCoaches(ctx)) {
            List<String> keys = seats.stream().filter(seat -> seat.coachId().equals(coach.coachId()))
                    .map(seat -> LessonTime.key(seat.lessonDate(), seat.startTime())).toList();
            if (coach.active() && !keys.isEmpty()) {
                times.put(coach.coachId(), bookings.timesAt(ctx, coach, keys));
            }
        }
        List<MyLesson> out = new ArrayList<>();
        for (Seat seat : seats) {
            AvailableTime lessonTime = times.getOrDefault(seat.coachId(), Map.of())
                    .get(LessonTime.key(seat.lessonDate(), seat.startTime()));
            out.add(new MyLesson(lesson(seat, account), lessonTime == null ? null : lessonTime.shareFor(seat.studentId()),
                    lessonTime == null ? null : lessonTime.currency(),
                    lessonTime == null ? 0 : lessonTime.requiredNoticeHours(),
                    seat.seatStatus() == Seat.Status.CHECKED_IN || seat.seatStatus() == Seat.Status.NO_SHOW ? seat.seatStatus().name() : null,
                    seat.recurrenceId(), seat.recurrenceId() == null ? 0
                            : headers.containsKey(seat.recurrenceId()) ? headers.get(seat.recurrenceId()).intervalWeeks()
                            : Math.max(1, seat.bookedIntervalWeeks()),
                    shareView(seat, lessonTime, ctx.clientId())));
        }
        return out;
    }

    /** The family's own sharing fields on a seat, with the lesson's whole price. */
    private static ShareView shareView(Seat seat, AvailableTime lessonTime, String clientId) {
        Seat.Share sh = seat.share();
        boolean joined = sh.invitedByClientId() != null && !sh.invitedByClientId().equals(clientId);
        return new ShareView(sh.partnerName(), sh.partnerStatus(), joined ? null : sh.inviteId(), sh.choiceAnswerBy(),
                lessonTime == null ? null : lessonTime.priceMinor(), lessonTime != null && lessonTime.shareable(), sh.freedPlace(),
                joined);
    }

    /** The family's seats that are lessons: an invitation it hasn't answered is shown as an invitation, not a lesson. */
    private static List<Seat> lessonsOnly(List<Seat> seats) {
        return seats.stream().filter(seat -> seat.seatStatus() != Seat.Status.INVITED).toList();
    }

    private CoachClock coachOf(ClientContext ctx, LinkedSkater skater) {
        return bookings.coach(ctx, skater.coach())
                .orElseThrow(() -> DomainException.noSuchItem("That coach couldn’t be found. Reload the page."));
    }

    private FamilyAccount account(ClientContext ctx) {
        return families.account(ctx).orElseThrow(() -> DomainException.notFound("Finish signing up first."));
    }

    /** The seat's skater by their full name from the family's own records, and the coach's name from the link. */
    private static FamilyLesson lesson(Seat seat, FamilyAccount account) {
        String name = account.skaters().stream().filter(skater -> skater.studentId().equals(seat.studentId())).map(Skater::name)
                .findFirst().orElse(seat.studentName());
        String coach = account.links().stream().filter(link -> link.coachId().equals(seat.coachId())).map(SkaterLink::coachFirstName)
                .findFirst().orElse("");
        return new FamilyLesson(seat.coachId(), coach, seat.studentId(), name, seat.lessonDate(), seat.startTime(), seat.durationMinutes(),
                seat.startsAtUtc(), seat.coachTz());
    }

    /** The block's name on that date, or {@code null} when it has none (the page labels it "Block N", S2). */
    private static String blockName(AvailableTime lessonTime, WeeklySchedule weekly, Map<LocalDate, List<ScheduleBlock>> overrides) {
        for (ScheduleBlock block : ScheduleForDate.blocks(lessonTime.lessonDate(), weekly, overrides)) {
            if (block.seq() == lessonTime.blockSeq()) {
                return block.blockName() == null || block.blockName().isBlank() ? null : block.blockName();
            }
        }
        return null;
    }

    /** The other family's skater named on shared lessons (ADR-MASTER section 18); the family's own aren't logged (I21). */
    private static void logPartners(ClientContext ctx, String operation, List<MyLesson> lessons) {
        List<MyLesson> shared = lessons.stream()
                .filter(lesson -> lesson.share() != null && lesson.share().partnerName() != null).toList();
        if (!shared.isEmpty()) {
            AccessLog.familyRead(ctx, null, operation, new AccessLog.Ids()
                    .addAll("coachId", shared.stream().map(lesson -> lesson.lesson().coachId()).toList())
                    .addAll("studentId", shared.stream().map(lesson -> lesson.lesson().studentId()).toList()), List.of("share.partnerName"));
        }
    }
}
