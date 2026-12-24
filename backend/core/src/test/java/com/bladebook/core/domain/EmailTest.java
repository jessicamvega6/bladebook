package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Who an email is from and where replies go (ADR-MASTER section 13). */
class EmailTest {

    private static CoachProfile.Builder dana() {
        return CoachProfile.builder().coachId("c1").firstName("Dana").lastName("Whitfield").loginEmail("dana.whitfield@gmail.com")
                .coachTimezone("America/Chicago").currency(CoachProfile.Currency.USD).coachCode(CoachCode.parse("7K2Q-M9XT"));
    }

    @Test
    void aFamilyEmailComesFromTheCoachAndRepliesGoToTheBusinessEmail() {
        Email email = Email.toFamily("booking-confirmation", "grace@example.com", dana().businessEmail("dana@whitfieldskating.com").build(), Map.of());
        assertThat(email.fromName()).isEqualTo("Dana Whitfield via BladeBook");
        assertThat(email.replyTo()).isEqualTo("dana@whitfieldskating.com");
    }

    @Test
    void aCoachUsingTheLoginEmailGetsRepliesThere() {
        Email email = Email.toFamily("booking-confirmation", "grace@example.com", dana().build(), Map.of());
        assertThat(email.replyTo()).isEqualTo("dana.whitfield@gmail.com");
    }

    @Test
    void aCoachEmailGoesToTheLoginEmailWithNoReplyTo() {
        Email email = Email.toCoach("coach-morning", dana().businessEmail("dana@whitfieldskating.com").build(), Map.of("lessonCount", "2"));
        assertThat(email.to()).isEqualTo("dana.whitfield@gmail.com");
        assertThat(email.fromName()).isEqualTo("BladeBook");
        assertThat(email.replyTo()).isNull();
        assertThat(email.data()).containsEntry("lessonCount", "2");
    }

    @Test
    void theBookingPausedEmailGoesToTheBusinessEmailElseTheLoginEmail() {
        assertThat(Email.toCoachBusiness("x", dana().businessEmail("dana@whitfieldskating.com").build(), Map.of()).to())
                .isEqualTo("dana@whitfieldskating.com");
        assertThat(Email.toCoachBusiness("x", dana().build(), Map.of()).to()).isEqualTo("dana.whitfield@gmail.com");
        assertThat(Email.toCoachBusiness("x", dana().build(), Map.of()).replyTo()).isNull();
    }

    @Test
    void anEmailNeedsATemplateAndARecipient() {
        assertThatThrownBy(() -> new Email(null, "a@b.c", "BladeBook", null, Map.of())).isInstanceOf(NullPointerException.class);
        assertThatThrownBy(() -> new Email("x", null, "BladeBook", null, Map.of())).isInstanceOf(NullPointerException.class);
    }
}
