package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class DomainExceptionTest {

    @Test
    void invalidCarriesTheField() {
        DomainException exception = DomainException.invalid("phone", "Enter a phone number with 10 digits.");
        assertThat(exception.reason()).isEqualTo(DomainException.Reason.INVALID);
        assertThat(exception.field()).isEqualTo("phone");
        assertThat(exception.getMessage()).isEqualTo("Enter a phone number with 10 digits.");
    }

    @Test
    void notFoundAndConflictHaveNoField() {
        assertThat(DomainException.notFound("No profile.").reason()).isEqualTo(DomainException.Reason.NOT_FOUND);
        assertThat(DomainException.notFound("No profile.").field()).isNull();
        assertThat(DomainException.conflict("Already set up.").reason()).isEqualTo(DomainException.Reason.CONFLICT);
    }

    @Test
    void noSuchItemIsItsOwnReasonSoItIsntMistakenForAMissingAccount() {
        DomainException exception = DomainException.noSuchItem("That skater couldn’t be found.");
        assertThat(exception.reason()).isEqualTo(DomainException.Reason.NO_SUCH_ITEM);
        assertThat(exception.field()).isNull();
    }
}
