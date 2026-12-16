package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** A family's link item: one skater with one coach. */
class SkaterLinkTest {

    @Test
    void holdsTheSkatersStatusWithOneCoach() {
        SkaterLink link = new SkaterLink("dana", "ava", "Ava Park", StudentStatus.PENDING, "Dana", "Whitfield");
        assertThat(link.status()).isEqualTo(StudentStatus.PENDING);
        assertThat(link.coachFirstName()).isEqualTo("Dana");
    }
}
