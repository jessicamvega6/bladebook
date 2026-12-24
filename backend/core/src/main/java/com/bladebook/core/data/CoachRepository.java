package com.bladebook.core.data;

import com.bladebook.core.domain.BusinessEmails;
import com.bladebook.core.domain.CoachCode;
import com.bladebook.core.domain.CoachEmails;
import com.bladebook.core.domain.CoachProfile;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.LatePaymentSettings;
import com.bladebook.core.domain.PaymentTypes;
import com.bladebook.core.domain.PaymentTypes.Type;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;
import software.amazon.awssdk.services.dynamodb.model.CancellationReason;
import software.amazon.awssdk.services.dynamodb.model.ConditionalCheckFailedException;
import software.amazon.awssdk.services.dynamodb.model.Delete;
import software.amazon.awssdk.services.dynamodb.model.GetItemRequest;
import software.amazon.awssdk.services.dynamodb.model.Put;
import software.amazon.awssdk.services.dynamodb.model.PutItemRequest;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItem;
import software.amazon.awssdk.services.dynamodb.model.TransactWriteItemsRequest;
import software.amazon.awssdk.services.dynamodb.model.TransactionCanceledException;
import software.amazon.awssdk.services.dynamodb.model.Update;

import java.time.Instant;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * The coach profile ({@code COACH#<coachId> / PROFILE}) and the coach code ({@code CODE#<code> / CODE}).
 *
 * <p>Every method takes the caller's {@link AccessContext} and touches only that coach's partition,
 * plus the {@code CODE#} item, which it only writes: {@code coach-tenant} can't read {@code CODE#}
 * and may write only {@code PK}, {@code SK}, {@code coachId}, {@code coachFirstName},
 * {@code coachLastName} and {@code profilePhotoKey} there (ADR-MASTER section 16). Nothing here
 * asks for return values.
 */
public final class CoachRepository {

    /** Another coach already has this code. The caller picks a new one and tries again. */
    public static final class CodeTakenException extends RuntimeException {
        private static final long serialVersionUID = 1L;

        CodeTakenException() {
            super("coach code already in use");
        }
    }

    static final String PROFILE = "PROFILE";
    private static final String NOT_FOUND = "Finish setting up your account first.";
    private static final String CHANGED = "Your profile changed in another window. Reload the page and try again.";

    private final TenantClients clients;
    private final String table;

    public CoachRepository(TenantClients clients, String table) {
        this.clients = clients;
        this.table = table;
    }

    // ------------------------------------------------------------------ reads

    public Optional<CoachProfile> find(AccessContext ctx) {
        Map<String, AttributeValue> item = clients.clientFor(ctx).getItem(GetItemRequest.builder()
                .tableName(table).consistentRead(true).key(profileKey(ctx)).build()).item();
        return item == null || item.isEmpty() ? Optional.empty() : Optional.of(fromItem(item));
    }

    // ----------------------------------------------------------------- writes

    /**
     * Writes a new profile. If its business email is confirmed, the {@code CODE#} item is written in
     * the same transaction; otherwise the code waits.
     *
     * @throws DomainException CONFLICT if the coach already has a profile
     * @throws CodeTakenException if another coach has the code
     */
    public void create(AccessContext ctx, CoachProfile coachProfile) {
        mustBeCaller(ctx, coachProfile);
        Put profile = Put.builder().tableName(table).item(toItem(coachProfile))
                .conditionExpression("attribute_not_exists(PK)").build();
        if (!coachProfile.codeWorks()) {
            try {
                clients.clientFor(ctx).putItem(PutItemRequest.builder().tableName(table).item(profile.item())
                        .conditionExpression(profile.conditionExpression()).build());
            } catch (ConditionalCheckFailedException error) {
                throw DomainException.conflict("Your account is already set up.");
            }
            return;
        }
        transact(ctx, List.of(
                TransactWriteItem.builder().put(profile).build(),
                TransactWriteItem.builder().put(putCode(coachProfile.coachCode(), coachProfile)).build()),
                DomainException.conflict("Your account is already set up."), 1);
    }

    /**
     * Names, phone and time zone. A rename keeps the {@code CODE#} item's name in step. Clearing the phone also stops
     * showing it to families: it's shown only while there is one.
     */
    public void updateDetails(AccessContext ctx, CoachProfile coachProfile) {
        mustBeCaller(ctx, coachProfile);
        Map<String, AttributeValue> values = new HashMap<>();
        values.put(":f", dynamoString(coachProfile.firstName()));
        values.put(":l", dynamoString(coachProfile.lastName()));
        values.put(":tz", dynamoString(coachProfile.coachTimezone()));
        String expr = "SET firstName = :f, lastName = :l, coachTimezone = :tz";
        if (coachProfile.phone() != null) {
            values.put(":ph", dynamoString(coachProfile.phone()));
            expr += ", phone = :ph";
        } else {
            values.put(":off", AttributeValue.fromBool(false));
            expr += ", displayPhoneToClients = :off REMOVE phone";
        }
        List<TransactWriteItem> writes = new ArrayList<>();
        writes.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(profileKey(ctx))
                .conditionExpression("attribute_exists(PK)")
                .updateExpression(expr).expressionAttributeValues(values).build()).build());
        if (coachProfile.codeWorks()) {
            writes.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(codeKey(coachProfile.coachCode()))
                    .conditionExpression("coachId = :id")
                    .updateExpression("SET coachFirstName = :f, coachLastName = :l")
                    .expressionAttributeValues(Map.of(":f", dynamoString(coachProfile.firstName()), ":l", dynamoString(coachProfile.lastName()),
                            ":id", dynamoString(ctx.coachId())))
                    .build()).build());
        }
        transact(ctx, writes, DomainException.notFound(NOT_FOUND), -1);
    }

    /**
     * The two contact switches families see the effect of (ADR-MASTER section 4). The phone is shown only while there is
     * one, so a switch from a page that still had a phone cleared since is refused.
     */
    public void updateVisibility(AccessContext ctx, boolean showPhone, boolean showEmail) {
        transact(ctx, List.of(TransactWriteItem.builder().update(Update.builder().tableName(table).key(profileKey(ctx))
                .conditionExpression(showPhone ? "attribute_exists(PK) AND attribute_exists(phone)" : "attribute_exists(PK)")
                .updateExpression("SET displayPhoneToClients = :p, displayEmailToClients = :e")
                .expressionAttributeValues(Map.of(":p", AttributeValue.fromBool(showPhone), ":e", AttributeValue.fromBool(showEmail)))
                .build()).build()), showPhone ? DomainException.invalid("showPhone", "Add your phone number under Details first.")
                : DomainException.notFound(NOT_FOUND), -1);
    }

    /** The coach's own email switches (Profile → Emails you get). */
    public void updateEmails(AccessContext ctx, CoachEmails emails) {
        Map<String, AttributeValue> values = new HashMap<>();
        emailSwitches(emails).forEach((name, value) -> values.put(":" + name, value));
        transact(ctx, List.of(TransactWriteItem.builder().update(Update.builder().tableName(table).key(profileKey(ctx))
                .conditionExpression("attribute_exists(PK)")
                .updateExpression("SET morningEmailOff = :morningEmailOff, unpaidEmailOff = :unpaidEmailOff, "
                        + "lateCancellationEmailOff = :lateCancellationEmailOff")
                .expressionAttributeValues(values).build()).build()), DomainException.notFound(NOT_FOUND), -1);
    }

    /**
     * Each switch is stored as what is off, so a profile saved before the switches existed, which has none of these, has
     * every email on.
     */
    private static Map<String, AttributeValue> emailSwitches(CoachEmails emails) {
        return Map.of("morningEmailOff", AttributeValue.fromBool(!emails.morning()),
                "unpaidEmailOff", AttributeValue.fromBool(!emails.unpaid()),
                "lateCancellationEmailOff", AttributeValue.fromBool(!emails.lateCancellation()));
    }

    /** Replaces the payment instructions, every payment type and the late-payment settings; one that's off is removed. */
    public void updatePayments(AccessContext ctx, String instructions, PaymentTypes payments, LatePaymentSettings late) {
        Map<String, AttributeValue> values = new HashMap<>();
        List<String> set = new ArrayList<>();
        List<String> remove = new ArrayList<>();
        if (instructions != null) {
            values.put(":pi", dynamoString(instructions));
            set.add("paymentInstructions = :pi");
        } else {
            remove.add("paymentInstructions");
        }
        int typeIndex = 0;
        for (Type type : Type.values()) {
            values.put(":on" + typeIndex, AttributeValue.fromBool(payments.isOn(type)));
            set.add(type.switchField() + " = :on" + typeIndex);
            if (type.hasHandle()) {
                Optional<String> handle = payments.handle(type);
                if (handle.isPresent()) {
                    values.put(":h" + typeIndex, dynamoString(handle.get()));
                    set.add(type.handleField() + " = :h" + typeIndex);
                } else {
                    remove.add(type.handleField());
                }
            }
            typeIndex++;
        }
        Map<String, AttributeValue> lateItem = lateItem(late);
        for (String name : LATE_FIELDS) {
            if (lateItem.containsKey(name)) {
                values.put(":" + name, lateItem.get(name));
                set.add(name + " = :" + name);
            } else {
                remove.add(name);
            }
        }
        String expr = "SET " + String.join(", ", set) + (remove.isEmpty() ? "" : " REMOVE " + String.join(", ", remove));
        transact(ctx, List.of(TransactWriteItem.builder().update(Update.builder().tableName(table).key(profileKey(ctx))
                .conditionExpression("attribute_exists(PK)")
                .updateExpression(expr).expressionAttributeValues(values).build()).build()),
                DomainException.notFound(NOT_FOUND), -1);
    }

    /**
     * Rotates the code. A working code is swapped in one transaction: the new {@code CODE#} item is
     * written, the old one deleted, so the old code stops working at once. A code that isn't working
     * yet only changes on the profile.
     *
     * @param current the profile as the caller last read it; if its code has changed since, CONFLICT
     */
    public void replaceCode(AccessContext ctx, CoachProfile current, CoachCode next) {
        mustBeCaller(ctx, current);
        List<TransactWriteItem> writes = new ArrayList<>();
        writes.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(profileKey(ctx))
                .conditionExpression("coachCode = :old")
                .updateExpression("SET coachCode = :new")
                .expressionAttributeValues(Map.of(":old", dynamoString(current.coachCode().value()), ":new", dynamoString(next.value())))
                .build()).build());
        if (current.codeWorks()) {
            writes.add(TransactWriteItem.builder().put(putCode(next, current)).build());
            writes.add(TransactWriteItem.builder().delete(Delete.builder().tableName(table)
                    .key(codeKey(current.coachCode()))
                    .conditionExpression("coachId = :id")
                    .expressionAttributeValues(Map.of(":id", dynamoString(ctx.coachId()))).build()).build());
        }
        transact(ctx, writes, DomainException.conflict(CHANGED), 1);
    }

    /**
     * Saves a change to the business-email list ({@link CoachProfile#businessEmails}): the current address, the other
     * confirmed ones, and the ones waiting for their link, with {@code next}'s version. Written only if the stored version
     * is still {@code current}'s, so a link can't be used twice and two tabs can't both change the list. If the change
     * gives a new coach its first confirmed address, the {@code CODE#} item is written in the same transaction, so the
     * code starts working.
     *
     * @throws DomainException CONFLICT if the list changed since {@code current} was read
     * @throws CodeTakenException if another coach has {@code next}'s code; the caller picks a new one
     */
    public void saveBusinessEmails(AccessContext ctx, CoachProfile current, CoachProfile next) {
        mustBeCaller(ctx, current);
        mustBeCaller(ctx, next);
        Map<String, AttributeValue> values = new HashMap<>();
        List<String> set = new ArrayList<>();
        List<String> remove = new ArrayList<>(List.of("pendingBusinessEmail")); // Batch 1's single address
        if (next.businessEmail() != null) {
            values.put(":b", dynamoString(next.businessEmail()));
            set.add("businessEmail = :b");
        } else {
            remove.add("businessEmail");
        }
        if (next.confirmedBusinessEmails().isEmpty()) {
            remove.add("confirmedBusinessEmails");
        } else {
            values.put(":c", confirmedValue(next));
            set.add("confirmedBusinessEmails = :c");
        }
        if (next.pendingBusinessEmails().isEmpty()) {
            remove.add("pendingBusinessEmails");
        } else {
            values.put(":p", pendingValue(next));
            set.add("pendingBusinessEmails = :p");
        }
        values.put(":nv", AttributeValue.fromN(Long.toString(next.businessEmailsVersion())));
        set.add("businessEmailsVersion = :nv");
        String condition = "attribute_exists(PK) AND ";
        if (current.businessEmailsVersion() == 0) {
            condition += "attribute_not_exists(businessEmailsVersion)";
        } else {
            values.put(":ov", AttributeValue.fromN(Long.toString(current.businessEmailsVersion())));
            condition += "businessEmailsVersion = :ov";
        }
        boolean activating = !current.codeWorks() && next.codeWorks();
        if (activating) {
            values.put(":oc", dynamoString(current.coachCode().value()));
            values.put(":nc", dynamoString(next.coachCode().value()));
            set.add("coachCode = :nc");
            condition += " AND coachCode = :oc";
        }
        List<TransactWriteItem> writes = new ArrayList<>();
        writes.add(TransactWriteItem.builder().update(Update.builder().tableName(table).key(profileKey(ctx))
                .conditionExpression(condition)
                .updateExpression("SET " + String.join(", ", set) + " REMOVE " + String.join(", ", remove))
                .expressionAttributeValues(values).build()).build());
        if (activating) {
            writes.add(TransactWriteItem.builder().put(putCode(next.coachCode(), next)).build());
        }
        transact(ctx, writes, DomainException.conflict(CHANGED), 1);
    }

    // ---------------------------------------------------------------- helpers

    /**
     * Runs the writes. A failed condition on the write at {@code codeIndex} means the code is taken;
     * any other failed condition throws {@code otherwise}.
     */
    private void transact(AccessContext ctx, List<TransactWriteItem> writes, DomainException otherwise, int codeIndex) {
        try {
            clients.clientFor(ctx).transactWriteItems(TransactWriteItemsRequest.builder().transactItems(writes).build());
        } catch (TransactionCanceledException error) {
            List<CancellationReason> reasons = error.cancellationReasons();
            for (int index = 0; index < reasons.size(); index++) {
                if (!"ConditionalCheckFailed".equals(reasons.get(index).code())) {
                    continue;
                }
                // the first failed condition decides: the profile's own (index 0) comes first
                throw index == codeIndex ? new CodeTakenException() : otherwise;
            }
            throw error;
        }
    }

    private Put putCode(CoachCode code, CoachProfile coachProfile) {
        Map<String, AttributeValue> item = new HashMap<>(codeKey(code));
        item.put("coachId", dynamoString(coachProfile.coachId()));
        item.put("coachFirstName", dynamoString(coachProfile.firstName()));
        item.put("coachLastName", dynamoString(coachProfile.lastName()));
        return Put.builder().tableName(table).item(item).conditionExpression("attribute_not_exists(PK)").build();
    }

    private static void mustBeCaller(AccessContext ctx, CoachProfile coachProfile) {
        if (!ctx.coachId().equals(coachProfile.coachId())) {
            throw new IllegalArgumentException("profile does not belong to the caller");
        }
    }

    private static Map<String, AttributeValue> profileKey(AccessContext ctx) {
        return Map.of("PK", dynamoString(ctx.partitionKey()), "SK", dynamoString(PROFILE));
    }

    private static Map<String, AttributeValue> codeKey(CoachCode code) {
        return Map.of("PK", dynamoString("CODE#" + code.value()), "SK", dynamoString("CODE"));
    }

    private static AttributeValue dynamoString(String value) {
        return AttributeValue.fromS(value);
    }

    static Map<String, AttributeValue> toItem(CoachProfile coachProfile) {
        Map<String, AttributeValue> item = new HashMap<>();
        item.put("PK", dynamoString("COACH#" + coachProfile.coachId()));
        item.put("SK", dynamoString(PROFILE));
        item.put("firstName", dynamoString(coachProfile.firstName()));
        item.put("lastName", dynamoString(coachProfile.lastName()));
        item.put("loginEmail", dynamoString(coachProfile.loginEmail()));
        putIf(item, "businessEmail", coachProfile.businessEmail());
        if (!coachProfile.confirmedBusinessEmails().isEmpty()) {
            item.put("confirmedBusinessEmails", confirmedValue(coachProfile));
        }
        if (!coachProfile.pendingBusinessEmails().isEmpty()) {
            item.put("pendingBusinessEmails", pendingValue(coachProfile));
        }
        if (coachProfile.businessEmailsVersion() > 0) {
            item.put("businessEmailsVersion", AttributeValue.fromN(Long.toString(coachProfile.businessEmailsVersion())));
        }
        putIf(item, "phone", coachProfile.phone());
        item.put("coachTimezone", dynamoString(coachProfile.coachTimezone()));
        item.put("currency", dynamoString(coachProfile.currency().name()));
        item.put("requiredNoticeHours", AttributeValue.fromN(Integer.toString(coachProfile.requiredNoticeHours())));
        item.put("coachCode", dynamoString(coachProfile.coachCode().value()));
        putIf(item, "paymentInstructions", coachProfile.paymentInstructions());
        for (Type type : Type.values()) {
            item.put(type.switchField(), AttributeValue.fromBool(coachProfile.payments().isOn(type)));
            if (type.hasHandle()) {
                coachProfile.payments().handle(type).ifPresent(handle -> item.put(type.handleField(), dynamoString(handle)));
            }
        }
        item.putAll(lateItem(coachProfile.latePayments()));
        item.put("displayPhoneToClients", AttributeValue.fromBool(coachProfile.displayPhoneToClients()));
        item.put("displayEmailToClients", AttributeValue.fromBool(coachProfile.displayEmailToClients()));
        item.put("smsCancellationAlerts", AttributeValue.fromBool(coachProfile.smsCancellationAlerts()));
        item.putAll(emailSwitches(coachProfile.emails()));
        return item;
    }

    static CoachProfile fromItem(Map<String, AttributeValue> item) {
        Set<Type> on = EnumSet.noneOf(Type.class);
        Map<Type, String> handles = new EnumMap<>(Type.class);
        for (Type type : Type.values()) {
            if (readBoolean(item, type.switchField())) {
                on.add(type);
            }
            if (type.hasHandle() && item.containsKey(type.handleField())) {
                handles.put(type, item.get(type.handleField()).s());
            }
        }
        return CoachProfile.builder()
                .coachId(item.get("PK").s().substring("COACH#".length()))
                .firstName(readString(item, "firstName"))
                .lastName(readString(item, "lastName"))
                .loginEmail(readString(item, "loginEmail"))
                .businessEmail(readString(item, "businessEmail"))
                .confirmedBusinessEmails(item.containsKey("confirmedBusinessEmails")
                        ? item.get("confirmedBusinessEmails").l().stream().map(AttributeValue::s).toList() : List.of())
                .pendingBusinessEmails(pendingFrom(item))
                .businessEmailsVersion(item.containsKey("businessEmailsVersion") ? Long.parseLong(item.get("businessEmailsVersion").n()) : 0)
                .phone(readString(item, "phone"))
                .coachTimezone(readString(item, "coachTimezone"))
                .currency(CoachProfile.Currency.valueOf(readString(item, "currency")))
                .requiredNoticeHours(Integer.parseInt(item.get("requiredNoticeHours").n()))
                .coachCode(CoachCode.parse(readString(item, "coachCode")))
                .paymentInstructions(readString(item, "paymentInstructions"))
                .payments(PaymentTypes.of(on, handles))
                .latePayments(late(item))
                .displayPhoneToClients(readBoolean(item, "displayPhoneToClients"))
                .displayEmailToClients(readBoolean(item, "displayEmailToClients"))
                .smsCancellationAlerts(readBoolean(item, "smsCancellationAlerts"))
                .emails(new CoachEmails(!readBoolean(item, "morningEmailOff"), !readBoolean(item, "unpaidEmailOff"),
                        !readBoolean(item, "lateCancellationEmailOff")))
                .build();
    }

    private static final List<String> LATE_FIELDS = List.of("latePaymentFeeOn", "latePaymentFeeMinor", "latePaymentFeeDays",
            "latePaymentFeeSince", "bookingBlockOn", "bookingBlockDays", "bookingBlockAcknowledgedAt");

    /** The two late-payment settings (ADR-MASTER section 4). One that's off stores its switch and nothing else. */
    private static Map<String, AttributeValue> lateItem(LatePaymentSettings late) {
        Map<String, AttributeValue> item = new HashMap<>();
        item.put("latePaymentFeeOn", AttributeValue.fromBool(late.feeOn()));
        if (late.feeOn()) {
            item.put("latePaymentFeeMinor", AttributeValue.fromN(Integer.toString(late.feeMinor())));
            item.put("latePaymentFeeDays", AttributeValue.fromN(Integer.toString(late.feeDays())));
            item.put("latePaymentFeeSince", dynamoString(late.feeSince().toString()));
        }
        item.put("bookingBlockOn", AttributeValue.fromBool(late.blockOn()));
        if (late.blockOn()) {
            item.put("bookingBlockDays", AttributeValue.fromN(Integer.toString(late.blockDays())));
            item.put("bookingBlockAcknowledgedAt", dynamoString(late.acknowledgedAt().toString()));
        }
        return item;
    }

    /** Both off on a profile from before the settings existed. */
    private static LatePaymentSettings late(Map<String, AttributeValue> item) {
        boolean fee = readBoolean(item, "latePaymentFeeOn");
        boolean block = readBoolean(item, "bookingBlockOn");
        return new LatePaymentSettings(fee ? Integer.valueOf(item.get("latePaymentFeeMinor").n()) : null,
                fee ? Integer.valueOf(item.get("latePaymentFeeDays").n()) : null,
                fee ? Instant.parse(item.get("latePaymentFeeSince").s()) : null,
                block ? Integer.valueOf(item.get("bookingBlockDays").n()) : null,
                block ? Instant.parse(item.get("bookingBlockAcknowledgedAt").s()) : null);
    }

    private static AttributeValue confirmedValue(CoachProfile coachProfile) {
        return AttributeValue.fromL(coachProfile.confirmedBusinessEmails().stream().map(CoachRepository::dynamoString).toList());
    }

    /** address → {tokenHash, expiresAt}. An address from Batch 1's stand-in has no token: only its expiry is written. */
    private static AttributeValue pendingValue(CoachProfile coachProfile) {
        Map<String, AttributeValue> out = new HashMap<>();
        coachProfile.pendingBusinessEmails().forEach((address, link) -> {
            Map<String, AttributeValue> entry = new HashMap<>();
            if (link.tokenHash() != null) {
                entry.put("tokenHash", dynamoString(link.tokenHash()));
            }
            entry.put("expiresAt", dynamoString(link.expiresAt().toString()));
            out.put(address, AttributeValue.fromM(entry));
        });
        return AttributeValue.fromM(out);
    }

    private static Map<String, BusinessEmails.Link> pendingFrom(Map<String, AttributeValue> item) {
        Map<String, BusinessEmails.Link> out = new LinkedHashMap<>();
        if (item.containsKey("pendingBusinessEmails")) {
            item.get("pendingBusinessEmails").m().forEach((address, stored) -> out.put(address,
                    new BusinessEmails.Link(readString(stored.m(), "tokenHash"), Instant.parse(stored.m().get("expiresAt").s()))));
        }
        String legacy = readString(item, "pendingBusinessEmail"); // Batch 1's stand-in: no link was ever sent
        if (legacy != null && !out.containsKey(legacy)) {
            out.put(legacy, BusinessEmails.Link.none());
        }
        return out;
    }

    private static void putIf(Map<String, AttributeValue> item, String name, String value) {
        if (value != null) {
            item.put(name, dynamoString(value));
        }
    }

    private static String readString(Map<String, AttributeValue> item, String name) {
        AttributeValue value = item.get(name);
        return value == null ? null : value.s();
    }

    private static boolean readBoolean(Map<String, AttributeValue> item, String name) {
        AttributeValue value = item.get(name);
        return value != null && Boolean.TRUE.equals(value.bool());
    }
}
