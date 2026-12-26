package com.bladebook.api.client.dto;

import com.bladebook.core.domain.Acceptance;
import com.bladebook.core.domain.CoachName;
import com.bladebook.core.domain.CoachPublicProfile;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.FamilyEmails;
import com.bladebook.core.domain.PaymentTypes;
import com.bladebook.core.domain.RegistrationRequest;
import com.bladebook.core.domain.StudentStatus;
import com.bladebook.core.service.FamilyService;
import com.bladebook.core.service.RegistrationService;

import java.util.ArrayList;
import java.util.List;

/**
 * What the family website sends and gets back. The only IDs that leave api-client are the family's own:
 * its skaters' IDs, and the ID of each coach who has approved one of its skaters (a waiting family gets no
 * coach ID). Booking sends them back, and every one is checked against the family's links (ADR-MASTER
 * section 16). Another family's IDs never leave.
 */
public final class FamilyDtos {

    private FamilyDtos() {
    }

    /** Step 1: the coach a code belongs to. Names only (A6). Initials stand in for a photo (A1). */
    public record CoachLookupResponse(String firstName, String lastName, String initials) {
        public static CoachLookupResponse of(CoachName name) {
            return new CoachLookupResponse(name.firstName(), name.lastName(), name.initials());
        }
    }

    public record SkaterBody(String name, String skatingOrg, String registrationNumber, List<String> coachCodes) {
    }

    /** The whole sign-up. The login email comes from the token, not from here. */
    public record RegistrationBody(String firstName, String lastName, String phone, String relationship,
                                   List<String> coachCodes, List<SkaterBody> skaters, AcceptanceBody acceptance) {
        public RegistrationRequest toRequest() {
            List<RegistrationRequest.SkaterRequest> ks = new ArrayList<>();
            for (SkaterBody skater : skaters == null ? List.<SkaterBody>of() : skaters) {
                if (skater != null) {
                    ks.add(new RegistrationRequest.SkaterRequest(skater.name(), skater.skatingOrg(),
                            skater.registrationNumber(), skater.coachCodes()));
                }
            }
            return new RegistrationRequest(firstName, lastName, phone, relationship, coachCodes, ks,
                    // Null when the box wasn't ticked; Acceptance.check refuses it.
                    acceptance == null ? null : new Acceptance.Request(acceptance.termsVersion(), acceptance.privacyVersion()));
        }
    }

    /** The versions the website showed beside its ticked box; the server stamps the time. */
    public record AcceptanceBody(String termsVersion, String privacyVersion) {
    }

    public record ContactBody(String firstName, String lastName, String phone) {
    }

    /**
     * Profile → Emails you get: the family's emails, each on or off. On a request both must be there, so a missing one is
     * refused rather than read as off.
     */
    public record EmailSwitches(Boolean dayOf, Boolean bookingConfirmation) {

        static EmailSwitches of(FamilyEmails emails) {
            return new EmailSwitches(emails.dayOf(), emails.bookingConfirmation());
        }

        public FamilyEmails toEmails() {
            if (dayOf == null || bookingConfirmation == null) {
                throw DomainException.invalid("emailSwitches", "Choose on or off for each email.");
            }
            return new FamilyEmails(dayOf, bookingConfirmation);
        }
    }

    /** Profile → Add a skater. {@code coachIds}: approved coaches only, the IDs this API gave the family. */
    public record AddSkaterBody(String name, String skatingOrg, String registrationNumber, List<String> coachIds, boolean noCoach) {
        public RegistrationService.AddSkater toRequest() {
            return new RegistrationService.AddSkater(name, skatingOrg, registrationNumber, coachIds, noCoach);
        }
    }

    /** Profile → Add a coach: the coach's code, resolved on the server, and the family's skaters who'll join them. */
    public record AddCoachBody(String coachCode, List<String> studentIds) {
    }

    public record PaymentDto(PaymentTypes.Type type, String handle) {
    }

    /** An approved coach's contact details, as the coach chose to show them. */
    public record CoachDetailsDto(String phone, String email, List<PaymentDto> payments) {
        static CoachDetailsDto of(CoachPublicProfile profile) {
            if (profile == null) {
                return null;
            }
            List<PaymentDto> on = new ArrayList<>();
            for (PaymentTypes.Type paymentType : PaymentTypes.Type.values()) {
                if (profile.payments().isOn(paymentType)) {
                    on.add(new PaymentDto(paymentType, profile.payments().handle(paymentType).orElse(null)));
                }
            }
            return new CoachDetailsDto(profile.shownPhone(), profile.shownEmail(), on);
        }
    }

    public record CoachDto(String coachId, String firstName, String lastName, String status, List<String> skaterNames,
                           List<String> waitingNames, CoachDetailsDto details) {
    }

    public record CoachStatusDto(String coachId, String firstName, String lastName, String status) {
    }

    public record SkaterDto(String studentId, String name, boolean isMinor, String skatingOrg, String registrationNumber,
                            List<CoachStatusDto> coaches, String shareCode) {
    }

    public record ContactDto(String firstName, String lastName, String email, String phone, String relationship) {
    }

    public record FamilyResponse(ContactDto contact, EmailSwitches emailSwitches, boolean waiting, List<SkaterDto> skaters,
                                 List<CoachDto> coaches) {
        public static FamilyResponse of(FamilyService.FamilyView view) {
            FamilyService.Contact contact = view.contact();
            List<SkaterDto> skaters = view.skaters().stream().map(skater -> new SkaterDto(skater.studentId(), skater.name(),
                    skater.isMinor(), skater.skatingOrg().name(), skater.registrationNumber(), skater.coaches().stream()
                    .map(coach -> new CoachStatusDto(activeOnly(coach.coachId(), coach.status()), coach.firstName(),
                            coach.lastName(), coach.status().name())).toList(),
                    skater.shareCode())).toList();
            List<CoachDto> coaches = view.coaches().stream().map(coach -> new CoachDto(
                    activeOnly(coach.coachId(), coach.status()), coach.firstName(), coach.lastName(), coach.status().name(),
                    coach.skaterNames(), coach.waitingNames(), CoachDetailsDto.of(coach.details()))).toList();
            return new FamilyResponse(new ContactDto(contact.firstName(), contact.lastName(), contact.email(), contact.phone(),
                    contact.relationship().name()), EmailSwitches.of(view.emails()), view.waiting(), skaters, coaches);
        }
    }

    /** A coach's ID only once they've approved: a waiting family reads nothing of the coach but the name. */
    private static String activeOnly(String coachId, StudentStatus status) {
        return status == StudentStatus.ACTIVE ? coachId : null;
    }
}
