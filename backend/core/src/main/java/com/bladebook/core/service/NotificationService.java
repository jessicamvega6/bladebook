package com.bladebook.core.service;

import java.time.ZoneId;
import com.bladebook.core.domain.LatePaymentSettings;
import com.bladebook.core.domain.LateFee;
import com.bladebook.core.data.NotifyRepository;
import com.bladebook.core.data.NotifyRepository.BatchRow;
import com.bladebook.core.data.NotifyRepository.EndRow;
import com.bladebook.core.data.NotifyRepository.LeaveRow;
import com.bladebook.core.data.NotifyRepository.LineRow;
import com.bladebook.core.data.NotifyRepository.RepriceRow;
import com.bladebook.core.data.NotifyRepository.SeatRow;
import com.bladebook.core.data.ShareRepository;
import com.bladebook.core.domain.CancellationLine;
import com.bladebook.core.domain.ChangeBatch;
import com.bladebook.core.domain.CoachProfile;
import com.bladebook.core.domain.Email;
import com.bladebook.core.domain.EmailFormat;
import com.bladebook.core.domain.FamilyProfile;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.PaymentTypes;
import com.bladebook.core.domain.PriceShare;
import com.bladebook.core.domain.RepriceLine;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.StudentRecord;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.SortedSet;
import java.util.TreeSet;
import java.util.function.Consumer;
import java.util.stream.Collectors;

/**
 * Every email an event sends (ADR-MASTER section 13), each from its stored template (design/harbor/email/templates.mjs)
 * and each behind its guard, so a replay or a second run sends nothing twice. On AWS each method is its own consumer of the
 * table's stream: {@code consumer-booking-confirmation} ({@link #confirmBookings}), {@code consumer-payment-reminder}
 * ({@link #paymentReminder}), {@code consumer-change-notifier} ({@link #changeBatch}, which also sends "keep or cancel"),
 * {@code consumer-invite}'s emails ({@link #sharedLesson}) and {@code consumer-student-link}'s decline ({@link #declined}). Locally
 * {@link LocalStreamRouter} calls them after each request (a listed shortcut, SC-20).
 *
 * <p>Guards are claimed before sending, so a success is never sent twice. An email SES refuses is given up (owner,
 * 2026-11-17); any other failure gives its guard back and, once the run's other emails are sent, fails the event with
 * {@link EmailNotAccepted}, so EventBridge's retry (or the dead-letter queue's replay) sends it (ADR-MASTER section 19).
 */
public final class NotificationService {

    /** The rink every lesson is at in MVP (ADR-MASTER section 6: rink selection is Phase 2). */
    static final String RINK = "Pelham Civic Center";

    /**
     * Where the buttons go. The coach and family websites are separate hosts (I14), so each has its
     * own setting: {@code coachSite} (production {@code https://app.bladebook.org}) and {@code familySite} ({@code
     * https://family.bladebook.org}). The rinkside page is always at {@code /rinkside/} on the coach site's host. Plain
     * links; each page asks to sign in.
     */
    public record Links(String coachSite, String familySite) {

        public Links {
            coachSite = trim(coachSite);
            familySite = trim(familySite);
        }

        private static String trim(String url) {
            return url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
        }

        String bookings() { return familySite + "/#/bookings"; }
        String book() { return familySite + "/#/book"; }
        /** The family's Payments page with one lesson ticked: its key's date, start and skater, so no coach's ID is in the link. */
        String pay(String seatKey) {
            return familySite + "/#/payments?lesson=" + java.net.URLEncoder.encode(seatKey.substring("SEAT#".length()),
                    java.nio.charset.StandardCharsets.UTF_8);
        }
        String familyPayments() { return familySite + "/#/payments"; }
        String home() { return familySite + "/#/home"; }
        String invite(String inviteId) { return familySite + "/#/invite/" + inviteId; }
        String calendar() { return coachSite + "/#/calendar"; }
        String lessons() { return coachSite + "/#/lessons"; }
        String payments() { return coachSite + "/#/payments"; }
        /** Where the coach switches their own emails on and off. */
        String coachEmails() { return coachSite + "/#/profile/emails-you-get"; }
        /** Where a family switches its emails on and off. */
        String familyProfile() { return familySite + "/#/profile"; }
        String rinkside() { return java.net.URI.create(coachSite + "/").resolve("/rinkside/").toString(); }
    }

    private final NotifyRepository repo;
    private final Mailer mailer;
    private final Links links;
    private final Clock clock;

    public NotificationService(NotifyRepository repo, Mailer mailer, Links links, Clock clock) {
        this.repo = repo;
        this.mailer = mailer;
        this.links = links;
        this.clock = clock;
    }

    /** The time now, for the jobs' claims ({@link ScheduledJobs}), which otherwise work from the date they're given. */
    java.time.Instant now() {
        return clock.instant();
    }

    /** A consumer's claims for one email: abandoned after {@link NotifyRepository#CONSUMER_CLAIM_ABANDONED}. */
    private Claims claims() {
        return new Claims(repo, clock.instant(), NotifyRepository.CONSUMER_CLAIM_ABANDONED);
    }

    // ------------------------------------------------------------ booking confirmation

    /**
     * {@code consumer-booking-confirmation}, on {@code LessonBooked}: the booking request's marker names the seats it booked,
     * and the family gets one email for all of them ({@link #confirmBookings}).
     *
     * @return emails sent
     */
    public int confirmBooking(String coachId, String markerKey) {
        List<String> seats = repo.bookedSeatKeys(coachId, markerKey);
        return seats.isEmpty() ? 0 : confirmBookings(coachId, seats);
    }

    /**
     * One email per family for the seats of one coach that are now {@code BOOKED} and
     * not yet confirmed (guard {@code confirmationSent}). A seat that joined through an invitation gets the "joined" email
     * instead ({@link #sharedLesson}).
     *
     * @return emails sent
     */
    public int confirmBookings(String coachId, List<String> seatKeys) {
        Map<String, List<SeatRow>> byFamily = new LinkedHashMap<>();
        for (String key : seatKeys.stream().distinct().toList()) {
            repo.seat(coachId, key).filter(row -> row.seat().seatStatus() == Seat.Status.BOOKED && row.seat().clientId() != null
                            && row.seat().share().invitedByClientId() == null && !row.has(NotifyRepository.CONFIRMATION_SENT))
                    .ifPresent(row -> byFamily.computeIfAbsent(row.seat().clientId(), ignored -> new ArrayList<>()).add(row));
        }
        if (byFamily.isEmpty()) {
            return 0;
        }
        CoachProfile coach = repo.coach(coachId).orElse(null);
        if (coach == null) {
            return 0;
        }
        int sent = 0;
        Sending.Unsent unsent = new Sending.Unsent();
        for (Map.Entry<String, List<SeatRow>> entry : byFamily.entrySet()) {
            sent += unsent.of(() -> confirmation(coachId, coach, entry.getKey(), entry.getValue()));
        }
        unsent.throwIfAny();
        return sent;
    }

