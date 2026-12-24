package com.bladebook.core.data;

import com.bladebook.core.domain.LateFee;
import com.bladebook.core.domain.CancellationLine;
import com.bladebook.core.domain.ChangeBatch;
import com.bladebook.core.domain.CoachProfile;
import com.bladebook.core.domain.FamilyProfile;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.RepriceLine;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.StudentRecord;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.ScanRequest;
import software.amazon.awssdk.services.dynamodb.model.ScanResponse;
import software.amazon.awssdk.services.dynamodb.model.Select;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * What the notification consumers and the 7am and Monday jobs read and write (ADR-MASTER sections 13 and 14), as their own
 * roles: {@code consumer-change-notifier}, {@code consumer-booking-confirmation}, {@code consumer-payment-reminder},
 * {@code consumer-invite}'s emails, {@code consumer-student-link}'s decline, {@code sched-day-reminder} and
 * {@code sched-unpaid-reminder}. Every email has a guard on the record it's about, set here with a conditional write, so a
 * replay or a second run sends nothing twice.
 */
public final class NotifyRepository {

    /** A seat with its payment status and the guard attributes the emails set on it. */
    public record SeatRow(Seat seat, String paymentStatus, Map<String, String> guards, LateFee fee) {

        /** Whether that guard's email has gone: set, and not a claim still {@code PENDING}. */
        public boolean has(String guard) {
            String value = guards.get(guard);
            return value != null && !value.startsWith(PENDING);
        }

        public String guard(String name) {
            return guards.get(name);
        }
    }

    /** A pending leave on a lesson time, with whether the staying family has been emailed. */
    public record LeaveRow(ShareRepository.PendingLeave leave, boolean emailed) {
    }

    /** An ended invitation, {@code SEATEND#…}. {@code clientId}: the invited family's, when they were known. */
    public record EndRow(String sk, ShareRepository.Ended outcome, String studentId, String studentName, String clientId,
                         String invitedByClientId, String inviteId, Instant endedAt, boolean emailed) {
    }

    /** A cancellation line with its notification state ({@code notificationStatus} is {@code null} until notified). */
    public record LineRow(String sk, CancellationLine line, String notificationStatus, String skippedReason) {
    }

    /** A re-price line with its notification state. */
    public record RepriceRow(String sk, RepriceLine line, String notificationStatus) {
    }

    /** A change batch's header and every line in it. */
    public record BatchRow(ChangeBatch batch, List<LineRow> lines, List<RepriceRow> reprices) {
    }

    /** The guards on a seat (ADR-MASTER sections 7, 12 and 13). Not in the ADR's list: the invitation and joined guards. */
    public static final String CONFIRMATION_SENT = "confirmationSent";
    public static final String PAYMENT_REMINDER_SENT = "paymentReminderSent";
    public static final String REMINDED_ON = "remindedOn";
    public static final String SETTLE_REMINDER_SENT_ON = "settleReminderSentOn";
    public static final String INVITE_EMAIL_SENT = "inviteEmailSent";
    /** "Joined" to the family who joined; {@link #JOINED_HOST_EMAIL_SENT} to the family whose lesson it is (2026-11-23). */
    public static final String JOINED_EMAIL_SENT = "joinedEmailSent";
    public static final String JOINED_HOST_EMAIL_SENT = "joinedHostEmailSent";
    /** On the coach's profile. */
    public static final String MORNING_EMAIL_SENT_ON = "morningEmailSentOn";

    private static final List<String> SEAT_GUARDS = List.of(CONFIRMATION_SENT, PAYMENT_REMINDER_SENT, REMINDED_ON,
            SETTLE_REMINDER_SENT_ON, INVITE_EMAIL_SENT, JOINED_EMAIL_SENT, JOINED_HOST_EMAIL_SENT);

    private final TenantClients clients;
    private final String table;

    public NotifyRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    // ------------------------------------------------------------------- people

    public Optional<CoachProfile> coach(String coachId) {
        return get("COACH#" + coachId, "PROFILE").map(CoachRepository::fromItem);
    }

