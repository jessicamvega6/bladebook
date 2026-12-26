package com.bladebook.api.coach.dto;

import com.bladebook.core.domain.Acceptance;
import com.bladebook.core.domain.BusinessEmails;
import com.bladebook.core.domain.CoachEmails;
import com.bladebook.core.domain.CoachProfile;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.LatePaymentSettings;
import com.bladebook.core.domain.PaymentTypes.Type;
import com.bladebook.core.service.CoachProfileService;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** What api-coach sends and accepts for the profile. Records, so Jackson reads and writes them as is. */
public final class ProfileDtos {

    private ProfileDtos() {
    }

    /** One payment type's switch and handle. {@code handle} is null for cash. */
    public record PaymentTypeDto(Type type, boolean on, String handle) {
    }

    /**
     * One address on Profile → Business email's list: the login email first, then the other confirmed ones in the order
     * they were confirmed, then those waiting for their link, oldest link first. {@code linkExpiresAt} (an instant) only on
     * a waiting address. The token's hash never leaves the server.
     */
    public record EmailRow(String address, boolean current, boolean login, boolean waiting, String linkExpiresAt) {
    }

    /**
     * The two late-payment settings (Batch 38). {@code feeOn} is null only on a request whose coach hasn't chosen. Amounts
     * in minor units. {@code blockAcknowledged}: on a request, the box was ticked; never set on a response.
     */
    public record LatePaymentsDto(Boolean feeOn, Integer feeMinor, Integer feeDays, boolean blockOn, Integer blockDays,
                                  Boolean blockAcknowledged) {

        static LatePaymentsDto of(LatePaymentSettings late) {
            return new LatePaymentsDto(late.feeOn(), late.feeMinor(), late.feeDays(), late.blockOn(), late.blockDays(), null);
        }

        LatePaymentSettings.Request toRequest() {
            return new LatePaymentSettings.Request(feeOn, feeMinor, feeDays, blockOn, blockDays, Boolean.TRUE.equals(blockAcknowledged));
        }
    }

    public record ProfileResponse(
            String firstName, String lastName, String initials,
            String loginEmail, String businessEmail, String pendingBusinessEmail, List<EmailRow> emails,
            String phone, String coachTimezone, String currency, int requiredNoticeHours,
            String coachCode, boolean codeWorks,
            String paymentInstructions, List<PaymentTypeDto> paymentTypes, LatePaymentsDto latePayments,
            /* Profile → Visibility & texts: shown to approved families only. */
            boolean showPhone, boolean showEmail,
            /* Profile → Emails you get. */
            EmailSwitches emailSwitches) {

        public static ProfileResponse of(CoachProfile profile) {
            List<PaymentTypeDto> types = new ArrayList<>();
            for (Type paymentType : Type.values()) {
                types.add(new PaymentTypeDto(paymentType, profile.payments().isOn(paymentType),
                        profile.payments().handle(paymentType).orElse(null)));
            }
            return new ProfileResponse(profile.firstName(), profile.lastName(), profile.initials(),
                    profile.loginEmail(), profile.businessEmail(), profile.pendingBusinessEmail(), emailRows(profile),
                    profile.phone(), profile.coachTimezone(), profile.currency().name(), profile.requiredNoticeHours(),
                    profile.coachCode().display(), profile.codeWorks(),
                    profile.paymentInstructions(), types, LatePaymentsDto.of(profile.latePayments()), profile.displayPhoneToClients(), profile.displayEmailToClients(),
                    EmailSwitches.of(profile.emails()));
        }
    }