    /** One family's confirmation, every seat of it in the event; 1 if sent. */
    private int confirmation(String coachId, CoachProfile coach, String clientId, List<SeatRow> rows) {
        Optional<FamilyProfile> family = repo.family(clientId);
        if (family.isEmpty()) {
            return 0;
        }
        Claims claims = claims();
        List<SeatRow> mine = new ArrayList<>();
        for (SeatRow row : rows) {
            if (claims.once("COACH#" + coachId, row.seat().key(), NotifyRepository.CONFIRMATION_SENT)) {
                mine.add(row);
            }
        }
        if (mine.isEmpty()) {
            claims.throwIfInProgress("booking-confirmation");
            return 0;
        }
        if (!family.get().emails().bookingConfirmation()) {
            // Switched off by the family: the seats are marked done, so switching it on later doesn't confirm old bookings.
            claims.confirm();
            claims.throwIfInProgress("booking-confirmation");
            return 0;
        }
        mine.sort(Comparator.comparing((SeatRow row) -> row.seat().lessonDate()).thenComparing(row -> row.seat().startTime()));
        // One line per lesson, except a series: one line with its start, how often and its last date (owner, 2026-11-25).
        Map<String, List<Seat>> lines = new LinkedHashMap<>();
        for (SeatRow row : mine) {
            Seat seat = row.seat();
            String line = seat.recurrenceId() == null ? seat.key() : "SERIES#" + seat.recurrenceId() + "#" + seat.studentId();
            lines.computeIfAbsent(line, ignored -> new ArrayList<>()).add(seat);
        }
        List<Map<String, Object>> lessons = new ArrayList<>();
        int notice = coach.requiredNoticeHours();
        boolean repeats = false;
        for (List<Seat> dates : lines.values()) {
            Seat firstSeat = dates.get(0);
            Optional<LessonTime> time = Optional.empty();
            List<SeatRow> in = List.of();
            SortedSet<Integer> prices = new TreeSet<>();
            String currency = null;
            for (Seat seat : dates) {
                Optional<LessonTime> dt = repo.lesson(coachId, seat.lessonDate(), seat.startTime());
                List<SeatRow> din = repo.seatsAt(coachId, seat.lessonDate(), seat.startTime());
                if (seat == firstSeat) {
                    time = dt;
                    in = din;
                }
                if (dt.isPresent()) {
                    prices.add(share(dt.get(), seat.studentId(), din));
                    currency = dt.get().currency();
                    notice = dt.get().requiredNoticeHours();
                }
            }
            Map<String, Object> lesson = lessonLine(firstSeat, time);
            sharedWith(firstSeat, in).ifPresent(partner -> lesson.put("sharedWith", partner));
            String cur = currency;
            String price = prices.isEmpty() ? "" : EmailFormat.money(prices.first(), cur)
                    + (prices.size() > 1 ? " to " + EmailFormat.money(prices.last(), cur) : "");
            boolean series = dates.size() > 1;
            lesson.put("series", series);
            if (series) {
                repeats = true;
                lesson.put("frequency", frequency(firstSeat.bookedIntervalWeeks()));
                lesson.put("until", EmailFormat.date(dates.get(dates.size() - 1).lessonDate()));
                price = price.isEmpty() ? "" : price + " each";
            }
            lesson.put("price", price);
            lessons.add(lesson);
        }
        List<String> skaters = mine.stream().map(row -> EmailFormat.first(row.seat().studentName())).distinct().toList();
        Seat first = mine.get(0).seat();
        Map<String, Object> data = familyData(coach, family.get());
        data.put("oneLesson", mine.size() == 1);
        data.put("plural", skaters.size() > 1);
        data.put("skaterNames", EmailFormat.and(skaters));
        data.put("lessonCount", Integer.toString(mine.size()));
        data.put("firstDate", EmailFormat.date(first.lessonDate()));
        data.put("firstTime", EmailFormat.time(first.startTime()));
        data.put("rink", RINK);
        data.put("repeats", repeats);
        data.put("noticeHours", Integer.toString(notice));
        data.put("lessons", lessons);
        int sent = claims.send(mailer, Email.toFamily("booking-confirmation", family.get().email(), coach, data)) ? 1 : 0;
        claims.throwIfInProgress("booking-confirmation");
        return sent;
    }

    // --------------------------------------------------------------- payment reminder

    /**
     * {@code consumer-payment-reminder}, on {@code CheckInRecorded}: the seat's amount (its share) and how to pay the coach.
     * One per lesson (guard {@code paymentReminderSent}); none once the lesson is already paid or waived.
     */
    public boolean paymentReminder(String coachId, String seatKey) {
        Optional<SeatRow> row = repo.seat(coachId, seatKey);
        if (row.isEmpty() || row.get().seat().seatStatus() != Seat.Status.CHECKED_IN || row.get().seat().clientId() == null
                || row.get().has(NotifyRepository.PAYMENT_REMINDER_SENT) || !"UNPAID".equals(row.get().paymentStatus())) {
            return false;
        }
        Seat seat = row.get().seat();
        CoachProfile coach = repo.coach(coachId).orElse(null);
        FamilyProfile family = repo.family(seat.clientId()).orElse(null);
        Optional<LessonTime> lesson = repo.lesson(coachId, seat.lessonDate(), seat.startTime());
        if (coach == null || family == null || lesson.isEmpty()) {
            return false;
        }
        Claims claims = claims();
        if (!claims.once("COACH#" + coachId, seatKey, NotifyRepository.PAYMENT_REMINDER_SENT)) {
            claims.throwIfInProgress("payment-reminder");
            return false;
        }
        List<SeatRow> in = repo.seatsAt(coachId, seat.lessonDate(), seat.startTime());
        Map<String, Object> data = familyData(coach, family);
        data.put("skater", EmailFormat.first(seat.studentName()));
        data.put("date", EmailFormat.date(seat.lessonDate()));
        data.put("time", EmailFormat.time(seat.startTime()));
        amount(data, share(lesson.get(), seat.studentId(), in), row.get().fee(), lesson.get().currency());
        lateWarning(data, LateFee.counted(row.get().fee()) == 0 ? coach.latePayments() : LatePaymentSettings.OFF, seat, lesson.get().currency());
        data.put("shared", sharedWith(seat, in).isPresent());
        data.put("instructionLines", EmailFormat.lines(coach.paymentInstructions()).stream().map(line -> Map.of("line", line)).toList());
        List<Map<String, Object>> methods = new ArrayList<>();
        for (PaymentTypes.Type type : PaymentTypes.Type.values()) {
            if (coach.payments().isOn(type)) {
                methods.add(Map.of("label", type.label(), "handle", type.hasHandle() ? coach.payments().handle(type).orElse("") : "At the rink"));
            }
        }
        data.put("methods", methods);
        data.put("payUrl", links.pay(seatKey));
        return claims.send(mailer, Email.toFamily("payment-reminder", family.email(), coach, data));
    }

    /** {@code amount}: all that's owed; {@code feeSplit}: that amount split out, only when it has a late-payment fee in it. */
    static void amount(Map<String, Object> data, int share, LateFee fee, String currency) {
        int counted = LateFee.counted(fee);
        data.put("amount", counted == 0 ? EmailFormat.money(share, currency) : EmailFormat.exact((long) share + counted, currency));
        data.put("feeSplit", counted == 0 ? "" : EmailFormat.withLateFee(share, counted, currency));
    }

    /**
     * What happens if the lesson stays unpaid, and from when (Late-Payment Fee.md, decisions 22 and 24; Prevent Booking.md,
     * decision 24): the fee, the booking pause, or both. Nothing once that date has passed, or for a lesson that ended before
     * the fee was switched on. Every value is always there: SES refuses an email whose template names a missing one.
     */
    private void lateWarning(Map<String, Object> data, LatePaymentSettings late, Seat seat, String currency) {
        ZoneId zone = ZoneId.of(seat.coachTz());
        boolean fee = late.feeCovers(seat.endsAt());
        Integer days = fee ? late.feeDays() : late.blockDays();
        Instant from = days == null ? null : LatePaymentSettings.lateAt(seat.endsAt(), zone, days);
        boolean warn = from != null && from.isAfter(now());
        data.put("lateWarning", warn);
        data.put("feeOn", warn && fee);
        data.put("blockOn", warn && late.blockOn());
        data.put("lateFee", warn && fee ? EmailFormat.money(late.feeMinor(), currency) : "");
        data.put("lateDate", warn ? EmailFormat.date(LocalDate.ofInstant(from, zone)) : "");
    }

    // --------------------------------------------------------------- change notifier

