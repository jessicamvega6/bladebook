package com.bladebook.api.coach.dto;

import com.bladebook.core.service.BookingBlockService;

import java.util.List;

/** The keep-or-cancel question about families whose booking is paused for an unpaid balance. */
public final class BookingBlockDtos {

    private BookingBlockDtos() {
    }

    /**
     * {@code studentId}: one of the family's skaters, sent back with the answer. {@code skaters}: all of them, by display name, each
     * with how many upcoming lessons they have (0 for none). {@code sharedLessons}: how many of the family's upcoming lessons
     * another family is booked in too.
     */
    public record WaitingDto(String studentId, List<SkaterLessonsDto> skaters, int sharedLessons) {
    }

    public record SkaterLessonsDto(String name, int lessons) {
    }

    public record WaitingResponse(List<WaitingDto> families) {
        public static WaitingResponse of(List<BookingBlockService.Waiting> waiting) {
            return new WaitingResponse(waiting.stream().map(family -> new WaitingDto(family.studentId(),
                    family.skaters().stream().map(skater -> new SkaterLessonsDto(skater.name(), skater.lessons())).toList(),
                    family.sharedLessons())).toList());
        }
    }

    public record AnswerBody(String studentId) {
    }

    public record CancelledResponse(int lessonsCancelled) {
    }
}
