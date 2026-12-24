package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import java.util.Arrays;

import static org.assertj.core.api.Assertions.assertThat;

/** What the family's Payments page may read of a coach (ADR-MASTER section 16). */
class CoachPayProfileTest {

    @Test
    void itHoldsNoContactDetails() {
        assertThat(Arrays.stream(CoachPayProfile.class.getRecordComponents()).map(component -> component.getName()))
                .containsExactly("firstName", "lastName", "coachTimezone", "currency", "requiredNoticeHours", "paymentInstructions", "payments");
    }
}