    /**
     * {@code consumer-change-notifier}, once a batch header is {@code EXECUTED} (ADR-MASTER section 13, routing by actor):
     * <ul>
     *   <li>{@code COACH}: each family, "lesson cancelled by the coach";</li>
     *   <li>{@code SCHEDULE_CHANGE}: each family, "schedule change" with its cancelled and re-priced lessons; and the coach,
     *       for lines skipped because the lesson passed first;</li>
     *   <li>{@code CLIENT}: the coach, one email listing every lesson of the batch cancelled inside the notice period; and
     *       each staying family, one "keep or cancel" listing every date the other skater left in time (G-38); the
     *       staying family's "Cancel, no charge" instead emails that family the dates, and not the coach;</li>
     *   <li>{@code NO_ANSWER}: the staying family, "cancelled, no answer".</li>
     * </ul>
     * Each recipient's email is guarded by its lead line (the first of its lines by key): claimed {@code PENDING} before
     * sending, so only one delivery sends it; then all its lines are stamped {@code SENT}, or {@code FAILED} if SES refused
     * the message (final). Any other failure gives the claim back and fails the event once the others are sent. A recipient
     * whose lead line has a status is skipped; {@code SKIPPED} lines aren't notified, except the coach's lesson-passed list.
     *
     * @return emails sent
     */
    public int changeBatch(String coachId, String batchSk) {
        Optional<BatchRow> found = repo.batch(coachId, batchSk);
        if (found.isEmpty() || found.get().batch().executionStatus() != ChangeBatch.Execution.EXECUTED) {
            return 0;
        }
        CoachProfile coach = repo.coach(coachId).orElse(null);
        if (coach == null) {
            return 0;
        }
        BatchRow batchRow = found.get();
        List<LineRow> done = batchRow.lines().stream()
                .filter(lineRow -> lineRow.line().executionStatus() == ChangeBatch.Execution.EXECUTED).toList();
        List<RepriceRow> repriced = batchRow.reprices().stream()
                .filter(repriceRow -> repriceRow.line().executionStatus() == ChangeBatch.Execution.EXECUTED).toList();
        int sent = 0;
        Sending.Unsent unsent = new Sending.Unsent();
        switch (batchRow.batch().cancelledBy()) {
            case COACH:
                for (Map.Entry<String, List<LineRow>> entry : byFamily(done).entrySet()) {
                    sent += unsent.of(() -> perFamily(coachId, coach, entry.getKey(), entry.getValue(), List.of(),
                            data -> coachCancelled(data, coach, entry.getValue()), "lesson-cancelled-by-coach"));
                }
                break;
            case SCHEDULE_CHANGE: {
                Map<String, List<LineRow>> cancels = byFamily(done);
                Map<String, List<RepriceRow>> reprices = repriced.stream()
                        .collect(Collectors.groupingBy(repriceRow -> repriceRow.line().clientId(), LinkedHashMap::new, Collectors.toList()));
                List<String> families = new ArrayList<>(cancels.keySet());
                reprices.keySet().stream().filter(familyId -> !families.contains(familyId)).forEach(families::add);
                for (String familyId : families) {
                    List<LineRow> familyCancels = cancels.getOrDefault(familyId, List.of());
                    List<RepriceRow> familyReprices = reprices.getOrDefault(familyId, List.of());
                    sent += unsent.of(() -> perFamily(coachId, coach, familyId, familyCancels, familyReprices,
                            data -> scheduleChanged(data, familyCancels, familyReprices), "schedule-change"));
                }
                List<LineRow> passed = batchRow.lines().stream()
                        .filter(lineRow -> lineRow.line().executionStatus() == ChangeBatch.Execution.SKIPPED
                        && "LESSON_PASSED".equals(lineRow.skippedReason())).toList();
                if (!passed.isEmpty() && !notified(passed, List.of())) {
                    sent += unsent.of(() -> toCoach(coachId, coach, passed, "coach-lessons-passed", data -> lessonsPassed(data, passed)));
                }
                break;
            }
            case CLIENT:
                if (ChangeBatch.STAYING_CANCEL.equals(batchRow.batch().notes().get("kind"))) {
                    for (Map.Entry<String, List<LineRow>> entry : byFamily(done).entrySet()) {
                        sent += unsent.of(() -> perFamily(coachId, coach, entry.getKey(), entry.getValue(), List.of(),
                                data -> datesCancelled(data, entry.getValue()), "share-dates-cancelled"));
                    }
                } else {
                    // G-38 (owner, 2026-11-13): one email to the coach per batch, listing every late lesson in it.
                    List<LineRow> late = done.stream().filter(lineRow -> lineRow.line().noticeHours() < coach.requiredNoticeHours()).toList();
                    if (!late.isEmpty() && !notified(late, List.of())) {
                        if (coach.emails().lateCancellation()) {
                            sent += unsent.of(() -> toCoach(coachId, coach, late, "coach-late-cancellation",
                                    data -> lateCancel(data, coach, late)));
                        } else {
                            // Switched off by the coach: final, so switching it on later doesn't send an old cancellation.
                            repo.markLinesSwitchedOff(coachId, late.stream().map(LineRow::sk).toList(), clock.instant());
                        }
                    }
                    List<LineRow> inTime = done.stream()
                            .filter(lineRow -> lineRow.line().noticeHours() >= coach.requiredNoticeHours()).toList();
                    sent += keepOrCancel(coachId, coach, inTime, unsent);
                }
                break;
            case UNPAID_BALANCE:
                for (Map.Entry<String, List<LineRow>> entry : byFamily(done).entrySet()) {
                    sent += unsent.of(() -> perFamily(coachId, coach, entry.getKey(), entry.getValue(), List.of(),
                            data -> balanceCancelled(data, entry.getValue()), "lessons-cancelled-unpaid"));
                }
                // The other family in a shared lesson is asked as for any leave (Prevent Booking.md, decision 45).
                sent += keepOrCancel(coachId, coach, done, unsent);
                break;
            default:
                break;
        }
        unsent.throwIfAny();
        return sent;
    }

    private Map<String, List<LineRow>> byFamily(List<LineRow> lines) {
        return lines.stream().filter(row -> row.line().clientId() != null)
                .collect(Collectors.groupingBy(row -> row.line().clientId(), LinkedHashMap::new, Collectors.toList()));
    }

    /** The recipient's lead line, its email's guard: the first of its lines by key, the same on every run. */
    private static String lead(List<String> sks) {
        return sks.stream().min(Comparator.naturalOrder()).orElseThrow();
    }

    /**
     * Whether the recipient's email is already sent or refused: its lead line has a status other than {@code PENDING}. A
     * {@code PENDING} one goes on to the claim, which tells a run still sending from one that stopped.
     */
    private static boolean notified(List<LineRow> lines, List<RepriceRow> reprices) {
        Map<String, String> status = new HashMap<>();
        lines.forEach(lineRow -> status.put(lineRow.sk(), lineRow.notificationStatus()));
        reprices.forEach(repriceRow -> status.put(repriceRow.sk(), repriceRow.notificationStatus()));
        String lead = status.get(lead(new ArrayList<>(status.keySet())));
        return lead != null && !lead.equals("PENDING");
    }

    private int perFamily(String coachId, CoachProfile coach, String clientId, List<LineRow> lines, List<RepriceRow> reprices,
                          Consumer<Map<String, Object>> fill, String template) {
        if (notified(lines, reprices)) {
            return 0;
        }
        Optional<FamilyProfile> family = repo.family(clientId);
        if (family.isEmpty()) {
            return 0;
        }
        Map<String, Object> data = familyData(coach, family.get());
        fill.accept(data);
        List<String> sks = new ArrayList<>();
        lines.forEach(lineRow -> sks.add(lineRow.sk()));
        reprices.forEach(repriceRow -> sks.add(repriceRow.sk()));
        return stamped(coachId, sks, Email.toFamily(template, family.get().email(), coach, data)) ? 1 : 0;
    }

