package com.bladebook.api.coach.dto;

import com.bladebook.core.service.BookingBlockService;

import java.util.List;

/** The keep-or-cancel question about families whose booking is paused for an unpaid balance (Batch 39). */
public final class BookingBlockDtos {

    private BookingBlockDtos() {
    }

    /**
     * {@code studentId}: one of the family's skaters, sent back with the answer. {@code sharedLessons}: how many of its upcoming
     * lessons another family is booked in too.
     */
    public record WaitingDto(String studentId, String familyName, int upcomingLessons, int sharedLessons) {
    }

    public record WaitingResponse(List<WaitingDto> families) {
        public static WaitingResponse of(List<BookingBlockService.Waiting> waiting) {
            return new WaitingResponse(waiting.stream().map(family -> new WaitingDto(family.studentId(), family.familyName(),
                    family.upcomingLessons(), family.sharedLessons())).toList());
        }
    }

    public record AnswerBody(String studentId) {
    }

    public record CancelledResponse(int lessonsCancelled) {
    }
}
