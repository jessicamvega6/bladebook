package com.bladebook.core.service;

import com.bladebook.core.data.NotifyRepository;
import com.bladebook.core.data.NotifyRepository.UnpaidLine;
import com.bladebook.core.data.local.LocalRolePolicy;
import com.bladebook.core.domain.CoachProfile;

import java.time.Instant;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalInt;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * {@code sched-late-payment} (ADR-MASTER section 14; Late-Payment Fee.md): every night at 2am Central, adds each coach's
 * late-payment fee, once ever, to every attended lesson, no-show and late cancellation still unpaid the coach's days after
 * the lesson ended. It takes the time it was scheduled for, never the clock, so a retry works on the same night. Safe to run
 * twice. It sends nothing: families were told of the fee in advance (decision 6).
 */
public final class LatePaymentJob {

    /** What a run did. {@code owed}: unpaid lines looked at that have no fee yet. */
    public record Result(int owed, int feesAdded) {
    }

    private static final Logger LOG = Logger.getLogger(LatePaymentJob.class.getName());

    private final NotifyRepository repo;

    public LatePaymentJob(NotifyRepository repo) {
        this.repo = repo;
    }

    /**
     * @throws IllegalStateException once every other line is done, if any failed: the Scheduler retries the run, and a fault
     *                               that lasts shows as a missed night rather than passing for a finished one
     */
    public Result run(Instant scheduledTime) {
        List<UnpaidLine> lines = repo.withoutLateFee();
        Map<String, Optional<CoachProfile>> coaches = new HashMap<>();
        int added = 0;
        int failed = 0;
        for (UnpaidLine owed : lines) {
            try {
                Optional<CoachProfile> coach = coaches.get(owed.coachId());
                if (coach == null) {
                    coach = repo.coach(owed.coachId());
                    coaches.put(owed.coachId(), coach);
                }
                OptionalInt fee = coach.isEmpty() ? OptionalInt.empty() : due(coach.get(), owed, scheduledTime);
                if (fee.isPresent() && LocalRolePolicy.asLatePayment(
                        () -> repo.addLateFee(owed.coachId(), owed.key(), fee.getAsInt(), scheduledTime))) {
                    added++;
                }
            } catch (RuntimeException error) {
                failed++;
                LOG.log(Level.WARNING, "sched-late-payment: one line failed; the rest go on", error);
            }
        }
        if (failed > 0) {
            throw new IllegalStateException("sched-late-payment: " + failed + " of " + lines.size() + " lines failed");
        }
        return new Result(lines.size(), added);
    }

    private static OptionalInt due(CoachProfile coach, UnpaidLine owed, Instant now) {
        ZoneId zone = ZoneId.of(owed.seat() != null ? owed.seat().coachTz() : coach.coachTimezone());
        Instant endsAt = owed.seat() != null ? owed.seat().endsAt() : owed.line().endsAt(zone);
        return coach.latePayments().feeDue(endsAt, zone, now);
    }
}