    public Optional<FamilyProfile> family(String clientId) {
        return get("CLIENT#" + clientId, FamilyItems.PROFILE).map(FamilyItems::profile);
    }

    /** The coach's copy of a skater and their family's contact details. */
    public Optional<StudentRecord> student(String coachId, String studentId) {
        return get("COACH#" + coachId, FamilyItems.STUDENT + studentId).map(FamilyItems::student);
    }

    /**
     * Every coach with a profile, for the roller and the year close. Reads the keys only: their roles may scan nothing
     * else (ADR-MASTER section 2), and the profiles hold personal data the jobs don't need.
     */
    public List<String> coachIds() {
        List<String> out = new ArrayList<>();
        scan("begins_with(PK, :c) AND SK = :p", Map.of(":c", FamilyItems.dynamoString("COACH#"), ":p", FamilyItems.dynamoString("PROFILE")), null, true,
                item -> out.add(item.get("PK").s().substring("COACH#".length())));
        return out;
    }

    // -------------------------------------------------------------- lessons and seats

    public Optional<SeatRow> seat(String coachId, String seatKey) {
        return get("COACH#" + coachId, seatKey).map(NotifyRepository::seatRow);
    }

    /** The seat keys a booking request's marker lists ({@link BookingRepository#markBooked}); empty if it's gone. */
    public List<String> bookedSeatKeys(String coachId, String markerKey) {
        return get("COACH#" + coachId, markerKey)
                .map(item -> item.containsKey("seatKeys") ? item.get("seatKeys").l().stream().map(AttributeValue::s).toList() : List.<String>of())
                .orElse(List.of());
    }

    /** Every seat of one lesson time, invited ones included. */
    public List<SeatRow> seatsAt(String coachId, LocalDate date, LocalTime start) {
        return queryPrefix("COACH#" + coachId, SeatItems.SEAT + date + "#" + start + "#").stream().map(NotifyRepository::seatRow).toList();
    }

    public Optional<LessonTime> lesson(String coachId, LocalDate date, LocalTime start) {
        return get("COACH#" + coachId, LessonTime.key(date, start)).map(ScheduleRepository::lessonFrom);
    }

    public Optional<LeaveRow> pendingLeave(String coachId, LocalDate date, LocalTime start) {
        return get("COACH#" + coachId, LessonTime.key(date, start)).filter(item -> item.containsKey("pendingLeave")).map(item -> {
            Map<String, AttributeValue> leave = item.get("pendingLeave").m();
            return new LeaveRow(new ShareRepository.PendingLeave(FamilyItems.readString(leave, "leaveId"), FamilyItems.readString(leave, "leftStudentId"),
                    FamilyItems.readString(leave, "leftStudentName"), Instant.parse(FamilyItems.readString(leave, "leftAt")),
                    FamilyItems.readString(leave, "stayingStudentId"), Instant.parse(FamilyItems.readString(leave, "answerBy"))),
                    sent(leave.get("emailSent")));
        });
    }

    public List<EndRow> endings(String coachId, LocalDate date, LocalTime start) {
        return queryPrefix("COACH#" + coachId, ShareRepository.SEATEND + date + "#" + start + "#").stream()
                .map(NotifyRepository::endRow).toList();
    }

    private static EndRow endRow(Map<String, AttributeValue> item) {
        return new EndRow(item.get("SK").s(), ShareRepository.Ended.valueOf(FamilyItems.readString(item, "seatOutcome")),
                FamilyItems.readString(item, "studentId"), FamilyItems.readString(item, "studentName"), FamilyItems.readString(item, "clientId"),
                FamilyItems.readString(item, "invitedByClientId"), FamilyItems.readString(item, "inviteId"), Instant.parse(FamilyItems.readString(item, "endedAt")),
                sent(item.get("emailSent")));
    }