    private int toCoach(String coachId, CoachProfile coach, List<LineRow> lines, String template, Consumer<Map<String, Object>> fill) {
        Map<String, Object> data = coachData(coach);
        fill.accept(data);
        return stamped(coachId, lines.stream().map(LineRow::sk).toList(), Email.toCoach(template, coach, data)) ? 1 : 0;
    }

    /**
     * Claims the lead line {@code PENDING} (ADR-MASTER section 13, "Notification state"), sends, then stamps every line
     * {@code SENT}; if SES refused the message, {@code FAILED} with the reason, final. Any other failure gives the claim
     * back and throws {@link EmailNotAccepted}. {@code false} if it was already sent or refused. If another run claimed it
     * moments ago, this throws too, so the event is retried: by then that run has sent it, or has stopped and its claim
     * is abandoned and taken again ({@code NotifyRepository#LINE_CLAIM_ABANDONED}, 2026-11-23).
     */
    private boolean stamped(String coachId, List<String> sks, Email email) {
        String lead = lead(sks);
        NotifyRepository.LineClaim claim = repo.claimLine(coachId, lead, clock.instant());
        if (claim == NotifyRepository.LineClaim.DONE) {
            return false;
        }
        if (claim == NotifyRepository.LineClaim.IN_PROGRESS) {
            throw new EmailNotAccepted(email.template(), new IllegalStateException("another run is sending it"));
        }
        if (!Sending.send(mailer, email, () -> repo.markLines(coachId, sks, "FAILED", "MessageRejectedException", clock.instant()),
                () -> repo.releaseLine(coachId, lead))) {
            return false;
        }
        repo.markLines(coachId, sks, "SENT", null, clock.instant());
        return true;
    }

    private void coachCancelled(Map<String, Object> data, CoachProfile coach, List<LineRow> lines) {
        List<CancellationLine> ls = sorted(lines);
        List<String> skaters = ls.stream().map(line -> EmailFormat.first(line.studentName())).distinct().toList();
        data.put("oneLesson", ls.size() == 1);
        data.put("skaterNames", EmailFormat.and(skaters));
        data.put("firstDate", EmailFormat.date(ls.get(0).lessonDate()));
        data.put("lessonCount", Integer.toString(ls.size()));
        data.put("lessons", ls.stream().map(line -> (Object) Map.of("date", EmailFormat.date(line.lessonDate()),
                "time", EmailFormat.time(line.startTime()),
                "skater", EmailFormat.first(line.studentName()), "rink", RINK)).toList());
    }

    private void balanceCancelled(Map<String, Object> data, List<LineRow> lines) {
        data.put("paymentsUrl", links.familyPayments());
        data.put("lessons", sorted(lines).stream().map(line -> (Object) Map.of("date", EmailFormat.date(line.lessonDate()),
                "time", EmailFormat.time(line.startTime()), "skater", line.studentName())).toList());
    }

    private void scheduleChanged(Map<String, Object> data, List<LineRow> cancels, List<RepriceRow> reprices) {
        List<CancellationLine> cs = sorted(cancels);
        data.put("cancelled", cs.stream().map(line -> (Object) Map.of("date", EmailFormat.date(line.lessonDate()),
                "time", EmailFormat.time(line.startTime()), "skater", EmailFormat.first(line.studentName()))).toList());
        // Only cancellations (a day or week cancelled, time off, a block dropped): worded as a cancel, "Cancelled: Mia's
        // lesson on …", like a single lesson's (owner, 2026-11-21, I35).
        boolean onlyCancelled = reprices.isEmpty() && !cs.isEmpty();
        data.put("onlyCancelled", onlyCancelled);
        if (onlyCancelled) {
            data.put("oneLesson", cs.size() == 1);
            data.put("skaterNames", EmailFormat.and(cs.stream().map(line -> EmailFormat.first(line.studentName())).distinct().toList()));
            data.put("firstDate", EmailFormat.date(cs.get(0).lessonDate()));
            data.put("lessonCount", Integer.toString(cs.size()));
        }
        List<RepriceLine> rs = reprices.stream().map(RepriceRow::line)
                .sorted(Comparator.comparing(RepriceLine::lessonDate).thenComparing(RepriceLine::startTime)).toList();
        List<Object> down = new ArrayList<>();
        List<Object> up = new ArrayList<>();
        for (RepriceLine reprice : rs) {
            Map<String, Object> priceRow = Map.of("date", EmailFormat.date(reprice.lessonDate()), "time", EmailFormat.time(reprice.startTime()),
                    "skater", EmailFormat.first(reprice.studentName()),
                    "oldPrice", EmailFormat.money(reprice.oldPriceMinor(), reprice.currency()),
                    "newPrice", EmailFormat.money(reprice.newPriceMinor(), reprice.currency()));
            (reprice.newPriceMinor() < reprice.oldPriceMinor() ? down : up).add(priceRow);
        }
        data.put("priceDown", down);
        data.put("priceDownSummary", down.isEmpty() ? "" : down.size() == 1 ? "a lesson costs less" : down.size() + " lessons cost less");
        data.put("priceUp", up);
    }

    private void lessonsPassed(Map<String, Object> data, List<LineRow> lines) {
        List<CancellationLine> ls = sorted(lines);
        data.put("lessonCount", Integer.toString(ls.size()));
        data.put("lessons", ls.stream().map(line -> (Object) Map.of("date", EmailFormat.date(line.lessonDate()),
                "time", EmailFormat.time(line.startTime()),
                "skater", line.studentName(), "familyName", repo.family(line.clientId()).map(FamilyProfile::fullName).orElse(""))).toList());
    }

    private void datesCancelled(Map<String, Object> data, List<LineRow> lines) {
        List<CancellationLine> ls = sorted(lines);
        data.put("skater", EmailFormat.first(ls.get(0).studentName()));
        data.put("lessonCount", Integer.toString(ls.size()));
        data.put("lessons", ls.stream().map(line -> (Object) Map.of("date", EmailFormat.date(line.lessonDate()),
                "time", EmailFormat.time(line.startTime()),
                "rink", RINK)).toList());
    }

