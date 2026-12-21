package com.bladebook.core.data;

import com.bladebook.core.domain.BlockTemplate;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.IceType;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.ScheduleBlock;
import com.bladebook.core.domain.ScheduleChange;
import com.bladebook.core.domain.Seat;
import com.bladebook.core.domain.TempSchedule;
import com.bladebook.core.domain.WeeklySchedule;
import software.amazon.awssdk.services.dynamodb.DynamoDbClient;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.ConditionCheck;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.Delete;
import software.amazon.awssdk.services.dynamodb.model.DeleteItemRequest;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.Put;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryRequest;
import software.amazon.awssdk.services.dynamodb.model.QueryResponse;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.TransactionCanceledException;
import software.amazon.awssdk.services.dynamodb.model.UpdateItemRequest;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * The coach's schedule and lesson times, all in the coach's own partition (ADR-MASTER sections 3, 6, 7):
 * {@code SCHEDULE#DEFAULT}, {@code SCHEDULE#DATE#<date>} and {@code SCHEDULE#TEMP#<tempId>} (time off and special
 * schedules, Batch 6),
 * {@code LESSON#<date>#<startTime>}, and, read only, the {@code SEAT#} items booking writes.
 *
 * <p>Lesson-time writes are conditional, so nothing a family has done since the read is undone: a time
 * is added only if it doesn't exist, and removed or replaced only while still in the status it was read
 * in. A write whose condition fails is skipped and counted.
 */
public final class ScheduleRepository {

    /** What {@link #apply} did. {@code skipped}: writes whose condition failed because the time changed since it was read. */
    public record Applied(int added, int removed, int replaced, int skipped) {
    }

    static final String DEFAULT = "SCHEDULE#DEFAULT";
    static final String DATE = "SCHEDULE#DATE#";
    static final String LESSON = "LESSON#";
    /** TransactWriteItems takes at most 100 writes. */
    static final int CHUNK = 100;

    private static final Map<DayOfWeek, String> DAY_KEYS = new EnumMap<>(Map.of(
            DayOfWeek.SUNDAY, "SUN", DayOfWeek.MONDAY, "MON", DayOfWeek.TUESDAY, "TUE", DayOfWeek.WEDNESDAY, "WED",
            DayOfWeek.THURSDAY, "THU", DayOfWeek.FRIDAY, "FRI", DayOfWeek.SATURDAY, "SAT"));

    private final TenantClients clients;
    private final String table;

    public ScheduleRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    /** The change batches in this coach's partition, on the same table. */
    public ChangeBatchRepository changeBatches() {
        return new ChangeBatchRepository(clients, table);
    }

    // ------------------------------------------------------- default schedule

    public Optional<WeeklySchedule> findDefault(AccessContext ctx) {
        Map<String, AttributeValue> item = db(ctx).getItem(GetItemRequest.builder().tableName(table).consistentRead(true)
                .key(key(ctx, DEFAULT)).build()).item();
        if (item == null || item.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(weekly(item));
    }

    /** The {@code SCHEDULE#DEFAULT} item as a schedule. Also read on the family path, for block names. */
    static WeeklySchedule weekly(Map<String, AttributeValue> item) {
        Map<DayOfWeek, List<ScheduleBlock>> days = new EnumMap<>(DayOfWeek.class);
        Map<String, AttributeValue> stored = item.containsKey("days") ? item.get("days").m() : Map.of();
        DAY_KEYS.forEach((day, dayKey) -> {
            if (stored.containsKey(dayKey)) {
                days.put(day, blocks(stored.get(dayKey)));
            }
        });
        return new WeeklySchedule(days, Long.parseLong(item.get("scheduleVersion").n()));
    }

    /**
     * Stores the default schedule. {@code schedule.scheduleVersion()} must be one above the version the
     * coach's editor read (1 for the first save), so a save from a stale window is refused.
     *
     * @throws DomainException CONFLICT if the stored version isn't the one before
     */
    public void saveDefault(AccessContext ctx, WeeklySchedule schedule) {
        Map<String, AttributeValue> item = new HashMap<>(key(ctx, DEFAULT));
        Map<String, AttributeValue> days = new LinkedHashMap<>();
        DAY_KEYS.forEach((day, dayKey) -> {
            if (!schedule.blocksOn(day).isEmpty()) {
                days.put(dayKey, blocksAttr(schedule.blocksOn(day)));
            }
        });
        item.put("days", AttributeValue.fromM(days));
        item.put("scheduleVersion", dynamoNumber(schedule.scheduleVersion()));
        PutItemRequest.Builder put = PutItemRequest.builder().tableName(table).item(item);
        if (schedule.scheduleVersion() <= 1) {
            put.conditionExpression("attribute_not_exists(SK)");
        } else {
            put.conditionExpression("scheduleVersion = :prev")
                    .expressionAttributeValues(Map.of(":prev", dynamoNumber(schedule.scheduleVersion() - 1)));
        }
        try {
            db(ctx).putItem(put.build());
        } catch (ConditionalCheckFailedException error) {
            throw DomainException.conflict("Your schedule changed in another window. Reload the page and try again.");
        }
    }

    // --------------------------------------------------------- date overrides

    /** Every {@code SCHEDULE#DATE#} item from {@code from} to {@code to}, by date. An empty list means no lessons. */
    public Map<LocalDate, List<ScheduleBlock>> overrides(AccessContext ctx, LocalDate from, LocalDate to) {
        Map<LocalDate, List<ScheduleBlock>> out = new HashMap<>();
        for (Map<String, AttributeValue> item : query(ctx, DATE + from, DATE + to)) {
            LocalDate date = LocalDate.parse(item.get("SK").s().substring(DATE.length()));
            out.put(date, item.containsKey("blocks") ? blocks(item.get("blocks")) : List.of());
        }
        return out;
    }

    // ------------------------------------------- time off and special schedules

    static final String TEMP = "SCHEDULE#TEMP#";
    /** Date items per transaction: TransactWriteItems takes 100 (ADR-MASTER section 6 chunks past 99 days). */
    static final int DATE_CHUNK = 99;

    /** Every time off and special schedule, by start date. */
    public List<TempSchedule> temps(AccessContext ctx) {
        List<TempSchedule> out = new ArrayList<>();
        for (Map<String, AttributeValue> item : query(ctx, TEMP, TEMP + "~")) {
            out.add(tempFrom(item));
        }
        out.sort(java.util.Comparator.comparing(TempSchedule::startDate));
        return out;
    }

    public Optional<TempSchedule> temp(AccessContext ctx, String tempId) {
        Map<String, AttributeValue> item = db(ctx).getItem(GetItemRequest.builder().tableName(table).consistentRead(true)
                .key(key(ctx, TempSchedule.key(tempId))).build()).item();
        return item == null || item.isEmpty() ? Optional.empty() : Optional.of(tempFrom(item));
    }

    /**
     * Saves time off or a special schedule: on an edit, the old version's date items the new one no longer has go first
     * (only those still carrying its {@code tempId}); then one date item per date, up to 99 per transaction, each written
     * only where no other one already has the date or it's this one's (an edited date is overwritten in place, never
     * missing part-way); then the header, last (ADR-MASTER section 6).
     *
     * @param previous the version opened for editing, or {@code null} for a new one
     * @throws DomainException CONFLICT if another time off or special schedule took one of the dates meanwhile
     */
    public void saveTemp(AccessContext ctx, TempSchedule temp, TempSchedule previous) {
        if (previous != null) {
            for (LocalDate date : previous.dates()) {
                if (temp.dateBlocks().containsKey(date)) {
                    continue; // rewritten in place below
                }
                try {
                    db(ctx).deleteItem(DeleteItemRequest.builder().tableName(table).key(key(ctx, DATE + date))
                            .conditionExpression("tempId = :id").expressionAttributeValues(Map.of(":id", dynamoString(previous.tempId()))).build());
                } catch (ConditionalCheckFailedException gone) {
                    // Already gone or someone else's: nothing to remove.
                }
            }
        }
        List<TransactWriteItem> writes = new ArrayList<>();
        temp.dateBlocks().entrySet().stream().sorted(Map.Entry.comparingByKey()).forEach(entry -> {
            Map<String, AttributeValue> item = new HashMap<>(key(ctx, DATE + entry.getKey()));
            item.put("blocks", blocksAttr(entry.getValue()));
            item.put("tempId", dynamoString(temp.tempId()));
            writes.add(TransactWriteItem.builder().put(Put.builder().tableName(table).item(item)
                    .conditionExpression("attribute_not_exists(SK) OR tempId = :id")
                    .expressionAttributeValues(Map.of(":id", dynamoString(temp.tempId()))).build()).build());
        });
        for (int chunkStart = 0; chunkStart < writes.size(); chunkStart += DATE_CHUNK) {
            try {
                db(ctx).transactWriteItems(TransactWriteItemsRequest.builder()
                        .transactItems(writes.subList(chunkStart, Math.min(writes.size(), chunkStart + DATE_CHUNK))).build());
            } catch (TransactionCanceledException error) {
                throw DomainException.conflict("Another time off or special schedule was saved on these dates. Reload the page and try again.");
            }
        }
        db(ctx).putItem(PutItemRequest.builder().tableName(table).item(tempItem(ctx, temp)).build());
    }

    /**
     * Deletes time off or a special schedule: its date items (only those still carrying its {@code tempId}) first,
     * then its header (ADR-MASTER section 6). The weekly schedule applies to those dates again.
     */
    public void deleteTemp(AccessContext ctx, TempSchedule temp) {
        for (LocalDate date : temp.dates()) {
            try {
                db(ctx).deleteItem(DeleteItemRequest.builder().tableName(table).key(key(ctx, DATE + date))
                        .conditionExpression("tempId = :id").expressionAttributeValues(Map.of(":id", dynamoString(temp.tempId()))).build());
            } catch (ConditionalCheckFailedException gone) {
                // Already gone or someone else's: nothing to remove.
            }
        }
        db(ctx).deleteItem(DeleteItemRequest.builder().tableName(table).key(key(ctx, temp.key())).build());
    }

    private static Map<String, AttributeValue> tempItem(AccessContext ctx, TempSchedule temp) {
        Map<String, AttributeValue> item = new HashMap<>(key(ctx, temp.key()));
        item.put("tempId", dynamoString(temp.tempId()));
        item.put("tempKind", dynamoString(temp.kind().name()));
        item.put("scheduleName", dynamoString(temp.name()));
        item.put("startDate", dynamoString(temp.startDate().toString()));
        item.put("endDate", dynamoString(temp.endDate().toString()));
        List<AttributeValue> templates = new ArrayList<>();
        for (BlockTemplate template : temp.templates()) {
            Map<String, AttributeValue> templateItem = new HashMap<>();
            templateItem.put("seq", dynamoNumber(template.seq()));
            templateItem.put("blockName", dynamoString(template.name()));
            templateItem.put("startTime", dynamoString(template.startTime().toString()));
            templateItem.put("endTime", dynamoString(template.effectiveEnd().toString()));
            templateItem.put("lessonMinutes", dynamoNumber(template.lessonMinutes()));
            templateItem.put("priceMinor", dynamoNumber(template.priceMinor()));
            templateItem.put("maxSkaters", dynamoNumber(template.maxSkaters()));
            templateItem.put("iceType", dynamoString(template.iceType().name()));
            Map<String, AttributeValue> off = new HashMap<>();
            temp.off().getOrDefault(template.seq(), Map.of()).forEach((date, times) ->
                    off.put(date.toString(), AttributeValue.fromL(times.stream().sorted()
                            .map(offTime -> dynamoString(offTime.toString())).toList())));
            templateItem.put("off", AttributeValue.fromM(off));
            templates.add(AttributeValue.fromM(templateItem));
        }
        item.put("templates", AttributeValue.fromL(templates));
        return item;
    }

    private static TempSchedule tempFrom(Map<String, AttributeValue> item) {
        List<BlockTemplate> templates = new ArrayList<>();
        Map<Integer, Map<LocalDate, java.util.Set<LocalTime>>> off = new HashMap<>();
        if (item.containsKey("templates")) {
            for (AttributeValue value : item.get("templates").l()) {
                Map<String, AttributeValue> templateItem = value.m();
                int seq = readInt(templateItem, "seq");
                templates.add(new BlockTemplate(seq, templateItem.get("blockName").s(),
                        LocalTime.parse(templateItem.get("startTime").s()), LocalTime.parse(templateItem.get("endTime").s()),
                        readInt(templateItem, "lessonMinutes"), readInt(templateItem, "priceMinor"), readInt(templateItem, "maxSkaters"),
                        IceType.valueOf(templateItem.get("iceType").s()), java.util.Set.of(), Map.of()));
                Map<LocalDate, java.util.Set<LocalTime>> byDate = new HashMap<>();
                templateItem.getOrDefault("off", AttributeValue.fromM(Map.of())).m().forEach((dateText, times) ->
                        byDate.put(LocalDate.parse(dateText), new java.util.HashSet<>(times.l().stream().map(timeValue -> LocalTime.parse(timeValue.s())).toList())));
                off.put(seq, byDate);
            }
        }
        return new TempSchedule(item.get("tempId").s(), TempSchedule.Kind.valueOf(item.get("tempKind").s()),
                item.get("scheduleName").s(),
                LocalDate.parse(item.get("startDate").s()), LocalDate.parse(item.get("endDate").s()), templates, off);
    }

    // ----------------------------------------------------------- lesson times

    /** Lesson times from {@code from} to {@code to} inclusive, in key order. */
    public List<LessonTime> lessonTimes(AccessContext ctx, LocalDate from, LocalDate to) {
        List<LessonTime> out = new ArrayList<>();
        for (Map<String, AttributeValue> item : query(ctx, LESSON + from, LESSON + to + "#~")) {
            out.add(lessonFrom(item));
        }
        return out;
    }

    /**
     * The seats from {@code from} to {@code to} inclusive, in key order: who is booked, for the coach's calendars.
     * A separate {@code SEAT#} prefix keeps them out of the lesson-time query (ADR-031 decision 2).
     */
    public List<Seat> seats(AccessContext ctx, LocalDate from, LocalDate to) {
        List<Seat> out = new ArrayList<>();
        for (Map<String, AttributeValue> item : query(ctx, SeatItems.SEAT + from, SeatItems.SEAT + to + "#~")) {
            out.add(SeatItems.seat(item));
        }
        return out;
    }

    /** Carries out a plan's adds, removes and replaces, each under its condition, up to 100 per transaction. */
    public Applied apply(AccessContext ctx, ScheduleChange plan) {
        int[] done = new int[4]; // added, removed, replaced, skipped
        List<Write> writes = new ArrayList<>();
        for (LessonTime lessonTime : plan.add()) {
            writes.add(new Write(0, TransactWriteItem.builder().put(Put.builder().tableName(table).item(lessonItem(ctx, lessonTime))
                    .conditionExpression("attribute_not_exists(SK)").build()).build()));
        }
        for (LessonTime lessonTime : plan.remove()) {
            writes.add(new Write(1, TransactWriteItem.builder().delete(Delete.builder().tableName(table)
                    .key(key(ctx, lessonTime.key())).conditionExpression("lessonStatus = :s")
                    .expressionAttributeValues(Map.of(":s", dynamoString(lessonTime.lessonStatus().name()))).build()).build()));
        }
        for (LessonTime lessonTime : plan.replace()) {
            writes.add(new Write(2, TransactWriteItem.builder().put(Put.builder().tableName(table).item(lessonItem(ctx, lessonTime))
                    .conditionExpression("lessonStatus = :s")
                    .expressionAttributeValues(Map.of(":s", dynamoString(LessonTime.Status.OPEN.name()))).build()).build()));
        }
        for (int chunkStart = 0; chunkStart < writes.size(); chunkStart += CHUNK) {
            List<Write> chunk = writes.subList(chunkStart, Math.min(writes.size(), chunkStart + CHUNK));
            try {
                db(ctx).transactWriteItems(TransactWriteItemsRequest.builder()
                        .transactItems(chunk.stream().map(write -> write.item).toList()).build());
                chunk.forEach(write -> done[write.kind]++);
            } catch (TransactionCanceledException error) {
                // Something changed since the read: write this chunk one at a time, skipping what no longer fits.
                for (Write write : chunk) {
                    done[one(ctx, write.item) ? write.kind : 3]++;
                }
            }
        }
        return new Applied(done[0], done[1], done[2], done[3]);
    }

    private record Write(int kind, TransactWriteItem item) {
    }

    /** What {@link #roll} did: times added, and whether some date's schedule changed since it was read (none put on it). */
    public record Rolled(int added, boolean stale) {
    }

    /**
     * The lesson roller's adds (ADR-MASTER section 14), one date at a time, each in a transaction with a check that the
     * schedule it was planned from is still as read: the date's {@code SCHEDULE#DATE#} item with the same blocks, or no
     * such item and {@code SCHEDULE#DEFAULT} at {@code defaultVersion} ({@code null}: none). So a time a schedule change
     * has just removed is never put back from an older read. A date whose check or put fails gets nothing; it's reported
     * {@code stale}.
     */
    public Rolled roll(AccessContext ctx, List<LessonTime> add, Long defaultVersion, Map<LocalDate, List<ScheduleBlock>> overrides) {
        Map<LocalDate, List<LessonTime>> byDate = new java.util.TreeMap<>();
        add.forEach(lessonTime -> byDate.computeIfAbsent(lessonTime.lessonDate(), ignored -> new ArrayList<>()).add(lessonTime));
        int added = 0;
        boolean stale = false;
        for (Map.Entry<LocalDate, List<LessonTime>> entry : byDate.entrySet()) {
            List<TransactWriteItem> checks = plannedFrom(ctx, entry.getKey(), defaultVersion, overrides.get(entry.getKey()));
            List<LessonTime> times = entry.getValue();
            int chunk = CHUNK - checks.size();
            for (int chunkStart = 0; chunkStart < times.size(); chunkStart += chunk) {
                List<TransactWriteItem> items = new ArrayList<>(checks);
                times.subList(chunkStart, Math.min(times.size(), chunkStart + chunk))
                        .forEach(lessonTime -> items.add(TransactWriteItem.builder()
                                .put(Put.builder().tableName(table).item(lessonItem(ctx, lessonTime))
                                        .conditionExpression("attribute_not_exists(SK)").build()).build()));
                try {
                    db(ctx).transactWriteItems(TransactWriteItemsRequest.builder().transactItems(items).build());
                    added += items.size() - checks.size();
                } catch (TransactionCanceledException ex) {
                    if (!ex.hasCancellationReasons() || ex.cancellationReasons().stream().noneMatch(reason -> "ConditionalCheckFailed".equals(reason.code()))) {
                        throw ex;
                    }
                    stale = true;
                    break;
                }
            }
        }
        return new Rolled(added, stale);
    }

    /** The checks that a date's schedule is still the one read. */
    private List<TransactWriteItem> plannedFrom(AccessContext ctx, LocalDate date, Long defaultVersion, List<ScheduleBlock> override) {
        List<TransactWriteItem> out = new ArrayList<>();
        if (override != null) {
            out.add(TransactWriteItem.builder().conditionCheck(ConditionCheck.builder().tableName(table).key(key(ctx, DATE + date))
                    .conditionExpression("blocks = :b").expressionAttributeValues(Map.of(":b", blocksAttr(override))).build()).build());
            return out;
        }
        out.add(TransactWriteItem.builder().conditionCheck(ConditionCheck.builder().tableName(table).key(key(ctx, DATE + date))
                .conditionExpression("attribute_not_exists(SK)").build()).build());
        ConditionCheck.Builder weekly = ConditionCheck.builder().tableName(table).key(key(ctx, DEFAULT));
        if (defaultVersion == null) {
            weekly.conditionExpression("attribute_not_exists(SK)");
        } else {
            weekly.conditionExpression("scheduleVersion = :v").expressionAttributeValues(Map.of(":v", dynamoNumber(defaultVersion)));
        }
        out.add(TransactWriteItem.builder().conditionCheck(weekly.build()).build());
        return out;
    }

    /** One conditional write. False if its condition failed. */
    private boolean one(AccessContext ctx, TransactWriteItem write) {
        try {
            if (write.put() != null) {
                db(ctx).putItem(PutItemRequest.builder().tableName(table).item(write.put().item())
                        .conditionExpression(write.put().conditionExpression())
                        .expressionAttributeValues(write.put().expressionAttributeValues().isEmpty() ? null : write.put().expressionAttributeValues())
                        .build());
            } else {
                db(ctx).deleteItem(DeleteItemRequest.builder().tableName(table).key(write.delete().key())
                        .conditionExpression(write.delete().conditionExpression())
                        .expressionAttributeValues(write.delete().expressionAttributeValues()).build());
            }
            return true;
        } catch (ConditionalCheckFailedException error) {
            return false;
        }
    }

    // ---------------------------------------------------------------- mapping

    static AttributeValue blocksAttr(List<ScheduleBlock> blocks) {
        List<AttributeValue> out = new ArrayList<>();
        for (ScheduleBlock block : blocks) {
            Map<String, AttributeValue> item = new HashMap<>();
            item.put("seq", dynamoNumber(block.seq()));
            if (block.blockName() != null) {
                item.put("blockName", dynamoString(block.blockName()));
            }
            item.put("startTime", dynamoString(block.startTime().toString()));
            item.put("endTime", dynamoString(block.endTime().toString()));
            item.put("lessonMinutes", dynamoNumber(block.lessonMinutes()));
            item.put("priceMinor", dynamoNumber(block.priceMinor()));
            item.put("missedLessonFeeMinor", dynamoNumber(block.missedLessonFeeMinor()));
            item.put("maxSkaters", dynamoNumber(block.maxSkaters()));
            item.put("iceType", dynamoString(block.iceType().name()));
            out.add(AttributeValue.fromM(item));
        }
        return AttributeValue.fromL(out);
    }

    static List<ScheduleBlock> blocks(AttributeValue list) {
        List<ScheduleBlock> out = new ArrayList<>();
        for (AttributeValue value : list.l()) {
            Map<String, AttributeValue> item = value.m();
            out.add(new ScheduleBlock(readInt(item, "seq"), item.containsKey("blockName") ? item.get("blockName").s() : null,
                    LocalTime.parse(item.get("startTime").s()), LocalTime.parse(item.get("endTime").s()), readInt(item, "lessonMinutes"),
                    readInt(item, "priceMinor"), readInt(item, "missedLessonFeeMinor"), readInt(item, "maxSkaters"),
                    IceType.valueOf(item.get("iceType").s())));
        }
        return out;
    }

    static Map<String, AttributeValue> lessonItem(AccessContext ctx, LessonTime lessonTime) {
        Map<String, AttributeValue> item = new HashMap<>(key(ctx, lessonTime.key()));
        item.put("lessonStatus", dynamoString(lessonTime.lessonStatus().name()));
        item.put("lessonDate", dynamoString(lessonTime.lessonDate().toString()));
        item.put("startTime", dynamoString(lessonTime.startTime().toString()));
        item.put("startsAtUtc", dynamoString(lessonTime.startsAtUtc().toString()));
        item.put("coachTz", dynamoString(lessonTime.coachTz()));
        item.put("durationMinutes", dynamoNumber(lessonTime.durationMinutes()));
        item.put("priceMinor", dynamoNumber(lessonTime.priceMinor()));
        item.put("currency", dynamoString(lessonTime.currency()));
        item.put("missedLessonFeeMinor", dynamoNumber(lessonTime.missedLessonFeeMinor()));
        item.put("requiredNoticeHours", dynamoNumber(lessonTime.requiredNoticeHours()));
        item.put("maxSkaters", dynamoNumber(lessonTime.maxSkaters()));
        item.put("seatsTaken", dynamoNumber(lessonTime.seatsTaken()));
        item.put("shareCount", dynamoNumber(0));
        item.put("blockSeq", dynamoNumber(lessonTime.blockSeq()));
        item.put("iceType", dynamoString(lessonTime.iceType().name()));
        item.put("scheduleVersion", dynamoNumber(lessonTime.scheduleVersion()));
        return item;
    }

    static LessonTime lessonFrom(Map<String, AttributeValue> item) {
        return new LessonTime(LocalDate.parse(item.get("lessonDate").s()), LocalTime.parse(item.get("startTime").s()),
                Instant.parse(item.get("startsAtUtc").s()), item.get("coachTz").s(), readInt(item, "durationMinutes"), readInt(item, "priceMinor"),
                item.get("currency").s(), readInt(item, "missedLessonFeeMinor"), readInt(item, "requiredNoticeHours"), readInt(item, "maxSkaters"),
                readInt(item, "seatsTaken"), readInt(item, "blockSeq"), IceType.valueOf(item.get("iceType").s()),
                Long.parseLong(item.get("scheduleVersion").n()), LessonTime.Status.valueOf(item.get("lessonStatus").s()),
                item.containsKey("shareCount") ? readInt(item, "shareCount") : 0,
                item.containsKey("joinOrder") ? item.get("joinOrder").l().stream().map(AttributeValue::s).toList() : List.of());
    }

    // ---------------------------------------------------------------- helpers

    private List<Map<String, AttributeValue>> query(AccessContext ctx, String from, String to) {
        List<Map<String, AttributeValue>> out = new ArrayList<>();
        Map<String, AttributeValue> start = null;
        do {
            QueryResponse response = db(ctx).query(QueryRequest.builder().tableName(table).consistentRead(true)
                    .keyConditionExpression("PK = :pk AND SK BETWEEN :a AND :b")
                    .expressionAttributeValues(Map.of(":pk", dynamoString(ctx.partitionKey()), ":a", dynamoString(from), ":b", dynamoString(to)))
                    .exclusiveStartKey(start).build());
            out.addAll(response.items());
            start = response.hasLastEvaluatedKey() && !response.lastEvaluatedKey().isEmpty() ? response.lastEvaluatedKey() : null;
        } while (start != null);
        return out;
    }

    // ------------------------------------------------------------------ the schedule-change lease

    /**
     * The coach's schedule-change lease: one run of the schedule change at a time, so one save's lessons all go in one
     * batch and each family gets one email (owner, 2026-11-23; {@code docs/tla/ScheduleApply.tla}).
     */
    static final String LEASE = "SCHEDULE#APPLYING";

    /**
     * A lease older than this was left by a run that stopped: {@code consumer-schedule-change} times out after 5 minutes
     * (infra/lib/consumers.ts), and the holder renews it on each pass.
     */
    public static final java.time.Duration LEASE_ABANDONED = java.time.Duration.ofMinutes(6);

    /**
     * Takes the lease for {@code runId} if it's free, already this run's (a retry of the same event), or abandoned.
     * Otherwise asks the holder to run again, which it does before letting go, and returns {@code false}: the holder's
     * next pass reads the schedule afresh, so this run's change is applied there.
     */
    public boolean takeLease(AccessContext ctx, String runId, Instant now) {
        for (int attempt = 0; attempt < 3; attempt++) {
            try {
                db(ctx).updateItem(UpdateItemRequest.builder().tableName(table).key(key(ctx, LEASE))
                        .conditionExpression("attribute_not_exists(holder) OR holder = :me OR leasedAt <= :stale")
                        .updateExpression("SET holder = :me, leasedAt = :now REMOVE rerun")
                        .expressionAttributeValues(Map.of(":me", dynamoString(runId), ":now", dynamoString(NotifyRepository.sortable(now)),
                                ":stale", dynamoString(NotifyRepository.sortable(now.minus(LEASE_ABANDONED))))).build());
                return true;
            } catch (ConditionalCheckFailedException held) {
                try {
                    db(ctx).updateItem(UpdateItemRequest.builder().tableName(table).key(key(ctx, LEASE))
                            .conditionExpression("attribute_exists(holder) AND holder <> :me AND leasedAt > :stale")
                            .updateExpression("SET rerun = :t")
                            .expressionAttributeValues(Map.of(":me", dynamoString(runId), ":t", AttributeValue.fromBool(true),
                                    ":stale", dynamoString(NotifyRepository.sortable(now.minus(LEASE_ABANDONED))))).build());
                    return false;
                } catch (ConditionalCheckFailedException letGo) {
                    // released or abandoned meanwhile: try to take it again
                }
            }
        }
        throw new IllegalStateException("the schedule-change lease kept changing hands");
    }

    /**
     * After a pass: lets the lease go, unless another run asked for a rerun, in which case the request is cleared, the
     * lease renewed, and {@code true} returned so the caller makes another pass.
     */
    public boolean releaseOrRerun(AccessContext ctx, String runId, Instant now) {
        try {
            db(ctx).deleteItem(DeleteItemRequest.builder().tableName(table).key(key(ctx, LEASE))
                    .conditionExpression("holder = :me AND attribute_not_exists(rerun)")
                    .expressionAttributeValues(Map.of(":me", dynamoString(runId))).build());
            return false;
        } catch (ConditionalCheckFailedException rerunOrTaken) {
            try {
                db(ctx).updateItem(UpdateItemRequest.builder().tableName(table).key(key(ctx, LEASE))
                        .conditionExpression("holder = :me AND attribute_exists(rerun)")
                        .updateExpression("SET leasedAt = :now REMOVE rerun")
                        .expressionAttributeValues(Map.of(":me", dynamoString(runId), ":now", dynamoString(NotifyRepository.sortable(now)))).build());
                return true;
            } catch (ConditionalCheckFailedException taken) {
                return false; // abandoned and taken by another run, which reads afresh
            }
        }
    }

    /** Lets the lease go after a pass failed; the failed event's retry takes it again and reads afresh. */
    public void releaseLease(AccessContext ctx, String runId) {
        try {
            db(ctx).deleteItem(DeleteItemRequest.builder().tableName(table).key(key(ctx, LEASE))
                    .conditionExpression("holder = :me").expressionAttributeValues(Map.of(":me", dynamoString(runId))).build());
        } catch (ConditionalCheckFailedException notOurs) {
            // taken over meanwhile
        }
    }

    private DynamoDbClient db(AccessContext ctx) {
        return clients.clientFor(ctx);
    }

    private static Map<String, AttributeValue> key(AccessContext ctx, String sk) {
        return Map.of("PK", dynamoString(ctx.partitionKey()), "SK", dynamoString(sk));
    }

    private static AttributeValue dynamoString(String value) {
        return AttributeValue.fromS(value);
    }

    private static AttributeValue dynamoNumber(long value) {
        return AttributeValue.fromN(Long.toString(value));
    }

    private static int readInt(Map<String, AttributeValue> item, String name) {
        return Integer.parseInt(item.get(name).n());
    }
}
