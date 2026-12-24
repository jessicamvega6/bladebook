package com.bladebook.api.client.dto;

import com.bladebook.core.service.CancellationService;
import com.bladebook.core.service.ShareService;

import java.time.LocalDate;
import java.util.List;

/**
 * Shared lessons' calls (ADR-MASTER section 8; Batch 11). Dates and times are the coach's local ones. No skater ID of
 * another family ever appears: a share code's answer is a display name.
 */
public final class ShareDtos {

    private ShareDtos() {
    }

    public record ShareCheckBody(String shareCode, String coachId) {
    }

    /** {@code bookable} false on a skater the coach has accepted: the coach has to sort it out with that family, and no more is said. */
    public record ShareCheckResponse(String displayName, boolean onCoachRoster, boolean bookable) {
        public static ShareCheckResponse of(ShareService.ShareCheck check) {
            return new ShareCheckResponse(check.displayName(), check.onCoachRoster(), check.bookable());
        }
    }

    public record InvitationDateDto(String date, String startTime, int durationMinutes, String startsAtUtc, boolean open) {
    }

    public record InvitationClashDto(String date, String startTime, String otherCoachFirstName, String otherStartTime,
                                     int otherDurationMinutes) {
    }

    /** {@code status}: OPEN, or EXPIRED once every date has started (worked out from the clock, B8). */
    public record InvitationDto(String inviteId, String coachId, String coachFirstName, String coachLastName, String studentId,
                                String studentName, String inviterSkater, String inviterName, boolean series, List<InvitationDateDto> dates,
                                Integer priceMinor, Integer shareMinor, int skaters, String currency, String status,
                                List<InvitationClashDto> clashes) {
        public static InvitationDto of(ShareService.Invitation invitation) {
            return new InvitationDto(invitation.inviteId(), invitation.coachId(), invitation.coachFirstName(),
                    invitation.coachLastName(), invitation.studentId(), invitation.studentName(),
                    invitation.inviterSkater(), invitation.inviterName(), invitation.series(),
                    invitation.dates().stream().map(invitationDate -> new InvitationDateDto(invitationDate.date().toString(),
                            invitationDate.startTime().toString(), invitationDate.durationMinutes(),
                            invitationDate.startsAtUtc().toString(), invitationDate.open())).toList(),
                    invitation.priceMinor(), invitation.shareMinor(), invitation.skaters(), invitation.currency(),
                    invitation.status(),
                    invitation.clashes().stream().map(clash -> new InvitationClashDto(clash.date().toString(),
                            clash.startTime().toString(), clash.otherCoachFirstName(), clash.otherStart().toString(),
                            clash.otherDurationMinutes())).toList());
        }
    }

    public record InviteBody(String inviteId) {
    }

    public record AnsweredDto(String studentName, String coachFirstName, List<String> done, List<String> skipped) {
        public static AnsweredDto of(ShareService.Answered answered) {
            return new AnsweredDto(answered.studentName(), answered.coachFirstName(), dates(answered.done()), dates(answered.skipped()));
        }

        public static AnsweredDto of(CancellationService.Answered answered) {
            return new AnsweredDto(null, null, dates(answered.done()), dates(answered.skipped()));
        }
    }

    /** The staying family's answer for one or several dates of one skater's lesson at one time. */
    public record WaitingBody(String coachId, String studentId, String startTime, List<String> dates) {
    }

    /** Invite a skater to a freed place: that one lesson only. */
    public record FreedPlaceBody(String coachId, String studentId, String date, String startTime, String shareCode) {
    }

    public record FilledDto(String displayName, boolean sibling) {
        public static FilledDto of(ShareService.Filled filled) {
            return new FilledDto(filled.displayName(), filled.sibling());
        }
    }

    private static List<String> dates(List<LocalDate> ds) {
        return ds.stream().map(LocalDate::toString).toList();
    }
}
