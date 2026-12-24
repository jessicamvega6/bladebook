package com.bladebook.core.domain;

import org.junit.jupiter.api.Test;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

class LateFeeTest {

    private static final Instant ADDED = Instant.parse("2026-12-22T08:00:00Z");

    @Test
    void aLineOwesItsShareAndItsFeeTogether() {
        assertThat(LateFee.owed(5000, new LateFee(1000, ADDED, null))).isEqualTo(6000);
        assertThat(LateFee.owed(0, new LateFee(1000, ADDED, null))).isEqualTo(1000);
    }

    @Test
    void withNoFeeOrAFeeWaivedAloneItOwesTheShare() {
        LateFee waived = new LateFee(1000, ADDED, ADDED.plusSeconds(60));
        assertThat(LateFee.owed(5000, null)).isEqualTo(5000);
        assertThat(LateFee.owed(5000, waived)).isEqualTo(5000);
        assertThat(waived.waived()).isTrue();
        assertThat(LateFee.counted(waived)).isZero();
        assertThat(LateFee.counted(null)).isZero();
    }
}
