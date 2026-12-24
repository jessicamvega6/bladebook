package com.bladebook.core.domain;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;

/**
 * The coach's Today page (G-6, Batch 22; design {@code coach/static/today.html}; FeatureDecriptions/Coach Dashboard on
 * website.md): today's lessons, each skater with their share of the price and their attendance, the next lesson marked,
 * and two figures: the lesson times booked in a range (this week; a shared lesson once) and every skater's lesson that
 * has started and is still unpaid.
 *
 * <p>Everything is worked out from the lesson times and seats already stored (Batches 4 to 8); nothing is kept. A seat
 * still {@code INVITED} isn't in the lesson yet and counts nowhere. Shares come from the lesson time, as on Payments
 * ({@link LessonTime#shareFor}), so the two pages agree. Amounts are kept per currency, never added across.
 */
public final class TodayBoard {

    /** A seat with its payment as stored, and its late-payment fee, or null. */
    public record BoardSeat(Seat seat, Payment.Status payment, LateFee fee) {

        public BoardSeat(Seat seat, Payment.Status payment) {
            this(seat, payment, null);
        }
    }

    /** One skater in a lesson: the coach's full name for them, their share, and what their attendance shows. */
    public record Skater(String studentId, String name, int amountMinor, String currency, Attendance.Shown shown) {
    }

    /** A booked lesson time (its skaters in the order they joined) or a held one (no skaters). */
    public record Lesson(LessonTime time, List<Skater> skaters, boolean next) {

        public Lesson {
            skaters = List.copyOf(skaters);
        }

        public boolean held() {
            return time.lessonStatus() == LessonTime.Status.HELD;
        }
    }

    /** A count (lesson times for the week, skaters' lessons for unpaid) and their amounts per currency, by currency code. */
    public record Figures(int count, Map<String, Long> amounts) {

        public Figures {
            amounts = Collections.unmodifiableMap(new TreeMap<>(amounts));
        }
    }

    private final Map<String, LessonTime> times = new HashMap<>();
    /** Each lesson time's skaters, in the order they joined, at their share. */
    private final Map<String, List<Skater>> skaters = new TreeMap<>();
    private final Map<String, Seat> seatOf = new HashMap<>();
    private final Map<String, Payment.Status> paymentOf = new HashMap<>();
    private final Map<String, LateFee> feeOf = new HashMap<>();
    private final String currency;
    private final Instant now;

    /**
     * {@code names}: the coach's own name for each skater (their {@code STUDENT#} record); a skater no longer on the list
     * is shown by the name on the seat. {@code currency}: the coach's, for a seat whose lesson time is missing.
     */
    public TodayBoard(List<LessonTime> lessonTimes, List<BoardSeat> seats, Map<String, String> names, String currency, Instant now) {
        this.currency = currency;
        this.now = now;
        lessonTimes.forEach(time -> times.put(time.key(), time));
        Map<String, List<BoardSeat>> byTime = new LinkedHashMap<>();
        for (BoardSeat boardSeat : seats) {
            if (boardSeat.seat().seatStatus() != Seat.Status.INVITED) {
                byTime.computeIfAbsent(LessonTime.key(boardSeat.seat().lessonDate(), boardSeat.seat().startTime()),
                        ignored -> new ArrayList<>()).add(boardSeat);
            }
        }
        byTime.forEach((key, in) -> {
            in.sort(Comparator.comparing((BoardSeat boardSeat) -> boardSeat.seat().joinedAt())
                    .thenComparing(boardSeat -> boardSeat.seat().studentId()));
            List<String> order = in.stream().map(boardSeat -> boardSeat.seat().studentId()).toList();
            LessonTime time = times.get(key);
            List<Skater> out = new ArrayList<>();
            for (BoardSeat boardSeat : in) {
                Seat seat = boardSeat.seat();
                int amount = time == null ? 0 : time.shareFor(time.priceMinor(), seat.studentId(), order);
                out.add(new Skater(seat.studentId(), names.getOrDefault(seat.studentId(), seat.studentName()), amount,
                        time == null ? currency : time.currency(),
                        Attendance.statusOf(seat.seatStatus(), seat.startsAtUtc(), seat.durationMinutes(), now)));
                seatOf.put(seat.key(), seat);
                paymentOf.put(seat.key(), boardSeat.payment());
                feeOf.put(seat.key(), boardSeat.fee());
            }
            skaters.put(key, out);
        });
    }

