package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class BookingBlockAnswerTest {

    /** The names are stored on the coach's skater records ({@code bookingBlockAnswer}). */
    @Test
    void theStoredNamesDontChange() {
        assertThat(BookingBlockAnswer.values()).extracting(Enum::name).containsExactly("KEEP", "CANCEL");
    }
}