    static List<EmailRow> emailRows(CoachProfile profile) {
        List<EmailRow> rows = new ArrayList<>();
        rows.add(new EmailRow(profile.loginEmail(), profile.loginEmail().equals(profile.businessEmail()), true, false, null));
        for (String address : profile.confirmedBusinessEmails()) {
            rows.add(new EmailRow(address, address.equals(profile.businessEmail()), false, false, null));
        }
        profile.pendingBusinessEmails().entrySet().stream()
                .sorted(Map.Entry.comparingByValue(Comparator.comparing(BusinessEmails.Link::expiresAt)))
                .forEach(entry -> rows.add(new EmailRow(entry.getKey(), false, false, true,
                        entry.getValue().expiresAt().toString())));
        return rows;
    }

    /** An address on the business-email list; {@code replaces} only for sign-up step 4's "Change address". */
    public record AddressRequest(String address, String replaces) {
    }

    /** The token from a confirmation link. */
    public record TokenRequest(String token) {
    }

    /** Which address a link is for; with the profile after, once confirmed. */
    public record LinkResponse(String address, ProfileResponse profile) {
    }

    /**
     * Profile → Emails you get: the coach's own emails, each on or off. On a request every switch must be there, so a
     * missing one is refused rather than read as off.
     */
    public record EmailSwitches(Boolean morning, Boolean unpaid, Boolean lateCancellation) {

        static EmailSwitches of(CoachEmails emails) {
            return new EmailSwitches(emails.morning(), emails.unpaid(), emails.lateCancellation());
        }

        public CoachEmails toEmails() {
            if (morning == null || unpaid == null || lateCancellation == null) {
                throw DomainException.invalid("emailSwitches", "Choose on or off for each email.");
            }
            return new CoachEmails(morning, unpaid, lateCancellation);
        }
    }

    /** Profile → Visibility & texts: the two contact switches. */
    public record VisibilityRequest(boolean showPhone, boolean showEmail) {
    }

    /** Sign-up step 3. */
    public record SignupRequest(
            String firstName, String lastName, boolean useLoginEmail, String businessEmail,
            String phone, String coachTimezone, String currency,
            String paymentInstructions, List<PaymentTypeDto> paymentTypes, LatePaymentsDto latePayments,
            AcceptanceDto acceptance) {

        public CoachProfileService.BusinessDetails toDetails() {
            return new CoachProfileService.BusinessDetails(firstName, lastName, useLoginEmail, businessEmail,
                    phone, coachTimezone, currency, payments(paymentInstructions, paymentTypes, latePayments),
                    // Null when the box wasn't ticked; Acceptance.check refuses it.
                    acceptance == null ? null : acceptance.toRequest());
        }
    }

    /** The versions the website showed beside its ticked box; the server stamps the time. */
    public record AcceptanceDto(String termsVersion, String privacyVersion) {

        Acceptance.Request toRequest() {
            return new Acceptance.Request(termsVersion, privacyVersion);
        }
    }

    public record DetailsRequest(String firstName, String lastName, String phone, String coachTimezone) {

        public CoachProfileService.Details toDetails() {
            return new CoachProfileService.Details(firstName, lastName, phone, coachTimezone);
        }
    }

    /** {@code latePayments} null: left as they are. */
    public record PaymentsRequest(String paymentInstructions, List<PaymentTypeDto> paymentTypes, LatePaymentsDto latePayments) {

        public CoachProfileService.Payments toPayments() {
            return payments(paymentInstructions, paymentTypes, latePayments);
        }
    }

    static CoachProfileService.Payments payments(String instructions, List<PaymentTypeDto> types, LatePaymentsDto late) {
        Set<Type> on = EnumSet.noneOf(Type.class);
        Map<Type, String> handles = new EnumMap<>(Type.class);
        if (types != null) {
            for (PaymentTypeDto paymentType : types) {
                if (paymentType == null || paymentType.type() == null) {
                    continue;
                }
                if (paymentType.on()) {
                    on.add(paymentType.type());
                }
                if (paymentType.handle() != null && paymentType.type().hasHandle()) {
                    handles.put(paymentType.type(), paymentType.handle());
                }
            }
        }
        return new CoachProfileService.Payments(instructions, on, handles, late == null ? null : late.toRequest());
    }
}
