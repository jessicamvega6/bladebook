package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class SkaterTest {

    @Test
    void holdsTheNumberWithItsOrganisation() {
        Skater skater = new Skater("ava", "Ava Park", true, SkatingOrg.USFS, "1234567");
        assertThat(skater.skatingOrg()).isEqualTo(SkatingOrg.USFS);
        assertThat(skater.isMinor()).isTrue();
    }
}
