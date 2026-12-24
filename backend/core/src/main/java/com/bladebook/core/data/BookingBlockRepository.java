package com.bladebook.core.data;

import com.bladebook.core.domain.BookingBlockAnswer;
import com.bladebook.core.domain.CancellationLine;
import com.bladebook.core.domain.DisplayName;
import com.bladebook.core.domain.LatePaymentSettings;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.StudentStatus;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionCheck;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.TransactionCanceledException;
import software.amazon.awssdk.services.dynamodb.model.Update;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

/**
 * The booking block, on the coach's {@code STUDENT#} records (ADR-MASTER section 12; FeatureDecriptions/Prevent Booking.md).
 * A family is blocked while {@code bookingBlockedAt} is on its skaters' records with that coach; the booking transaction
 * checks it there. Each change covers every skater of the family in one transaction, conditional on what was read.
 */
public final class BookingBlockRepository {

    public static final String BLOCKED_AT = "bookingBlockedAt";
    /** The days the block started with: what "overdue" means for it once the coach has switched blocking off. */
    static final String DAYS = "bookingBlockedDays";
    static final String ANSWER = "bookingBlockAnswer";
    static final String EMAILED_AT = "bookingBlockEmailedAt";
    /** The key of the line whose marking lifted the block, so only its Undo brings the block back. */
    static final String LIFTED_BY = "bookingBlockLiftedBy";

    /** One skater's record, as far as the block goes. {@code emailed}: the coach's email's guard, sent or still claimed. */
    public record Member(String studentId, String displayName, boolean active, Instant blockedAt, Integer days, BookingBlockAnswer answer,
                         String emailed, String liftedBy) {
    }

    /** A family's skaters with one coach. */
    public record Family(String clientId, List<Member> members) {

        public Family {
            members = List.copyOf(members);
        }

        public boolean blocked() {
            return blockedMember().isPresent();
        }

        /** The latest block's coach's answer, kept after it's lifted; null if there's none. */
        public BookingBlockAnswer answer() {
            return first(Member::answer);
        }

        public Integer days() {
            return first(Member::days);
        }

        public Instant blockedAt() {
            return first(Member::blockedAt);
        }

        public String liftedBy() {
            return first(Member::liftedBy);
        }

        /** The skaters the coach has approved, by name: who the coach is told about. */
        public List<Member> skaters() {
            return members.stream().filter(Member::active)
                    .sorted(Comparator.comparing(Member::displayName).thenComparing(Member::studentId)).toList();
        }

        public List<String> skaterNames() {
            return skaters().stream().map(Member::displayName).toList();
        }

        /** Whether the coach's keep-or-cancel email about this block has gone. */
        public boolean emailed() {
            return members.stream().anyMatch(member -> member.emailed() != null && !member.emailed().startsWith(NotifyRepository.PENDING));
        }

        /**
         * The guard for that email, on one skater's record: the one already claimed, if a run stopped mid-send, so a skater
         * approved since doesn't move it. It can be claimed only while this block is in force and unanswered.
         */
        public NotifyRepository.Guard emailGuard(String coachId, Instant now) {
            Member on = members.stream().filter(member -> member.blockedAt() != null)
                    .min(Comparator.comparing((Member member) -> member.emailed() == null).thenComparing(Member::studentId)).orElseThrow();
            return new NotifyRepository.Guard("COACH#" + coachId, FamilyItems.STUDENT + on.studentId(), List.of(EMAILED_AT), "",
                    FamilyItems.dynamoString(now.toString()), NotifyRepository.PENDING + "@" + NotifyRepository.sortable(now),
                    BLOCKED_AT + " = :blockedAt AND attribute_not_exists(" + ANSWER + ")",
                    Map.of(":blockedAt", FamilyItems.dynamoString(on.blockedAt().toString())));
        }

        /** The days a line must be past to keep this block: the coach's now, or with blocking switched off, the block's own. */
        public int overdueDays(LatePaymentSettings settings) {
            return settings.blockOn() ? settings.blockDays() : days() == null ? 1 : days();
        }

        Optional<Member> blockedMember() {
            return members.stream().filter(member -> member.blockedAt() != null).findFirst();
        }

        private <T> T first(java.util.function.Function<Member, T> field) {
            return members.stream().map(field).filter(Objects::nonNull).findFirst().orElse(null);
        }
    }

    private final TenantClients clients;
    private final String table;

