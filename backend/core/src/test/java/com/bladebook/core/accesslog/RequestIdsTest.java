package com.bladebook.core.accesslog;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The correlation ID of the work a thread is doing (ADR-010 d8, Batch 32b). */
class RequestIdsTest {

    @AfterEach
    void clear() {
        RequestIds.end();
    }


    @Test
    void theCurrentIdIsTheOneBegunAndGoneAfterEnd() {
        assertThat(RequestIds.current()).isNull();
        RequestIds.begin("req-1");
        assertThat(RequestIds.current()).isEqualTo("req-1");
        RequestIds.end();
        assertThat(RequestIds.current()).isNull();
    }

    @Test
    void aBlankIdIsRefused() {
        assertThatThrownBy(() -> RequestIds.begin(" ")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> RequestIds.begin(null)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void aJobsIdIsItsFunctionThenItsLambdaRequestId() {
        assertThat(RequestIds.forJob("sched-drift-check", "abc-123")).isEqualTo("sched-drift-check:abc-123");
    }
}
