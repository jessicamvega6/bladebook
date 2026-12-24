package com.bladebook.core.data;

import com.bladebook.core.domain.LateFee;
import software.amazon.awssdk.services.dynamodb.model.AttributeValue;

import java.time.Instant;
import java.util.Map;

/** The late-payment fee's attributes on a seat or an owed cancellation line (ADR-MASTER section 12). */
final class LateFeeItems {

    static final String MINOR = "latePaymentFeeMinor";
    static final String ADDED_AT = "latePaymentFeeAddedAt";
    static final String WAIVED_AT = "latePaymentFeeWaivedAt";
    static final String WAIVED_BY = "latePaymentFeeWaivedBy";

    /** What makes adding the fee safe to repeat: the line is still owed and has never had one. Needs {@code :unpaid}. */
    static final String UNPAID = "(attribute_not_exists(paymentStatus) OR paymentStatus = :unpaid)";
    static final String CAN_ADD = UNPAID + " AND attribute_not_exists(" + MINOR + ")";
    static final String ADD = MINOR + " = :fee, " + ADDED_AT + " = :feeAt";

    private LateFeeItems() {
    }

    static LateFee read(Map<String, AttributeValue> item) {
        return !item.containsKey(MINOR) ? null : new LateFee(Integer.parseInt(item.get(MINOR).n()), Instant.parse(item.get(ADDED_AT).s()),
                item.containsKey(WAIVED_AT) ? Instant.parse(item.get(WAIVED_AT).s()) : null);
    }

    /** The values {@link #CAN_ADD} and {@link #ADD} use. */
    static Map<String, AttributeValue> values(int feeMinor, Instant now) {
        return Map.of(":unpaid", FamilyItems.dynamoString("UNPAID"), ":fee", AttributeValue.fromN(Integer.toString(feeMinor)),
                ":feeAt", FamilyItems.dynamoString(now.toString()));
    }

    /** The line's fee is as it was read: none, or that one, waived or not. Adds the value it compares. */
    static String condition(LateFee fee, Map<String, AttributeValue> values) {
        if (fee == null) {
            return "attribute_not_exists(" + MINOR + ")";
        }
        values.put(":seenFee", AttributeValue.fromN(Integer.toString(fee.minor())));
        return MINOR + " = :seenFee AND " + (fee.waived() ? "attribute_exists(" : "attribute_not_exists(") + WAIVED_AT + ")";
    }
}
