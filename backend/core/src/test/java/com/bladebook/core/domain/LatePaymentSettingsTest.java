package com.bladebook.core.domain;

import com.bladebook.core.domain.LatePaymentSettings.Request;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.Instant;
import java.time.ZoneId;

import static com.bladebook.core.domain.LatePaymentSettings.OFF;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The late-payment settings' rules: docs/specs/mvp/late-payment-fee.md, parts 1, 2 and 4. */
class LatePaymentSettingsTest {

    private static final ZoneId CHICAGO = ZoneId.of("America/Chicago");
    private static final Instant NOW = Instant.parse("2026-12-10T15:00:00Z");
    private static final Instant LATER = NOW.plusSeconds(3600);
    /** Mia's lesson: Monday, December 14, 2026, 16:00 to 16:30 in Chicago. */
    private static final Instant ENDS = Instant.parse("2026-12-14T22:30:00Z");

    private static LatePaymentSettings both() {
        return LatePaymentSettings.of(new Request(true, 1000, 7, true, 7, true), OFF, NOW);
    }

    private static void refused(Request request, LatePaymentSettings current, String field, String message) {
        assertThatThrownBy(() -> LatePaymentSettings.of(request, current, NOW)).isInstanceOf(DomainException.class)
                .hasMessage(message).extracting(error -> ((DomainException) error).field()).isEqualTo(field);
    }

    @Test
    void theCoachMustChooseTheFee() {
        refused(new Request(null, null, null, false, null, false), OFF, "latePaymentFeeOn", LatePaymentSettings.CHOOSE);
        refused(null, OFF, "latePaymentFeeOn", LatePaymentSettings.CHOOSE);
    }

    @Test
    void switchedOnItHoldsTheAmountTheDaysAndWhen() {
        LatePaymentSettings saved = LatePaymentSettings.of(new Request(true, 1000, 7, false, null, false), OFF, NOW);
        assertThat(saved).isEqualTo(new LatePaymentSettings(1000, 7, NOW, null, null));
        assertThat(saved.feeOn()).isTrue();
        assertThat(saved.blockOn()).isFalse();
    }

    @ParameterizedTest
    @CsvSource(nullValues = "-", value = {"0,7,latePaymentFeeMinor", "-,7,latePaymentFeeMinor", "-1,7,latePaymentFeeMinor",
            "1000,0,latePaymentFeeDays", "1000,-,latePaymentFeeDays"})
    void aZeroOrBlankAmountOrDaysIsRefused(Integer minor, Integer days, String field) {
        refused(new Request(true, minor, days, false, null, false), OFF, field,
                field.endsWith("Minor") ? LatePaymentSettings.AMOUNT : LatePaymentSettings.DAYS);
    }

    @Test
    void theSmallestAndLargestValuesAreKeptAndPastThemRefused() {
        assertThat(LatePaymentSettings.of(new Request(true, 1, 1, false, null, false), OFF, NOW).feeMinor()).isEqualTo(1);
        assertThat(LatePaymentSettings.of(new Request(true, 99_999_999, 36_500, false, null, false), OFF, NOW).feeDays()).isEqualTo(36_500);
        refused(new Request(true, 100_000_000, 7, false, null, false), OFF, "latePaymentFeeMinor", "Enter a smaller amount.");
        refused(new Request(true, 1000, 36_501, false, null, false), OFF, "latePaymentFeeDays", "Enter fewer days.");
    }

    @Test
    void theBlockNeedsDaysAndTheAcknowledgementOnlyWhenSwitchedOn() {
        refused(new Request(false, null, null, true, 0, true), OFF, "bookingBlockDays", LatePaymentSettings.DAYS);
        refused(new Request(false, null, null, true, 1, false), OFF, "bookingBlockAcknowledged", LatePaymentSettings.ACKNOWLEDGE);
        LatePaymentSettings on = LatePaymentSettings.of(new Request(false, null, null, true, 1, true), OFF, NOW);
        assertThat(on).isEqualTo(new LatePaymentSettings(null, null, null, 1, NOW));
        // Left on: no box needed, and the earlier stamp stays.
        assertThat(LatePaymentSettings.of(new Request(false, null, null, true, 3, false), on, LATER))
                .isEqualTo(new LatePaymentSettings(null, null, null, 3, NOW));
        // Off and on again asks again.
        LatePaymentSettings off = LatePaymentSettings.of(new Request(false, null, null, false, 3, false), on, LATER);
        assertThat(off).isEqualTo(OFF);
        refused(new Request(false, null, null, true, 3, false), off, "bookingBlockAcknowledged", LatePaymentSettings.ACKNOWLEDGE);
    }

    @Test
    void withBothOnTheDaysMustMatch() {
        assertThat(both()).isEqualTo(new LatePaymentSettings(1000, 7, NOW, 7, NOW));
        refused(new Request(true, 1000, 7, true, 1, true), OFF, "latePaymentFeeDays", LatePaymentSettings.SAME_DAYS);
    }

    @Test
    void switchedOffTheFeeKeepsNoAmountOrDaysEvenIfSent() {
        assertThat(LatePaymentSettings.of(new Request(false, 1000, 7, false, 7, false), both(), LATER)).isEqualTo(OFF);
    }

    @Test
    void changingTheAmountKeepsWhenItWasSwitchedOnAndSwitchingItOnAgainStartsOver() {
        LatePaymentSettings changed = LatePaymentSettings.of(new Request(true, 1500, 7, true, 7, false), both(), LATER);
        assertThat(changed.feeSince()).isEqualTo(NOW);
        LatePaymentSettings off = LatePaymentSettings.of(new Request(false, null, null, true, 7, false), changed, LATER);
        assertThat(LatePaymentSettings.of(new Request(true, 1500, 7, true, 7, false), off, LATER).feeSince()).isEqualTo(LATER);
    }

    @Test
    void theFeeIsDueOnceTheDaysHavePassed() {
        Instant late = Instant.parse("2026-12-21T22:30:00Z"); // Monday, December 21, 16:30
        assertThat(both().feeDue(ENDS, CHICAGO, late.minusSeconds(1))).isEmpty();
        assertThat(both().feeDue(ENDS, CHICAGO, late)).hasValue(1000);
        assertThat(OFF.feeDue(ENDS, CHICAGO, late)).isEmpty();
    }

    @Test
    void aLessonThatEndedBeforeTheFeeWasSwitchedOnNeverGetsIt() {
        LatePaymentSettings since = new LatePaymentSettings(1000, 7, ENDS, null, null);
        Instant muchLater = ENDS.plusSeconds(90L * 86_400);
        assertThat(since.feeDue(ENDS, CHICAGO, muchLater)).isEmpty();
        assertThat(since.feeDue(ENDS.plusSeconds(1), CHICAGO, muchLater)).hasValue(1000);
        assertThat(since.feeCovers(ENDS)).isFalse();
        assertThat(OFF.feeCovers(ENDS)).isFalse();
    }

    @Test
    void theDaysAreCountedByTheCoachsClockAcrossADaylightSavingChange() {
        // Ends 16:30 on Friday, March 12, 2027 (CST); clocks go forward on the 14th. Three days on is 16:30 CDT.
        assertThat(LatePaymentSettings.lateAt(Instant.parse("2027-03-12T22:30:00Z"), CHICAGO, 3))
                .isEqualTo(Instant.parse("2027-03-15T21:30:00Z"));
    }
}
