package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** What a family can say it paid with (Batch 34; Family Pay Buttons.md, decisions 12 and 14). */
class PaymentReportTest {

    private static final PaymentTypes ALL = PaymentTypes.of(Set.of(PaymentTypes.Type.values()), Map.of(
            PaymentTypes.Type.CASHAPP, "$dana", PaymentTypes.Type.VENMO, "@dana", PaymentTypes.Type.PAYPAL, "paypal.me/dana"));

    @Test
    void everyTypeTheCoachTakesThenOther() {
        assertThat(PaymentReport.choices(ALL, "USD")).containsExactly(Payment.Via.CASH, Payment.Via.CASHAPP, Payment.Via.VENMO,
                Payment.Via.PAYPAL, Payment.Via.OTHER);
        assertThat(PaymentReport.choices(PaymentTypes.none(), "USD")).containsExactly(Payment.Via.OTHER);
    }

    @Test
    void venmoAndCashAppAreForUsDollarsOnly() {
        assertThat(PaymentReport.choices(ALL, "CAD")).containsExactly(Payment.Via.CASH, Payment.Via.PAYPAL, Payment.Via.OTHER);
        assertThatThrownBy(() -> PaymentReport.via("VENMO", ALL, "CAD")).isInstanceOf(DomainException.class);
        assertThat(PaymentReport.via("VENMO", ALL, "USD")).isEqualTo(Payment.Via.VENMO);
    }
}