    /** Every late lesson of one batch (G-38); the single-lesson fields name the first, for the one-lesson wording. */
    private void lateCancel(Map<String, Object> data, CoachProfile coach, List<LineRow> lines) {
        List<CancellationLine> ls = sorted(lines);
        CancellationLine firstLine = ls.get(0);
        FamilyProfile family = repo.family(firstLine.clientId()).orElse(null);
        data.put("familyName", family == null ? "A family" : family.fullName());
        data.put("skater", firstLine.studentName());
        data.put("date", EmailFormat.date(firstLine.lessonDate()));
        data.put("time", EmailFormat.time(firstLine.startTime()));
        data.put("rink", RINK);
        data.put("cancelledAt", EmailFormat.dateTime(firstLine.cancelledAt(), coach.coachTimezone()));
        data.put("noticeHours", Integer.toString(coach.requiredNoticeHours()));
        data.put("oneLesson", ls.size() == 1);
        data.put("lessonCount", Integer.toString(ls.size()));
        List<Object> lessons = new ArrayList<>();
        for (CancellationLine line : ls) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("date", EmailFormat.date(line.lessonDate()));
            row.put("time", EmailFormat.time(line.startTime()));
            row.put("skater", line.studentName());
            row.put("sharedWith", stillIn(coach, line));
            lessons.add(row);
        }
        data.put("lessons", lessons);
        data.put("sharedWith", stillIn(coach, firstLine));
    }

    /** Who keeps the lesson: the other skater still in it, if any (a late leave keeps their share, ADR-MASTER section 8). */
    private String stillIn(CoachProfile coach, CancellationLine line) {
        return repo.seatsAt(coach.coachId(), line.lessonDate(), line.startTime()).stream()
                .filter(row -> row.seat().seatStatus() != Seat.Status.INVITED && !row.seat().studentId().equals(line.studentId()))
                .map(row -> row.seat().studentName()).findFirst().orElse("");
    }

    private static List<CancellationLine> sorted(List<LineRow> lines) {
        return lines.stream().map(LineRow::line)
                .sorted(Comparator.comparing(CancellationLine::lessonDate).thenComparing(CancellationLine::startTime)).toList();
    }

    // ------------------------------------------------------------- shared lessons

    /**
     * {@code consumer-invite}'s emails, run for one lesson time that changed (ADR-MASTER section 8, "Who sends what"): the
     * invitation, once the invited family is known; "joined" to both families; "declined" to the inviting family; and
     * "withdrawn" and "no longer available" to the invited family. Each covers the whole invitation, every date of it, in
     * one email (G-38, owner 2026-11-13): it reads the invitation's other seats or endings by its {@code inviteId} and claims
     * each one's guard, so whichever lesson time runs first sends for all of them and the rest find nothing left to send.
     * An invitation ended by the coach's cancel has no record and no email (S11). "Keep or cancel" goes with the leaving
     * family's change batch instead ({@link #changeBatch}).
     *
     * @return emails sent
     */
    public int sharedLesson(String coachId, LocalDate date, LocalTime start) {
        List<SeatRow> seats = repo.seatsAt(coachId, date, start);
        // Declined and withdrawn go once per action, from its marker (endedFor); only an expiry, at its own lesson's start, goes
        // from its date.
        List<EndRow> endings = repo.endings(coachId, date, start).stream()
                .filter(ending -> !ending.emailed() && ending.outcome() == ShareRepository.Ended.EXPIRED).toList();
        boolean invites = seats.stream()
                .anyMatch(row -> row.seat().seatStatus() == Seat.Status.INVITED && !row.has(NotifyRepository.INVITE_EMAIL_SENT));
        if (!invites && endings.isEmpty()) {
            return 0;
        }
        CoachProfile coach = repo.coach(coachId).orElse(null);
        if (coach == null) {
            return 0;
        }
        int sent = 0;
        Sending.Unsent unsent = new Sending.Unsent();
        for (SeatRow row : seats) {
            // A booking request's invitation goes once, from its marker (bookingInvitations), when all its dates are written.
            if (row.seat().seatStatus() == Seat.Status.INVITED && row.seat().share().invitedClientId() != null
                    && !row.has(NotifyRepository.INVITE_EMAIL_SENT) && !fromBookingRequest(row.seat())) {
                String invited = row.seat().share().invitedClientId();
                sent += unsent.of(() -> invitation(coach, invited, sameInvitation(row, invited,
                        candidate -> candidate.seat().seatStatus() == Seat.Status.INVITED
                                && !candidate.has(NotifyRepository.INVITE_EMAIL_SENT))) ? 1 : 0);
            }
        }
        for (EndRow ending : endings) {
            sent += unsent.of(() -> ended(coach, ending) ? 1 : 0);
        }
        unsent.throwIfAny();
        return sent;
    }

    /**
     * {@code consumer-invite}, on a booking request's marker: the invitation for every date the request shared, in one email
     * (owner, 2026-11-25). Runs after the consumer has copied the invited family onto those dates' seats, and reads each
     * invited seat by its key, so no date is missed while the index catches up. A date a per-seat event sees first is left
     * for this ({@link #fromBookingRequest}).
     *
     * @return emails sent
     */
    public int bookingInvitations(String coachId, String markerKey) {
        Map<String, List<SeatRow>> byInvite = new LinkedHashMap<>();
        for (String key : repo.bookedSeatKeys(coachId, markerKey)) {
            Optional<SeatRow> host = repo.seat(coachId, key);
            if (host.isEmpty() || host.get().seat().share().inviteId() == null || host.get().seat().share().invitedStudentId() == null) {
                continue;
            }
            Seat hostSeat = host.get().seat();
            repo.seat(coachId, Seat.key(hostSeat.lessonDate(), hostSeat.startTime(), hostSeat.share().invitedStudentId()))
                    .filter(row -> row.seat().seatStatus() == Seat.Status.INVITED && row.seat().share().invitedClientId() != null
                            && hostSeat.share().inviteId().equals(row.seat().share().inviteId()) && !row.has(NotifyRepository.INVITE_EMAIL_SENT))
                    .ifPresent(row -> byInvite.computeIfAbsent(row.seat().share().inviteId(), ignored -> new ArrayList<>()).add(row));
        }
        if (byInvite.isEmpty()) {
            return 0;
        }
        CoachProfile coach = repo.coach(coachId).orElse(null);
        if (coach == null) {
            return 0;
        }
        int sent = 0;
        Sending.Unsent unsent = new Sending.Unsent();
        for (List<SeatRow> rows : byInvite.values()) {
            List<SeatRow> sorted = rows.stream()
                    .sorted(Comparator.comparing((SeatRow row) -> row.seat().lessonDate()).thenComparing(row -> row.seat().startTime())).toList();
            sent += unsent.of(() -> invitation(coach, sorted.get(0).seat().share().invitedClientId(), sorted) ? 1 : 0);
        }
        unsent.throwIfAny();
        return sent;
    }

    /**
     * {@code consumer-invite}, on an {@code ENDED#} marker: one family's decline or withdrawal, written after every date it
     * ended. One email for all those dates (owner, 2026-11-25).
     *
     * @return emails sent
     */
    public int endedFor(String coachId, String inviteId, ShareRepository.Ended outcome) {
        Optional<EndRow> first = repo.endingsOf(coachId, inviteId, outcome).stream().filter(ending -> !ending.emailed())
                .min(Comparator.comparing(EndRow::sk));
        if (first.isEmpty()) {
            return 0;
        }
        CoachProfile coach = repo.coach(coachId).orElse(null);
        return coach != null && ended(coach, first.get()) ? 1 : 0;
    }

    /** The seat keys a booking request's marker lists, for {@code consumer-invite}'s copies before its emails. */
    public List<String> bookedSeatKeys(String coachId, String markerKey) {
        return repo.bookedSeatKeys(coachId, markerKey);
    }

    /**
     * An invited seat a booking request wrote: its invitation's ID is the one {@link Partners#inviteIdFor} gives the request's
     * key. A freed place's invitation (one date, its own random ID) isn't.
     */
    static boolean fromBookingRequest(Seat invited) {
        String inviteId = invited.share().inviteId();
        return inviteId != null && invited.idempotencyKey() != null && inviteId.equals(Partners.inviteIdFor(invited.idempotencyKey()));
    }

    /** A seat that came from an invitation and has since joined. */
    private static boolean joined(SeatRow row) {
        return row.seat().seatStatus() != Seat.Status.INVITED && row.seat().share().invitedByClientId() != null;
    }


    /** One date of an invitation, with what its email says about it. */
    private record Dated(Seat seat, LessonTime time, List<SeatRow> seats) {
    }

    /**
     * The seats of the same invitation as {@code trigger} that {@code keep} accepts, the trigger included, by date and
     * time. Read through GSI1 (see {@link NotifyRepository#inviteSeats}); the trigger is added in case the index lags.
     */
    private List<SeatRow> sameInvitation(SeatRow trigger, String clientId, java.util.function.Predicate<SeatRow> keep) {
        Map<String, SeatRow> byKey = new LinkedHashMap<>();
        byKey.put(trigger.seat().key(), trigger);
        String inviteId = trigger.seat().share().inviteId();
        if (inviteId != null && clientId != null) {
            repo.inviteSeats(clientId, trigger.seat().coachId(), inviteId).forEach(row -> byKey.putIfAbsent(row.seat().key(), row));
        }
        return byKey.values().stream().filter(keep)
                .sorted(Comparator.comparing((SeatRow row) -> row.seat().lessonDate()).thenComparing(row -> row.seat().startTime())).toList();
    }

    /** Claims {@code guard} on each seat whose lesson time is still there; what was claimed, with its lesson. */
    private List<Dated> claimEach(CoachProfile coach, List<SeatRow> rows, String guard, Claims claims, java.util.function.Predicate<LessonTime> ok) {
        List<Dated> claimed = new ArrayList<>();
        for (SeatRow row : rows) {
            Seat seat = row.seat();
            Optional<LessonTime> lesson = repo.lesson(coach.coachId(), seat.lessonDate(), seat.startTime());
            if (lesson.isPresent() && ok.test(lesson.get()) && claims.once("COACH#" + coach.coachId(), seat.key(), guard)) {
                claimed.add(new Dated(seat, lesson.get(), repo.seatsAt(coach.coachId(), seat.lessonDate(), seat.startTime())));
            }
        }
        return claimed;
    }

    private boolean invitation(CoachProfile coach, String invitedClient, List<SeatRow> rows) {
        FamilyProfile family = repo.family(invitedClient).orElse(null);
        if (family == null) {
            return false;
        }
        Claims claims = claims();
        List<Dated> claimed = claimEach(coach, rows, NotifyRepository.INVITE_EMAIL_SENT, claims,
                lesson -> lesson.startsAtUtc().isAfter(clock.instant()));
        if (claimed.isEmpty()) {
            claims.throwIfInProgress("share-invitation");
            return false;
        }
        Dated first = claimed.get(0);
        Seat host = host(first.seat(), first.seats());
        List<Map<String, Object>> lessons = seriesLines(claimed, NotificationService::invitedShare);
        Map<String, Object> data = familyData(coach, family);
        data.put("inviterName", Objects.requireNonNullElse(first.seat().share().invitedByName(), "Another family"));
        data.put("inviterSkater", host == null ? "their skater" : EmailFormat.first(host.studentName()));
        data.put("skater", EmailFormat.first(first.seat().studentName()));
        putDates(data, lessons);
        data.put("oneLesson", claimed.size() == 1);
        data.put("lessonCount", Integer.toString(claimed.size()));
        data.put("rink", RINK);
        data.put("length", EmailFormat.length(first.time().durationMinutes()));
        data.put("share", EmailFormat.money(invitedShare(first), first.time().currency()));
        data.put("fullPrice", EmailFormat.money(first.time().priceMinor(), first.time().currency()));
        data.put("invitationUrl", links.invite(first.seat().share().inviteId()));
        boolean sent = claims.send(mailer, Email.toFamily("share-invitation", family.email(), coach, data));
        claims.throwIfInProgress("share-invitation");
        return sent;
    }

    /** The invited skater's share if they join: the price split with the skaters already in, in the order they joined. */
    private static int invitedShare(Dated dated) {
        List<String> order = new ArrayList<>(booked(dated.seats()));
        order.add(dated.seat().studentId());
        return PriceShare.of(dated.time().priceMinor(), order.size(), order, dated.seat().studentId());
    }

    /**
     * "Joined": one email to each family per answer, every date joined in it, worded by {@code isInviter}. Each family's
     * email has its own guard on the joiner's seats ({@code joinedEmailSent} for the family who joined,
     * {@code joinedHostEmailSent} for the family whose lesson it is), so one that isn't accepted gives back only its own
     * guard, and the retry sends only that one. Both are tried before the event fails.
     */
    /**
     * {@code consumer-invite}, on an accepted invitation's marker: "joined" to both families, each one email for every date
     * the answer joined (owner, 2026-11-25). Runs after the consumer's copies for those dates; reads each seat by its key.
     *
     * @return emails sent
     */
    public int joinedFor(String coachId, String markerKey) {
        List<SeatRow> rows = new ArrayList<>();
        for (String key : repo.bookedSeatKeys(coachId, markerKey)) {
            repo.seat(coachId, key).filter(NotificationService::joined).ifPresent(rows::add);
        }
        if (rows.isEmpty()) {
            return 0;
        }
        CoachProfile coach = repo.coach(coachId).orElse(null);
        if (coach == null) {
            return 0;
        }
        rows.sort(Comparator.comparing((SeatRow row) -> row.seat().lessonDate()).thenComparing(row -> row.seat().startTime()));
        Sending.Unsent unsent = new Sending.Unsent();
        int sent = unsent.of(() -> joinedEmail(coach, rows, NotifyRepository.JOINED_EMAIL_SENT, false))
                + unsent.of(() -> joinedEmail(coach, rows, NotifyRepository.JOINED_HOST_EMAIL_SENT, true));
        unsent.throwIfAny();
        return sent;
    }

    /** One family's "joined" email under its own guard; the guard is given back if there's no family to tell or SES didn't take it. */
    private int joinedEmail(CoachProfile coach, List<SeatRow> rows, String guard, boolean toHost) {
        Claims claims = claims();
        List<Dated> claimed = claimEach(coach, rows.stream().filter(row -> !row.has(guard)).toList(), guard, claims, lesson -> true);
        if (claimed.isEmpty()) {
            claims.throwIfInProgress("share-joined");
            return 0;
        }
        Dated first = claimed.get(0);
        Seat host = claimed.stream().map(dated -> host(dated.seat(), dated.seats())).filter(Objects::nonNull).findFirst().orElse(null);
        FamilyProfile joinerFamily = repo.family(first.seat().clientId()).orElse(null);
        FamilyProfile hostFamily = host == null || host.clientId() == null ? null : repo.family(host.clientId()).orElse(null);
        FamilyProfile to = host == null ? null : toHost ? hostFamily : joinerFamily;
        if (to == null) {
            claims.release();
            claims.throwIfInProgress("share-joined");
            return 0;
        }
        Email email = toHost
                ? Email.toFamily("share-joined", to.email(), coach, joinedData(coach, to, claimed, host, first.seat(), true, joinerFamily))
                : Email.toFamily("share-joined", to.email(), coach, joinedData(coach, to, claimed, first.seat(), host, false, hostFamily));
        int sent = claims.send(mailer, email, true) ? 1 : 0;
        claims.throwIfInProgress("share-joined");
        return sent;
    }

    private Map<String, Object> joinedData(CoachProfile coach, FamilyProfile to, List<Dated> dates, Seat mine, Seat other, boolean isInviter,
                                           FamilyProfile otherFamily) {
        List<Map<String, Object>> lessons = seriesLines(dates, dated -> share(dated.time(), mine.studentId(), dated.seats()));
        LessonTime lesson = dates.get(0).time();
        Map<String, Object> data = familyData(coach, to);
        data.put("isInviter", isInviter);
        data.put("otherFamily", otherFamily == null ? "The other family" : otherFamily.fullName());
        data.put("skater", EmailFormat.first(mine.studentName()));
        data.put("otherSkater", EmailFormat.first(other.studentName()));
        putDates(data, lessons);
        data.put("oneLesson", dates.size() == 1);
        data.put("lessonCount", Integer.toString(dates.size()));
        data.put("rink", RINK);
        data.put("share", EmailFormat.money(share(lesson, mine.studentId(), dates.get(0).seats()), lesson.currency()));
        data.put("fullPrice", EmailFormat.money(lesson.priceMinor(), lesson.currency()));
        data.put("noticeHours", Integer.toString(lesson.requiredNoticeHours()));
        return data;
    }

    /**
     * Declined, withdrawn or no longer available: one email per invitation and outcome, every date it ended on that hasn't
     * been emailed (G-38). Each ended date's guard is claimed first and all are given back if the email isn't accepted.
     */
    private boolean ended(CoachProfile coach, EndRow trigger) {
        Map<String, EndRow> bySk = new LinkedHashMap<>();
        bySk.put(trigger.sk(), trigger);
        if (trigger.inviteId() != null) {
            repo.endingsOf(coach.coachId(), trigger.inviteId(), trigger.outcome()).stream().filter(ending -> !ending.emailed())
                    .forEach(ending -> bySk.putIfAbsent(ending.sk(), ending));
        }
        List<EndRow> group = bySk.values().stream().sorted(Comparator.comparing(EndRow::sk)).toList();
        // The invited family, when the ending doesn't name them (the inviting family's withdrawal can't read the invited
        // seat): from the coach's record of the skater, as consumer-invite finds them.
        String invited = trigger.clientId() != null ? trigger.clientId()
                : repo.student(coach.coachId(), trigger.studentId()).map(StudentRecord::clientId).orElse(null);
        String to = switch (trigger.outcome()) {
            case DECLINED -> trigger.invitedByClientId();
            case WITHDRAWN, EXPIRED -> invited;
        };
        String pk = "COACH#" + coach.coachId();
        Claims claims = claims();
        List<EndRow> claimed = group.stream().filter(ending -> claims.dated(pk, ending.sk(), "emailSent", "true")).toList();
        if (claimed.isEmpty()) {
            claims.throwIfInProgress("share-ended");
            return false;
        }
        FamilyProfile family = to == null ? null : repo.family(to).orElse(null);
        if (family == null) {
            claims.confirm(); // nobody to tell: the invited family never saw it, or the inviter is gone
            claims.throwIfInProgress("share-ended");
            return false;
        }
        EndRow first = claimed.get(0);
        LocalDate date = endedDate(first);
        LocalTime start = endedTime(first);
        List<Map<String, Object>> lessons = claimed.stream().map(ending -> dateLine(endedDate(ending), endedTime(ending))).toList();
        Map<String, Object> data = familyData(coach, family);
        putDates(data, lessons);
        String template;
        if (trigger.outcome() == ShareRepository.Ended.DECLINED) {
            List<SeatRow> seats = repo.seatsAt(coach.coachId(), date, start);
            Seat host = seats.stream().map(SeatRow::seat).filter(seat -> first.studentId().equals(seat.share().invitedStudentId())).findFirst()
                    .orElse(seats.stream().map(SeatRow::seat).filter(seat -> seat.seatStatus() != Seat.Status.INVITED).findFirst().orElse(null));
            Optional<LessonTime> lesson = repo.lesson(coach.coachId(), date, start);
            template = "share-invitation-declined";
            data.put("inviteeName", trigger.clientId() == null ? "The other family"
                    : repo.family(trigger.clientId()).map(FamilyProfile::fullName).orElse("The other family"));
            data.put("inviteeSkater", EmailFormat.first(trigger.studentName()));
            data.put("skater", host == null ? "your skater" : EmailFormat.first(host.studentName()));
            data.put("rink", RINK);
            data.put("price", lesson.map(lessonTime -> EmailFormat.money(lessonTime.priceMinor(), lessonTime.currency())).orElse(""));
        } else {
            template = trigger.outcome() == ShareRepository.Ended.WITHDRAWN ? "share-invitation-withdrawn" : "share-no-longer-available";
            data.put("inviterName", trigger.invitedByClientId() == null ? "The other family"
                    : repo.family(trigger.invitedByClientId()).map(FamilyProfile::fullName).orElse("The other family"));
            data.put("skater", EmailFormat.first(trigger.studentName()));
        }
        boolean sent = claims.send(mailer, Email.toFamily(template, family.email(), coach, data));
        claims.throwIfInProgress(template);
        return sent;
    }

    /** {@code SEATEND#<date>#<startTime>#…} */
    private static LocalDate endedDate(EndRow ending) {
        return LocalDate.parse(ending.sk().split("#")[1]);
    }

    private static LocalTime endedTime(EndRow ending) {
        return LocalTime.parse(ending.sk().split("#")[2]);
    }

    /**
     * "Now private: keep or cancel", to each staying family, once per leaving family's change batch,
     * listing every date the other skater left in time with its own answer-by time (G-38, owner 2026-11-13). Run by the
     * change notifier on the {@code CLIENT} batch, whose header is {@code EXECUTED} only once every date of it is written,
     * so a series stopped in one go is one email. Each date's guard is on its pending leave; all are claimed before sending
     * and given back if the email isn't accepted; that family is counted in {@code unsent}. Always sent (ADR-MASTER
     * section 8).
     */
    private int keepOrCancel(String coachId, CoachProfile coach, List<LineRow> lines, Sending.Unsent unsent) {
        record Ask(CancellationLine line, ShareRepository.PendingLeave leave, Seat staying, LessonTime time) {
        }
        Map<String, List<Ask>> byFamily = new LinkedHashMap<>();
        for (CancellationLine line : sorted(lines)) {
            Optional<LeaveRow> pending = repo.pendingLeave(coachId, line.lessonDate(), line.startTime());
            if (pending.isEmpty() || pending.get().emailed() || !line.studentId().equals(pending.get().leave().leftStudentId())) {
                continue;
            }
            ShareRepository.PendingLeave leave = pending.get().leave();
            Optional<SeatRow> staying = repo.seat(coachId, Seat.key(line.lessonDate(), line.startTime(), leave.stayingStudentId()));
            Optional<LessonTime> lesson = repo.lesson(coachId, line.lessonDate(), line.startTime());
            if (staying.isEmpty() || staying.get().seat().clientId() == null || lesson.isEmpty()) {
                continue;
            }
            byFamily.computeIfAbsent(staying.get().seat().clientId(), ignored -> new ArrayList<>())
                    .add(new Ask(line, leave, staying.get().seat(), lesson.get()));
        }
        int sent = 0;
        for (Map.Entry<String, List<Ask>> entry : byFamily.entrySet()) {
            FamilyProfile family = repo.family(entry.getKey()).orElse(null);
            if (family == null) {
                continue;
            }
            Claims claims = claims();
            List<Ask> claimed = entry.getValue().stream().filter(ask -> claims.take(NotifyRepository.leaveEmail(coachId, ask.line().lessonDate(),
                    ask.line().startTime(), ask.leave().leaveId(), clock.instant()))).toList();
            if (claimed.isEmpty()) {
                unsent.of(() -> {
                    claims.throwIfInProgress("share-other-cant-make-it");
                    return 0;
                });
                continue;
            }
            List<Map<String, Object>> lessons = new ArrayList<>();
            for (Ask ask : claimed) {
                Map<String, Object> lessonLine = dateLine(ask.line().lessonDate(), ask.line().startTime());
                lessonLine.put("answerBy", EmailFormat.dateTime(ask.leave().answerBy(), coach.coachTimezone()));
                lessonLine.put("fullPrice", EmailFormat.money(ask.time().priceMinor(), ask.time().currency()));
                lessonLine.put("share", EmailFormat.money(stayingShare(ask.time(), ask.staying(), ask.leave()), ask.time().currency()));
                lessons.add(lessonLine);
            }
            Ask first = claimed.get(0);
            Instant soonest = claimed.stream().map(ask -> ask.leave().answerBy()).min(Comparator.naturalOrder()).orElseThrow();
            Map<String, Object> data = familyData(coach, family);
            data.put("skater", EmailFormat.first(first.staying().studentName()));
            data.put("otherSkater", first.leave().leftStudentName());
            putDates(data, lessons);
            data.put("rink", RINK);
            data.put("fullPrice", lessons.get(0).get("fullPrice"));
            data.put("share", lessons.get(0).get("share"));
            data.put("answerBy", EmailFormat.dateTime(soonest, coach.coachTimezone()));
            sent += unsent.of(() -> {
                int one = claims.send(mailer, Email.toFamily("share-other-cant-make-it", family.email(), coach, data)) ? 1 : 0;
                claims.throwIfInProgress("share-other-cant-make-it");
                return one;
            });
        }
        return sent;
    }

    /** What the staying skater paid while the lesson was shared. */
    private static int stayingShare(LessonTime lesson, Seat staying, ShareRepository.PendingLeave leave) {
        List<String> order = lesson.joinOrder().isEmpty() ? List.of(staying.studentId(), leave.leftStudentId()) : lesson.joinOrder();
        return PriceShare.of(lesson.priceMinor(), Math.max(lesson.shareCount(), order.size()), order, staying.studentId());
    }

    /** One date in a list (G-38). */
    private static Map<String, Object> dateLine(LocalDate date, LocalTime start) {
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("date", EmailFormat.date(date));
        line.put("time", EmailFormat.time(start));
        return line;
    }

    /**
     * A shared lesson's dates as email lines: one per date, except the inviting skater's series, one line with its start, how
     * often and its last date (owner, 2026-11-25). {@code share} is the amount on each date; a series' line says "each".
     */
    private static List<Map<String, Object>> seriesLines(List<Dated> dates, java.util.function.ToIntFunction<Dated> share) {
        Map<String, List<Dated>> groups = new LinkedHashMap<>();
        for (Dated dated : dates) {
            Seat hostSeat = host(dated.seat(), dated.seats());
            String line = hostSeat != null && hostSeat.recurrenceId() != null ? "SERIES#" + hostSeat.recurrenceId() : dated.seat().key();
            groups.computeIfAbsent(line, ignored -> new ArrayList<>()).add(dated);
        }
        List<Map<String, Object>> lessons = new ArrayList<>();
        for (List<Dated> group : groups.values()) {
            Dated dated = group.get(0);
            Map<String, Object> line = dateLine(dated.seat().lessonDate(), dated.seat().startTime());
            SortedSet<Integer> amounts = new TreeSet<>();
            group.forEach(other -> amounts.add(share.applyAsInt(other)));
            String cur = dated.time().currency();
            String amount = EmailFormat.money(amounts.first(), cur) + (amounts.size() > 1 ? " to " + EmailFormat.money(amounts.last(), cur) : "");
            boolean series = group.size() > 1;
            line.put("series", series);
            if (series) {
                Seat hostSeat = host(dated.seat(), dated.seats());
                line.put("frequency", frequency(hostSeat == null ? 1 : hostSeat.bookedIntervalWeeks()));
                line.put("until", EmailFormat.date(group.get(group.size() - 1).seat().lessonDate()));
                amount += " each";
            }
            line.put("share", amount);
            lessons.add(line);
        }
        return lessons;
    }

    /** The list, how many, and the first date and time, for the subject and the one-date wording (G-38). */
    private static void putDates(Map<String, Object> data, List<Map<String, Object>> lessons) {
        data.put("lessons", lessons);
        data.put("oneLesson", lessons.size() == 1);
        data.put("lessonCount", Integer.toString(lessons.size()));
        data.put("date", lessons.get(0).get("date"));
        data.put("time", lessons.get(0).get("time"));
    }

    // ------------------------------------------------------------------- decline

    /**
     * {@code consumer-student-link}, a {@code PENDING} skater declined: "your sign-up wasn't accepted", to the family's email
     * on the coach's record (SC-9's designed wording). Its guard is a claim on the family's link, which goes
     * only after this ({@link StudentLinkService#declined}). If SES doesn't accept it, {@code giveBack} returns the claim
     * and this throws, so the event's retry sends it. SES's own refusal is final.
     */
    public boolean declined(StudentRecord before, Runnable giveBack) {
        CoachProfile coach = repo.coach(before.coachId()).orElse(null);
        if (coach == null || before.clientEmail() == null) {
            return false;
        }
        Map<String, Object> data = new HashMap<>();
        data.put("coachName", coach.firstName() + " " + coach.lastName());
        data.put("coachFirst", coach.firstName());
        data.put("coachBusinessEmail", replyTo(coach));
        data.put("familyFirst", repo.family(before.clientId()).map(FamilyProfile::firstName).orElse(EmailFormat.first(before.clientName())));
        data.put("skater", EmailFormat.first(before.studentName()));
        return Sending.send(mailer, Email.toFamily("signup-declined", before.clientEmail(), coach, data), () -> { }, giveBack);
    }

    // -------------------------------------------------------------------- helpers

    /** The template data every family email shares. */
    Map<String, Object> familyData(CoachProfile coach, FamilyProfile family) {
        Map<String, Object> data = new HashMap<>();
        data.put("coachName", coach.firstName() + " " + coach.lastName());
        data.put("coachFirst", coach.firstName());
        data.put("coachInitials", coach.initials());
        data.put("coachBusinessEmail", replyTo(coach));
        data.put("familyFirst", family.firstName());
        data.put("noticeHours", Integer.toString(coach.requiredNoticeHours()));
        data.put("myBookingsUrl", links.bookings());
        data.put("bookUrl", links.book());
        data.put("homeUrl", links.home());
        data.put("emailSettingsUrl", links.familyProfile());
        return data;
    }

    /** The template data every coach email shares. */
    Map<String, Object> coachData(CoachProfile coach) {
        Map<String, Object> data = new HashMap<>();
        data.put("coachFirst", coach.firstName());
        data.put("rinksideUrl", links.rinkside());
        data.put("calendarUrl", links.calendar());
        data.put("lessonsUrl", links.lessons());
        data.put("paymentsUrl", links.payments());
        data.put("emailSettingsUrl", links.coachEmails());
        return data;
    }

    private static String replyTo(CoachProfile coach) {
        return coach.businessEmail() != null ? coach.businessEmail() : coach.loginEmail();
    }

    /** "Every week", "Every 2 weeks": how often a series repeats, from the interval its seats were booked with. */
    static String frequency(int intervalWeeks) {
        return intervalWeeks <= 1 ? "Every week" : "Every " + intervalWeeks + " weeks";
    }

    private static Map<String, Object> lessonLine(Seat seat, Optional<LessonTime> lesson) {
        Map<String, Object> line = new HashMap<>();
        line.put("date", EmailFormat.date(seat.lessonDate()));
        line.put("time", EmailFormat.time(seat.startTime()));
        line.put("skater", EmailFormat.first(seat.studentName()));
        line.put("length", EmailFormat.length(lesson.map(LessonTime::durationMinutes).orElse(seat.durationMinutes())));
        line.put("rink", RINK);
        return line;
    }

    /** The seats that count for the price, in the order they joined. */
    static List<String> booked(List<SeatRow> seats) {
        return seats.stream().map(SeatRow::seat).filter(seat -> seat.seatStatus() != Seat.Status.INVITED)
                .sorted(Comparator.comparing(Seat::joinedAt)).map(Seat::studentId).toList();
    }

    /** A skater's share of the lesson's price (ADR-MASTER section 8, "Price shares"). */
    static int share(LessonTime lesson, String studentId, List<SeatRow> seats) {
        return lesson.shareFor(lesson.priceMinor(), studentId, booked(seats));
    }

    /** The other skater in the lesson, by display name, if it's shared. */
    private static Optional<String> sharedWith(Seat seat, List<SeatRow> seats) {
        return seats.stream().map(SeatRow::seat)
                .filter(other -> other.seatStatus() != Seat.Status.INVITED && !other.studentId().equals(seat.studentId()))
                .map(Seat::studentName).findFirst();
    }

    /** The inviting family's seat for an invited (or joined) seat. */
    private static Seat host(Seat invited, List<SeatRow> seats) {
        return seats.stream().map(SeatRow::seat).filter(seat -> invited.studentId().equals(seat.share().invitedStudentId())).findFirst()
                .orElse(seats.stream().map(SeatRow::seat).filter(seat -> !seat.studentId().equals(invited.studentId())
                        && seat.seatStatus() != Seat.Status.INVITED && invited.share().invitedByClientId() != null
                        && invited.share().invitedByClientId().equals(seat.clientId())).findFirst().orElse(null));
    }
}
