package com.bladebook.core.domain;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * A family's own word that it paid for a lesson ({@code reportedAsPaid}, {@code reportedVia}, {@code reportedPaidAt};
 * ADR-MASTER section 12; FeatureDecriptions/Family Pay Buttons.md). It never changes {@code paymentStatus}: only the
 * coach's confirmation does. The family can take it back until the coach marks the lesson paid or waives it; it stays
 * stored under a payment, so it shows again if the coach undoes that payment.
 */
public record PaymentReport(Payment.Via via, Instant at) {

    /** The most lessons one report can cover: one transaction's limit. */
    public static final int MAX_LESSONS = 100;

    /**
     * What a family can say it paid with: the types the coach has switched on, then Other. Venmo and Cash App work in the
     * US only, so a coach charging another currency isn't offered them.
     */
    public static List<Payment.Via> choices(PaymentTypes coachTakes, String currency) {
        List<Payment.Via> out = new ArrayList<>(Payment.choices(coachTakes));
        if (!"USD".equals(currency)) {
            out.removeAll(List.of(Payment.Via.VENMO, Payment.Via.CASHAPP));
        }
        return out;
    }

    /** The family's choice, refused unless it's one of {@link #choices}. */
    public static Payment.Via via(String value, PaymentTypes coachTakes, String currency) {
        return choices(coachTakes, currency).stream().filter(choice -> choice.name().equals(value)).findFirst()
                .orElseThrow(() -> DomainException.invalid("via", "Pick how you paid from the list."));
    }
}
