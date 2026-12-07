package com.bladebook.api.coach.controller;

import com.bladebook.api.coach.dto.SupportDtos.SupportTicketBody;
import com.bladebook.core.domain.SupportTicket;
import com.bladebook.core.service.SupportService;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * BladeBook Support's form on the coach website and its rinkside page (Batch 28b; {@code FeatureDecriptions/Support.md}). Signed out: the person
 * asking can't log in, so no token. It can only create a ticket, through {@code support-ticket-writer}, never read one.
 * The answer is the same whether or not the email has an account. On AWS the firewall limits it to 5 sends per address
 * every 5 minutes (owner, 2026-12-07); locally nothing does.
 */
@RestController
public class SupportController {

    private final SupportService support;

    public SupportController(SupportService support) {
        this.support = support;
    }

    @PostMapping("/api/coach/support-tickets")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public Map<String, String> open(@RequestBody SupportTicketBody body) {
        support.open(SupportTicket.Side.COACH, body.toForm());
        return Map.of("status", "received");
    }
}
