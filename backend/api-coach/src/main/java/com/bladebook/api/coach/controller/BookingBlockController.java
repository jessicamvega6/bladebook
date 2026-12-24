package com.bladebook.api.coach.controller;

import com.bladebook.api.coach.dto.BookingBlockDtos.AnswerBody;
import com.bladebook.api.coach.dto.BookingBlockDtos.CancelledResponse;
import com.bladebook.api.coach.dto.BookingBlockDtos.WaitingResponse;
import com.bladebook.api.coach.security.CurrentCoach;
import com.bladebook.core.service.BookingBlockService;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The coach's answer about a blocked family's upcoming lessons (ADR-MASTER section 10; Batch 39). */
@RestController
@RequestMapping("/api/coach/booking-blocks")
public class BookingBlockController {

    private final BookingBlockService blocks;

    public BookingBlockController(BookingBlockService blocks) {
        this.blocks = blocks;
    }

    /** The families the coach hasn't answered about yet. */
    @GetMapping
    public WaitingResponse waiting(@AuthenticationPrincipal Jwt jwt) {
        return WaitingResponse.of(blocks.waiting(CurrentCoach.of(jwt)));
    }

    /** Keeps every upcoming lesson. */
    @PostMapping("/keep")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void keep(@AuthenticationPrincipal Jwt jwt, @RequestBody AnswerBody body) {
        blocks.keep(CurrentCoach.of(jwt), body.studentId());
    }

    /** Cancels every upcoming lesson, uncharged. It can't be undone; the website asks first. */
    @PostMapping("/cancel")
    public CancelledResponse cancel(@AuthenticationPrincipal Jwt jwt, @RequestBody AnswerBody body) {
        return new CancelledResponse(blocks.cancel(CurrentCoach.of(jwt), body.studentId()));
    }
}
