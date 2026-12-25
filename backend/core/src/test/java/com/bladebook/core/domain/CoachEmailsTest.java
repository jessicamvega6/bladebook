package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class CoachEmailsTest {

    private static CoachProfile.Builder dana() {
        return CoachProfile.builder()
                .coachId("sub-1").firstName("Dana").lastName("Whitfield").loginEmail("dana@gmail.com")
                .coachTimezone("America/Chicago").currency(CoachProfile.Currency.USD)
                .coachCode(CoachCode.parse("7K2Q-M9XT"));
    }

    @Test
    void aNewCoachGetsEveryEmail() {
        assertThat(dana().build().emails()).isEqualTo(new CoachEmails(true, true, true));
    }

    @Test
    void aSwitchStaysOffThroughOtherProfileChanges() {
        CoachProfile morningOff = dana().emails(new CoachEmails(false, true, true)).build();
        CoachProfile renamed = morningOff.toBuilder().firstName("Dee").build();
        assertThat(renamed.emails().morning()).isFalse();
        assertThat(renamed.emails().unpaid()).isTrue();
        assertThat(morningOff).isNotEqualTo(dana().build());
    }
}
