package com.bladebook.api.coach.dto;

import com.bladebook.core.domain.SupportTicket;

/** BladeBook Support's form (Batch 28b). */
public final class SupportDtos {

    private SupportDtos() {
    }

    /**
     * What the form sends: {@code count} and {@code memberName} are how many students and one student's name, and
     * {@code phoneLast4} the last 4 digits of the phone on the profile.
     */
    public record SupportTicketBody(String firstName, String lastName, String email, Integer count, String memberName,
                                    String phoneLast4) {
        public SupportTicket.Form toForm() {
            return new SupportTicket.Form(firstName, lastName, email, count, memberName, phoneLast4);
        }
    }
}
