package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

class FamilyEmailsTest {

    @Test
    void aNewFamilyGetsBothEmails() {
        FamilyProfile profile = new FamilyProfile("sub", "Sarah", "Park", "sarah@example.com", "2055550196",
                ClientRelationship.GUARDIAN, Instant.EPOCH);
        assertThat(profile.emails()).isEqualTo(new FamilyEmails(true, true));
    }
}