    /** {@code date}'s booked and held lesson times, earliest first; the first booked one not yet started is next. */
    public List<Lesson> day(LocalDate date) {
        List<LessonTime> on = times.values().stream()
                .filter(time -> time.lessonDate().equals(date) && time.lessonStatus() != LessonTime.Status.OPEN)
                .sorted(Comparator.comparing(LessonTime::startTime)).toList();
        List<Lesson> out = new ArrayList<>();
        boolean nextFound = false;
        for (LessonTime time : on) {
            List<Skater> in = time.lessonStatus() == LessonTime.Status.HELD
                    ? List.of() : skaters.getOrDefault(time.key(), List.of());
            if (time.lessonStatus() == LessonTime.Status.BOOKED && in.isEmpty()) {
                continue;
            }
            boolean next = !nextFound && !in.isEmpty() && time.startsAtUtc().isAfter(now);
            nextFound |= next;
            out.add(new Lesson(time, in, next));
        }
        return out;
    }

    /**
     * The lesson times dated {@code from} to {@code to} with at least one skater booked, whatever happened at them or was
     * paid: a shared lesson counts once (owner's ruling, 2026-11-16), and a held or empty time not at all. The amounts
     * are every skater's share in them, so a shared lesson adds its whole price.
     */
    public Figures booked(LocalDate from, LocalDate to) {
        List<String> seatKeys = seatOf.values().stream()
                .filter(seat -> !seat.lessonDate().isBefore(from) && !seat.lessonDate().isAfter(to))
                .filter(seat -> {
                    LessonTime time = times.get(LessonTime.key(seat.lessonDate(), seat.startTime()));
                    return time == null || time.lessonStatus() != LessonTime.Status.HELD;
                })
                .map(Seat::key).toList();
        long lessonTimes = seatKeys.stream().map(seatOf::get)
                .map(seat -> LessonTime.key(seat.lessonDate(), seat.startTime())).distinct().count();
        return new Figures((int) lessonTimes, figures(seatKeys, false).amounts());
    }

    /** Every skater's lesson that has started and is still unpaid, no-shows included, each with any late-payment fee, as on Payments. */
    public Figures unpaid() {
        return figures(seatOf.values().stream()
                .filter(seat -> seat.hasStarted(now) && paymentOf.get(seat.key()) == Payment.Status.UNPAID)
                .map(Seat::key).toList(), true);
    }

    /** The first date after {@code date} with a booked skater, if any of the seats given has one. */
    public Optional<LocalDate> nextLessonAfter(LocalDate date) {
        return seatOf.values().stream().map(Seat::lessonDate).filter(lessonDate -> lessonDate.isAfter(date))
                .min(Comparator.naturalOrder());
    }

    private Figures figures(List<String> seatKeys, boolean withFees) {
        List<Payment.Amount> amounts = new ArrayList<>();
        for (String key : seatKeys) {
            Seat seat = seatOf.get(key);
            skaters.get(LessonTime.key(seat.lessonDate(), seat.startTime())).stream()
                    .filter(skater -> skater.studentId().equals(seat.studentId()))
                    .forEach(skater -> amounts.add(new Payment.Amount(
                            withFees ? LateFee.owed(skater.amountMinor(), feeOf.get(key)) : skater.amountMinor(), skater.currency())));
        }
        return new Figures(seatKeys.size(), Payment.totals(amounts));
    }
}