    /**
     * One invitation's seats with one coach, every date (G-38: one email per invitation, not per date): the family's seats
     * through GSI1, kept to {@code coachId} and {@code inviteId}. Invited seats are on GSI1 once {@code consumer-invite} has
     * named their family, and joined ones always are. The index can lag a write, so each email is still decided by the
     * conditional guard write on the seat itself, never by what this read says.
     */
    public List<SeatRow> inviteSeats(String clientId, String coachId, String inviteId) {
        List<SeatRow> out = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = db().query(QueryRequest.builder().tableName(table).indexName(LocalTable.GSI1)
                    .keyConditionExpression("GSI1PK = :pk AND begins_with(GSI1SK, :s)")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString("CLIENT#" + clientId), ":s", FamilyItems.dynamoString(SeatItems.SEAT)))
                    .exclusiveStartKey(start).build());
            response.items().stream().map(NotifyRepository::seatRow)
                    .filter(row -> coachId.equals(row.seat().coachId()) && inviteId.equals(row.seat().share().inviteId()))
                    .forEach(out::add);
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return out;
    }

    /** Every ended invitation of one invitation, any date (G-38), with the same outcome. */
    public List<EndRow> endingsOf(String coachId, String inviteId, ShareRepository.Ended outcome) {
        return queryPrefix("COACH#" + coachId, ShareRepository.SEATEND).stream().map(NotifyRepository::endRow)
                .filter(ending -> inviteId.equals(ending.inviteId()) && ending.outcome() == outcome).toList();
    }

    /** GSI2: every seat that will happen on {@code date} (the coach's local date), across coaches. */
    public List<SeatRow> seatsOn(LocalDate date) {
        List<SeatRow> out = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = db().query(QueryRequest.builder().tableName(table).indexName(LocalTable.GSI2)
                    .keyConditionExpression("GSI2PK = :d").expressionAttributeValues(Map.of(":d", FamilyItems.dynamoString("DATE#" + date)))
                    .exclusiveStartKey(start).build());
            response.items().forEach(item -> out.add(seatRow(item)));
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return out;
    }

    /** One line on the unpaid index, for the 2am run: exactly one of {@code seat} and {@code line} (a late cancellation) is set. */
    public record UnpaidLine(String coachId, String key, Seat seat, CancellationLine line, boolean hasFee) {

        public String clientId() {
            return seat != null ? seat.clientId() : line.clientId();
        }
    }

    /** GSI3, scanned: every owed line, across coaches: attended lessons, no-shows, late cancellations. */
    public List<UnpaidLine> owedLines() {
        List<UnpaidLine> out = new ArrayList<>();
        scan(null, Map.of(), LocalTable.GSI3, false, item -> {
            boolean hasFee = item.containsKey(LateFeeItems.MINOR);
            String coachId = item.get("PK").s().substring("COACH#".length());
            String sk = item.get("SK").s();
            if (sk.startsWith(CancellationItems.LINE)) {
                out.add(new UnpaidLine(coachId, sk, null, CancellationItems.lineFrom(item), hasFee));
                return;
            }
            Seat seat = SeatItems.seat(item);
            if (seat.seatStatus() == Seat.Status.CHECKED_IN || seat.seatStatus() == Seat.Status.NO_SHOW) {
                out.add(new UnpaidLine(coachId, sk, seat, null, hasFee));
            }
        });
        return out;
    }

    /**
     * Adds the late-payment fee to one line, once ever: only while it's unpaid and has never had one, so a repeated run, or
     * the coach marking it paid first, adds nothing (ADR-MASTER section 14). False: nothing written.
     */
    public boolean addLateFee(String coachId, String key, int feeMinor, Instant now) {
        try {
            db().updateItem(UpdateItemRequest.builder().tableName(table).key(FamilyItems.key("COACH#" + coachId, key))
                    .conditionExpression("attribute_exists(SK) AND " + LateFeeItems.CAN_ADD).updateExpression("SET " + LateFeeItems.ADD)
                    .expressionAttributeValues(LateFeeItems.values(feeMinor, now)).build());
            return true;
        } catch (ConditionalCheckFailedException error) {
            return false;
        }
    }

    /** GSI3, scanned (ADR-MASTER section 2): every seat still unpaid, across coaches; never a late cancellation. */
    public List<SeatRow> unpaid() {
        List<SeatRow> out = new ArrayList<>();
        scan(null, Map.of(), LocalTable.GSI3, false, item -> {
            // A family's late cancellation is on the index too (Batch 36), but the weekly email lists lessons only (owner, 2026-12-21).
            if (!item.get("SK").s().startsWith(CancellationItems.LINE)) {
                out.add(seatRow(item));
            }
        });
        return out;
    }

    // ---------------------------------------------------------------- change batches

    /** A header and its lines, or empty when the header isn't there. */
    public Optional<BatchRow> batch(String coachId, String batchSk) {
        return get("COACH#" + coachId, batchSk).map(header -> {
            ChangeBatch batch = CancellationItems.batch(header);
            String suffix = batch.stamp() + "#" + batch.batchId() + "#";
            List<LineRow> lines = queryPrefix("COACH#" + coachId, CancellationItems.LINE + suffix).stream()
                    .map(item -> new LineRow(item.get("SK").s(), CancellationItems.lineFrom(item), FamilyItems.readString(item, "notificationStatus"),
                            FamilyItems.readString(item, "skippedReason")))
                    .toList();
            List<RepriceRow> reprices = queryPrefix("COACH#" + coachId, CancellationItems.REPRICED + suffix).stream()
                    .map(item -> new RepriceRow(item.get("SK").s(), CancellationItems.repriceFrom(item), FamilyItems.readString(item, "notificationStatus")))
                    .toList();
            return new BatchRow(batch, lines, reprices);
        });
    }

    /**
     * A {@code PENDING} claim older than this belongs to a run that stopped mid-send: {@code consumer-change-notifier} times
     * out after a minute (infra/lib/consumers.ts), so no live run holds one this old (2026-11-23).
     */
    public static final Duration LINE_CLAIM_ABANDONED = Duration.ofMinutes(2);

    /** What became of a claim on a recipient's lead line. */
    public enum LineClaim {
        /** This run holds it: send. */
        CLAIMED,
        /** Another run claimed it under {@link #LINE_CLAIM_ABANDONED} ago and may still be sending: fail, so the event is retried. */
        IN_PROGRESS,
        /** Sent or refused already, or the line is gone: nothing to do. */
        DONE
    }

    /**
     * Claims one recipient's email of a batch: its lead line becomes {@code PENDING} with {@code claimedAt} (ADR-MASTER
     * section 13, "Notification state"), if it has no state yet or its claim was abandoned by a run that stopped. A run
     * that stopped mid-send may have sent it, so the retry can send it a second time; never not at all.
     */
    public LineClaim claimLine(String coachId, String sk, Instant now) {
        Map<String, AttributeValue> key = FamilyItems.key("COACH#" + coachId, sk);
        try {
            db().updateItem(UpdateItemRequest.builder().tableName(table).key(key)
                    .conditionExpression("attribute_exists(SK) AND (attribute_not_exists(notificationStatus) OR "
                            + "(notificationStatus = :p AND (attribute_not_exists(claimedAt) OR claimedAt <= :stale)))")
                    .updateExpression("SET notificationStatus = :p, claimedAt = :now")
                    .expressionAttributeValues(Map.of(":p", FamilyItems.dynamoString("PENDING"), ":now", FamilyItems.dynamoString(sortable(now)),
                            ":stale", FamilyItems.dynamoString(sortable(now.minus(LINE_CLAIM_ABANDONED)))))
                    .build());
            return LineClaim.CLAIMED;
        } catch (ConditionalCheckFailedException error) {
            Map<String, AttributeValue> line = db().getItem(GetItemRequest.builder().tableName(table).key(key).consistentRead(true).build()).item();
            boolean pending = line != null && "PENDING".equals(FamilyItems.readString(line, "notificationStatus"));
            return pending ? LineClaim.IN_PROGRESS : LineClaim.DONE;
        }
    }

    /** Gives a claim back when its email wasn't accepted, so the event's retry sends it; a line already stamped stays. */
    public void releaseLine(String coachId, String sk) {
        try {
            db().updateItem(UpdateItemRequest.builder().tableName(table).key(FamilyItems.key("COACH#" + coachId, sk))
                    .conditionExpression("notificationStatus = :p").updateExpression("REMOVE notificationStatus, claimedAt")
                    .expressionAttributeValues(Map.of(":p", FamilyItems.dynamoString("PENDING"))).build());
        } catch (ConditionalCheckFailedException error) {
            // not ours to give back
        }
    }

    /** Stamps the notification state on lines (ADR-MASTER section 13, "Notification state"). */
    public void markLines(String coachId, List<String> lineSks, String status, String failureReason, Instant at) {
        for (String sk : lineSks) {
            Map<String, AttributeValue> values = new HashMap<>();
            values.put(":s", FamilyItems.dynamoString(status));
            values.put(":at", FamilyItems.dynamoString(at.toString()));
            values.put(":ch", AttributeValue.fromL(List.of(FamilyItems.dynamoString("EMAIL"))));
            String set = "SET notificationStatus = :s, notifiedAt = :at, channels = :ch";
            if (failureReason != null) {
                values.put(":r", FamilyItems.dynamoString(failureReason));
                set += ", failureReason = :r";
            }
            db().updateItem(UpdateItemRequest.builder().tableName(table).key(FamilyItems.key("COACH#" + coachId, sk))
                    .conditionExpression("attribute_exists(SK)")
                    .updateExpression(set + (failureReason == null ? " REMOVE claimedAt, failureReason" : " REMOVE claimedAt"))
                    .expressionAttributeValues(values).build());
        }
    }

    /**
     * Stamps lines whose email the recipient has switched off: {@code SWITCHED_OFF}, with no channel, since nothing went
     * out. A line that already has a state keeps it.
     */
    public void markLinesSwitchedOff(String coachId, List<String> lineSks, Instant at) {
        for (String sk : lineSks) {
            try {
                db().updateItem(UpdateItemRequest.builder().tableName(table).key(FamilyItems.key("COACH#" + coachId, sk))
                        .conditionExpression("attribute_exists(SK) AND attribute_not_exists(notificationStatus)")
                        .updateExpression("SET notificationStatus = :s, notifiedAt = :at")
                        .expressionAttributeValues(Map.of(":s", FamilyItems.dynamoString("SWITCHED_OFF"),
                                ":at", FamilyItems.dynamoString(at.toString()))).build());
            } catch (ConditionalCheckFailedException error) {
                // already sent, being sent, or gone
            }
        }
    }

    // ---------------------------------------------------------------------- guards

    /**
     * Every email's guard is claimed {@code PENDING@<scope>@<claimed at>} and takes its sent value only once SES has taken
     * the email (2026-11-23; {@code docs/tla/EmailGuard.tla}). A run that finds a fresh {@code PENDING} claim fails, so it
     * is retried; one older than the claiming function's timeout belongs to a run that stopped mid-send and is taken
     * again. So a stopped run never loses an email; one that stopped after SES took it can mean a second copy.
     */
    public static final String PENDING = "PENDING@";

    /** For the consumers' guards: they time out after a minute (infra/lib/consumers.ts). */
    public static final Duration CONSUMER_CLAIM_ABANDONED = Duration.ofMinutes(2);

    /** For the reminder jobs' guards: they time out after 5 minutes (infra/lib/jobs.ts). */
    public static final Duration JOB_CLAIM_ABANDONED = Duration.ofMinutes(6);

    /** What a guard's claim found. */
    public enum GuardClaim {
        /** This run holds it: send, then {@link #confirm} or {@link #release}. */
        CLAIMED,
        /** Another run claimed it moments ago and may still be sending: fail, so the run is retried. */
        IN_PROGRESS,
        /** Sent or refused already, or the item is gone: nothing to do. */
        DONE
    }

    /**
     * One email's guard on one item. {@code path}: the attribute, or a map's attribute ({@code pendingLeave.emailSent}).
     * {@code scope}: empty for a once-only guard; the date (or {@code true}) for a dated one, which the next date claims
     * again. {@code sent}: its value once the email has gone. {@code pending}: this claim's value. {@code also}: a further
     * condition on the item, with its values.
     */
    public record Guard(String pk, String sk, List<String> path, String scope, AttributeValue sent, String pending, String also,
                        Map<String, AttributeValue> alsoValues) {

        String prefix() {
            return PENDING + scope + "@";
        }

        String name() {
            List<String> placeholders = new ArrayList<>();
            for (int index = 0; index < path.size(); index++) {
                placeholders.add("#a" + index);
            }
            return String.join(".", placeholders);
        }

        Map<String, String> names() {
            Map<String, String> namesByPlaceholder = new HashMap<>();
            for (int index = 0; index < path.size(); index++) {
                namesByPlaceholder.put("#a" + index, path.get(index));
            }
            return namesByPlaceholder;
        }
    }

    /** A once-only guard ({@code confirmationSent}, {@code paymentReminderSent}, {@code inviteEmailSent}, the joined guards). */
    public static Guard once(String pk, String sk, String attr, Instant now) {
        return new Guard(pk, sk, List.of(attr), "", FamilyItems.dynamoString(now.toString()), PENDING + "@" + sortable(now), null, Map.of());
    }

    /**
     * A dated guard ({@code remindedOn}, {@code settleReminderSentOn}, {@code morningEmailSentOn}; an ended invitation's
     * {@code emailSent} with {@code true}): its value is {@code value} once sent, and a later value claims it again.
     */
    public static Guard dated(String pk, String sk, String attr, String value, Instant now) {
        return new Guard(pk, sk, List.of(attr), value, FamilyItems.dynamoString(value), PENDING + value + "@" + sortable(now), null, Map.of());
    }

    /** The "keep or cancel" email's guard, on the pending leave itself, so a new leave on the same lesson is emailed again. */
    public static Guard leaveEmail(String coachId, LocalDate date, LocalTime start, String leaveId, Instant now) {
        return new Guard("COACH#" + coachId, LessonTime.key(date, start), List.of("pendingLeave", "emailSent"), "",
                AttributeValue.fromBool(true), PENDING + "@" + sortable(now), "#a0.leaveId = :leaveId",
                Map.of(":leaveId", FamilyItems.dynamoString(leaveId)));
    }

    /** Claims {@code guard}: free, a dated one of another value, or a {@code PENDING} claim older than {@code abandonedAfter}. */
    public GuardClaim claim(Guard guard, Instant now, Duration abandonedAfter) {
        Map<String, AttributeValue> values = new HashMap<>(guard.alsoValues());
        values.put(":pending", FamilyItems.dynamoString(guard.pending()));
        values.put(":pfx", FamilyItems.dynamoString(guard.prefix()));
        values.put(":stale", FamilyItems.dynamoString(guard.prefix() + sortable(now.minus(abandonedAfter))));
        String attributeName = guard.name();
        String free = "attribute_not_exists(" + attributeName + ")";
        if (!guard.scope().isEmpty()) {
            values.put(":sent", guard.sent());
            free += " OR (" + attributeName + " <> :sent AND NOT begins_with(" + attributeName + ", :pfx))";
        }
        String condition = (guard.also() == null ? "attribute_exists(SK)" : guard.also())
                + " AND (" + free + " OR (begins_with(" + attributeName + ", :pfx) AND " + attributeName + " <= :stale))";
        try {
            db().updateItem(UpdateItemRequest.builder().tableName(table).key(FamilyItems.key(guard.pk(), guard.sk()))
                    .conditionExpression(condition).updateExpression("SET " + attributeName + " = :pending")
                    .expressionAttributeNames(guard.names()).expressionAttributeValues(values).build());
            return GuardClaim.CLAIMED;
        } catch (ConditionalCheckFailedException error) {
            Map<String, AttributeValue> item = db().getItem(GetItemRequest.builder().tableName(table)
                    .key(FamilyItems.key(guard.pk(), guard.sk())).consistentRead(true).build()).item();
            AttributeValue at = item == null || item.isEmpty() ? null : AttributeValue.fromM(item);
            for (String part : guard.path()) {
                at = at == null || at.m() == null ? null : at.m().get(part);
            }
            boolean pending = at != null && at.s() != null && at.s().startsWith(guard.prefix());
            return pending ? GuardClaim.IN_PROGRESS : GuardClaim.DONE;
        }
    }

    /** The email has gone (or there was nobody to tell): the claim takes the guard's sent value, if it is still this one. */
    public void confirm(Guard guard) {
        Map<String, AttributeValue> values = new HashMap<>(Map.of(":pending", FamilyItems.dynamoString(guard.pending()), ":sent", guard.sent()));
        update(guard, "SET " + guard.name() + " = :sent", values);
    }

    /** Takes a claim back when the email wasn't accepted, so the retry tries again; someone else's claim is left. */
    public void release(Guard guard) {
        update(guard, "REMOVE " + guard.name(), new HashMap<>(Map.of(":pending", FamilyItems.dynamoString(guard.pending()))));
    }

    private void update(Guard guard, String expression, Map<String, AttributeValue> values) {
        try {
            db().updateItem(UpdateItemRequest.builder().tableName(table).key(FamilyItems.key(guard.pk(), guard.sk()))
                    .conditionExpression(guard.name() + " = :pending").updateExpression(expression)
                    .expressionAttributeNames(guard.names()).expressionAttributeValues(values).build());
        } catch (ConditionalCheckFailedException error) {
            // no longer this claim: taken over after it was abandoned, or the item is gone
        }
    }

    /** Whether a guard's stored value means the email has gone: set, and not a claim still {@code PENDING}. */
    static boolean sent(AttributeValue value) {
        return value != null && (value.s() == null || !value.s().startsWith(PENDING));
    }

    /** An instant as text that sorts as time does: always three decimals ({@code Instant#toString} drops them at .000). */
    static String sortable(Instant time) {
        return java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(java.time.ZoneOffset.UTC).format(time);
    }

    // --------------------------------------------------------------------- helpers

    private static SeatRow seatRow(Map<String, AttributeValue> item) {
        Map<String, String> guards = new HashMap<>();
        for (String guard : SEAT_GUARDS) {
            if (item.containsKey(guard) && item.get(guard).s() != null) {
                guards.put(guard, item.get(guard).s());
            }
        }
        String pay = item.containsKey("paymentStatus") ? item.get("paymentStatus").s() : "UNPAID";
        return new SeatRow(SeatItems.seat(item), pay, guards, LateFeeItems.read(item));
    }

    private Optional<Map<String, AttributeValue>> get(String pk, String sk) {
        Map<String, AttributeValue> item = db().getItem(GetItemRequest.builder().tableName(table).consistentRead(true)
                .key(FamilyItems.key(pk, sk)).build()).item();
        return item == null || item.isEmpty() ? Optional.empty() : Optional.of(item);
    }

    private List<Map<String, AttributeValue>> queryPrefix(String pk, String prefix) {
        List<Map<String, AttributeValue>> out = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = db().query(QueryRequest.builder().tableName(table).consistentRead(true)
                    .keyConditionExpression("PK = :pk AND begins_with(SK, :p)")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString(pk), ":p", FamilyItems.dynamoString(prefix)))
                    .exclusiveStartKey(start).build());
            out.addAll(response.items());
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return out;
    }

    private void scan(String filter, Map<String, AttributeValue> values, String index, boolean keysOnly,
                      java.util.function.Consumer<Map<String, AttributeValue>> each) {
        Map<String, AttributeValue> start = null;
        do {
            ScanRequest.Builder request = ScanRequest.builder().tableName(table).exclusiveStartKey(start);
            if (index != null) {
                request.indexName(index);
            }
            if (filter != null) {
                request.filterExpression(filter).expressionAttributeValues(values);
            }
            if (keysOnly) {
                request.projectionExpression("PK, SK").select(Select.SPECIFIC_ATTRIBUTES);
            }
            ScanResponse response = db().scan(request.build());
            response.items().forEach(each);
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
    }

    private DynamoDbClient db() {
        return clients.forConsumer();
    }
}