    public BookingBlockRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    /** One coach's families, in the coach's own session. */
    public Coach of(AccessContext ctx) {
        return new Coach(clients.clientFor(ctx), table, ctx.coachId());
    }

    /** The same, as {@code sched-late-payment}'s own role. */
    public Coach asJob(String coachId) {
        return new Coach(clients.forConsumer(), table, coachId);
    }

    /** Whether a line that ended at {@code endsAt} and is still owed is past the block's {@code days}. */
    public static boolean overdue(Instant endsAt, ZoneId coachZone, int days, Instant now) {
        return !LatePaymentSettings.lateAt(endsAt, coachZone, days).isAfter(now);
    }

    /** The blocks of one coach. */
    public static final class Coach {

        private final DynamoDbClient db;
        private final String table;
        private final String coachId;

        private Coach(DynamoDbClient db, String table, String coachId) {
            this.db = db;
            this.table = table;
            this.coachId = coachId;
        }

        /** Every family with a skater on this coach's list, by {@code clientId}. */
        public Map<String, Family> families() {
            Map<String, List<Member>> members = new LinkedHashMap<>();
            for (Map<String, AttributeValue> item : query(QueryRequest.builder().consistentRead(true)
                    .keyConditionExpression("PK = :pk AND begins_with(SK, :sk)")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString("COACH#" + coachId),
                            ":sk", FamilyItems.dynamoString(FamilyItems.STUDENT))))) {
                String clientId = FamilyItems.readString(item, "clientId");
                members.computeIfAbsent(clientId, ignored -> new ArrayList<>()).add(member(item));
            }
            Map<String, Family> out = new LinkedHashMap<>();
            members.forEach((clientId, own) -> out.put(clientId, new Family(clientId, own)));
            return out;
        }

        /** Every seat from {@code from} to {@code to}, soonest first. */
        public List<Seat> seats(LocalDate from, LocalDate to) {
            return query(QueryRequest.builder().keyConditionExpression("PK = :pk AND SK BETWEEN :from AND :to")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString("COACH#" + coachId),
                            ":from", FamilyItems.dynamoString(SeatItems.SEAT + from), ":to", FamilyItems.dynamoString(SeatItems.SEAT + to + "#~"))))
                    .stream().map(SeatItems::seat).toList();
        }

        public Optional<Family> family(String clientId) {
            return clientId == null ? Optional.empty() : Optional.ofNullable(families().get(clientId));
        }

        /**
         * Whether the family has a line past {@code days} that's still owed. The lines come from the unpaid index (GSI3), which
         * can lag a payment, so each one found is read again from the table before it counts.
         */
        public boolean hasOverdue(String clientId, int days, ZoneId coachZone, Instant now) {
            for (Map<String, AttributeValue> item : query(QueryRequest.builder().indexName(LocalTable.GSI3)
                    .keyConditionExpression("GSI3PK = :pk").filterExpression("clientId = :c")
                    .expressionAttributeValues(Map.of(":pk", FamilyItems.dynamoString("COACH#" + coachId),
                            ":c", FamilyItems.dynamoString(clientId))))) {
                Map<String, AttributeValue> fresh = db.getItem(GetItemRequest.builder().tableName(table).consistentRead(true)
                        .key(FamilyItems.key("COACH#" + coachId, item.get("SK").s())).build()).item();
                if (owed(fresh) && overdue(endsAt(fresh, coachZone), coachZone, days, now)) {
                    return true;
                }
            }
            return false;
        }

        /**
         * Blocks the family, as a new block: any earlier answer, email and lift are forgotten, so the coach is asked again.
         *
         * @param lineKey the overdue line it's for, which must still be owed as the block is written; null to skip the check
         * @return false if the line has been settled, or the family was blocked, since they were read
         */
        public boolean start(Family family, Instant now, int days, String lineKey) {
            List<TransactWriteItem> items = startItems(family, now, days);
            if (lineKey != null) {
                items.add(stillOwed(lineKey));
            }
            return write(db, items);
        }

        /** {@link #start}'s writes, to go in the transaction that makes the line owed. */
        List<TransactWriteItem> startItems(Family family, Instant now, int days) {
            List<TransactWriteItem> items = new ArrayList<>();
            for (Member member : family.members()) {
                items.add(update(member, "attribute_exists(SK) AND attribute_not_exists(" + BLOCKED_AT + ")",
                        "SET " + BLOCKED_AT + " = :at, " + DAYS + " = :days REMOVE " + ANSWER + ", " + EMAILED_AT + ", " + LIFTED_BY,
                        Map.of(":at", FamilyItems.dynamoString(now.toString()), ":days", AttributeValue.fromN(Integer.toString(days)))));
            }
            return items;
        }

        /**
         * Lifts the family's block and keeps the coach's answer.
         *
         * @param line the line whose marking lifted it, which its Undo looks for; null when the nightly run lifts it (decision 44)
         */
        public boolean lift(Family family, String line) {
            List<TransactWriteItem> items = new ArrayList<>();
            for (Member member : family.members()) {
                if (member.blockedAt() == null) {
                    continue;
                }
                Map<String, AttributeValue> values = new HashMap<>(Map.of(":was", FamilyItems.dynamoString(member.blockedAt().toString())));
                if (line != null) {
                    values.put(":line", FamilyItems.dynamoString(line));
                }
                items.add(update(member, BLOCKED_AT + " = :was",
                        (line == null ? "" : "SET " + LIFTED_BY + " = :line ") + "REMOVE " + BLOCKED_AT, values));
            }
            return !items.isEmpty() && write(db, items);
        }

        /** Undo's writes, for its own transaction: the block {@code line}'s marking lifted is back, with the coach's answer. */
        List<TransactWriteItem> restoreItems(Family family, String line, Instant now) {
            List<TransactWriteItem> items = new ArrayList<>();
            for (Member member : family.members()) {
                Map<String, AttributeValue> values = new HashMap<>(copied(family));
                values.put(":at", FamilyItems.dynamoString(now.toString()));
                boolean lifted = line.equals(member.liftedBy());
                if (lifted) {
                    values.put(":line", FamilyItems.dynamoString(line));
                }
                items.add(update(member, lifted ? LIFTED_BY + " = :line" : "attribute_exists(SK) AND attribute_not_exists(" + BLOCKED_AT + ")",
                        "SET " + BLOCKED_AT + " = :at" + copiedSet(family) + " REMOVE " + LIFTED_BY, values));
            }
            return items;
        }

        /** Approves one skater, with the family's block if it has one and this skater doesn't. False: something changed since. */
        boolean approve(Family family, String studentId) {
            Member approved = family.members().stream().filter(member -> member.studentId().equals(studentId)).findFirst().orElseThrow();
            Map<String, AttributeValue> values = new HashMap<>(Map.of(":active", FamilyItems.dynamoString(StudentStatus.ACTIVE.name())));
            String set = "SET studentStatus = :active";
            List<TransactWriteItem> items = new ArrayList<>();
            if (family.blocked() && approved.blockedAt() == null) {
                Member blocked = family.blockedMember().orElseThrow();
                AttributeValue at = FamilyItems.dynamoString(blocked.blockedAt().toString());
                values.put(":at", at);
                values.putAll(copied(family));
                set += ", " + BLOCKED_AT + " = :at" + copiedSet(family);
                items.add(TransactWriteItem.builder().conditionCheck(ConditionCheck.builder().tableName(table)
                        .key(FamilyItems.studentKey(coachId, blocked.studentId())).conditionExpression(BLOCKED_AT + " = :at")
                        .expressionAttributeValues(Map.of(":at", at)).build()).build());
            }
            items.add(update(approved, "attribute_exists(SK)", set, values));
            return write(db, items);
        }

        /** Records the coach's answer, once per block. False if the block was lifted or answered since it was read. */
        public boolean answer(Family family, BookingBlockAnswer answer) {
            List<TransactWriteItem> items = new ArrayList<>();
            for (Member member : family.members()) {
                if (member.blockedAt() != null) {
                    items.add(update(member, BLOCKED_AT + " = :was AND attribute_not_exists(" + ANSWER + ")", "SET " + ANSWER + " = :answer",
                            Map.of(":was", FamilyItems.dynamoString(member.blockedAt().toString()), ":answer", FamilyItems.dynamoString(answer.name()))));
                }
            }
            return !items.isEmpty() && write(db, items);
        }

        private TransactWriteItem update(Member member, String condition, String expression, Map<String, AttributeValue> values) {
            return TransactWriteItem.builder().update(Update.builder().tableName(table).key(FamilyItems.studentKey(coachId, member.studentId()))
                    .conditionExpression(condition).updateExpression(expression).expressionAttributeValues(values).build()).build();
        }

        private TransactWriteItem stillOwed(String key) {
            Map<String, AttributeValue> values = new HashMap<>(Map.of(":unpaid", FamilyItems.dynamoString("UNPAID")));
            String condition = "attribute_exists(SK) AND (attribute_not_exists(paymentStatus) OR paymentStatus = :unpaid)";
            if (!key.startsWith(CancellationItems.LINE)) {
                condition += " AND seatStatus IN (:in, :no)";
                values.put(":in", FamilyItems.dynamoString(Seat.Status.CHECKED_IN.name()));
                values.put(":no", FamilyItems.dynamoString(Seat.Status.NO_SHOW.name()));
            }
            return TransactWriteItem.builder().conditionCheck(ConditionCheck.builder().tableName(table).key(FamilyItems.key("COACH#" + coachId, key))
                    .conditionExpression(condition).expressionAttributeValues(values).build()).build();
        }

        private List<Map<String, AttributeValue>> query(QueryRequest.Builder request) {
            List<Map<String, AttributeValue>> out = new ArrayList<>();
            Map<String, AttributeValue> start = null;
            do {
                QueryResponse response = db.query(request.tableName(table).exclusiveStartKey(start).build());
                out.addAll(response.items());
                start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
            } while (start != null);
            return out;
        }
    }

    // ------------------------------------------------------------------ helpers

    /** The family's days and answer, the same on every skater's record. */
    private static String copiedSet(Family family) {
        return (family.days() == null ? "" : ", " + DAYS + " = :days") + (family.answer() == null ? "" : ", " + ANSWER + " = :answer");
    }

    private static Map<String, AttributeValue> copied(Family family) {
        Map<String, AttributeValue> values = new HashMap<>();
        if (family.days() != null) {
            values.put(":days", AttributeValue.fromN(Integer.toString(family.days())));
        }
        if (family.answer() != null) {
            values.put(":answer", FamilyItems.dynamoString(family.answer().name()));
        }
        return values;
    }

    private static Member member(Map<String, AttributeValue> item) {
        String blockedAt = FamilyItems.readString(item, BLOCKED_AT);
        String answer = FamilyItems.readString(item, ANSWER);
        return new Member(FamilyItems.readString(item, "studentId"), DisplayName.of(FamilyItems.readString(item, "studentName")),
                StudentStatus.ACTIVE.name().equals(FamilyItems.readString(item, "studentStatus")), blockedAt == null ? null : Instant.parse(blockedAt),
                item.containsKey(DAYS) ? Integer.valueOf(item.get(DAYS).n()) : null,
                answer == null ? null : BookingBlockAnswer.valueOf(answer), FamilyItems.readString(item, EMAILED_AT),
                FamilyItems.readString(item, LIFTED_BY));
    }

    /** An attended lesson, a no-show or a late cancellation, unpaid (decision 7). */
    private static boolean owed(Map<String, AttributeValue> item) {
        if (item == null || item.isEmpty()) {
            return false;
        }
        String payment = FamilyItems.readString(item, "paymentStatus");
        if (item.get("SK").s().startsWith(CancellationItems.LINE)) {
            return "UNPAID".equals(payment);
        }
        String seat = FamilyItems.readString(item, "seatStatus");
        return (payment == null || "UNPAID".equals(payment))
                && (Seat.Status.CHECKED_IN.name().equals(seat) || Seat.Status.NO_SHOW.name().equals(seat));
    }

    private static Instant endsAt(Map<String, AttributeValue> item, ZoneId coachZone) {
        if (item.get("SK").s().startsWith(CancellationItems.LINE)) {
            CancellationLine line = CancellationItems.lineFrom(item);
            return line.endsAt(coachZone);
        }
        return SeatItems.seat(item).endsAt();
    }

    /** False if a condition failed, so nothing was written; anything else that stops the transaction is thrown. */
    static boolean write(DynamoDbClient db, List<TransactWriteItem> items) {
        try {
            db.transactWriteItems(TransactWriteItemsRequest.builder().transactItems(items).build());
            return true;
        } catch (TransactionCanceledException error) {
            if (!error.hasCancellationReasons() || error.cancellationReasons().stream().noneMatch(reason -> "ConditionalCheckFailed".equals(reason.code()))) {
                throw error;
            }
            return false;
        }
    }
}
