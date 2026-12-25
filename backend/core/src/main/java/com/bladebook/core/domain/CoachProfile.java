package com.bladebook.core.domain;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * {@code COACH#<coachId> / PROFILE} (ADR-MASTER section 4). Values are already checked by
 * {@link ProfileRules}; this class only holds them.
 *
 * <p>{@code businessEmail} holds only a <b>confirmed</b> address, or the login email. An address waiting for its link
 * sits in {@code pendingBusinessEmails} with its token's hash and expiry; while a new
 * coach's first address waits, {@code businessEmail} is empty and the coach code doesn't work.
 * {@code confirmedBusinessEmails} are the other confirmed addresses on Profile → Business email's list.
 */
public final class CoachProfile {

    public enum Currency { USD, CAD }

    public static final int DEFAULT_NOTICE_HOURS = 24;
    /**
     * The shortest notice a coach may have (owner, 2026-11-23): editable from Phase 2, up but never below this. It keeps a
     * shared lesson's answer-by time a day before the lesson, well before check-in opens.
     */
    public static final int MIN_NOTICE_HOURS = 24;

    private final String coachId;
    private final String firstName;
    private final String lastName;
    private final String loginEmail;
    private final String businessEmail;
    private final List<String> confirmedBusinessEmails;
    private final Map<String, BusinessEmails.Link> pendingBusinessEmails;
    private final long businessEmailsVersion;
    private final String phone;
    private final String coachTimezone;
    private final Currency currency;
    private final int requiredNoticeHours;
    private final CoachCode coachCode;
    private final String paymentInstructions;
    private final PaymentTypes payments;
    private final LatePaymentSettings latePayments;
    private final boolean displayPhoneToClients;
    private final boolean displayEmailToClients;
    private final boolean smsCancellationAlerts;
    private final CoachEmails emails;

    private CoachProfile(Builder builder) {
        this.coachId = Objects.requireNonNull(builder.coachId, "coachId");
        this.firstName = Objects.requireNonNull(builder.firstName, "firstName");
        this.lastName = Objects.requireNonNull(builder.lastName, "lastName");
        this.loginEmail = Objects.requireNonNull(builder.loginEmail, "loginEmail");
        this.businessEmail = builder.businessEmail;
        this.confirmedBusinessEmails = List.copyOf(builder.confirmedBusinessEmails);
        this.pendingBusinessEmails = Map.copyOf(builder.pendingBusinessEmails);
        this.businessEmailsVersion = builder.businessEmailsVersion;
        this.phone = builder.phone;
        this.coachTimezone = Objects.requireNonNull(builder.coachTimezone, "coachTimezone");
        this.currency = Objects.requireNonNull(builder.currency, "currency");
        if (builder.requiredNoticeHours < MIN_NOTICE_HOURS) {
            throw DomainException.invalid("requiredNoticeHours", "Notice must be at least 24 hours.");
        }
        this.requiredNoticeHours = builder.requiredNoticeHours;
        this.coachCode = Objects.requireNonNull(builder.coachCode, "coachCode");
        this.paymentInstructions = builder.paymentInstructions;
        this.payments = Objects.requireNonNull(builder.payments, "payments");
        this.latePayments = Objects.requireNonNull(builder.latePayments, "latePayments");
        this.displayPhoneToClients = builder.displayPhoneToClients;
        this.displayEmailToClients = builder.displayEmailToClients;
        this.smsCancellationAlerts = builder.smsCancellationAlerts;
        this.emails = Objects.requireNonNull(builder.emails, "emails");
    }

    public static Builder builder() {
        return new Builder();
    }

    public Builder toBuilder() {
        Builder builder = new Builder();
        builder.coachId = coachId;
        builder.firstName = firstName;
        builder.lastName = lastName;
        builder.loginEmail = loginEmail;
        builder.businessEmail = businessEmail;
        builder.confirmedBusinessEmails = confirmedBusinessEmails;
        builder.pendingBusinessEmails = pendingBusinessEmails;
        builder.businessEmailsVersion = businessEmailsVersion;
        builder.phone = phone;
        builder.coachTimezone = coachTimezone;
        builder.currency = currency;
        builder.requiredNoticeHours = requiredNoticeHours;
        builder.coachCode = coachCode;
        builder.paymentInstructions = paymentInstructions;
        builder.payments = payments;
        builder.latePayments = latePayments;
        builder.displayPhoneToClients = displayPhoneToClients;
        builder.displayEmailToClients = displayEmailToClients;
        builder.smsCancellationAlerts = smsCancellationAlerts;
        builder.emails = emails;
        return builder;
    }

    /** The code works (its {@code CODE#} item exists) only once there is a confirmed business email. */
    public boolean codeWorks() {
        return businessEmail != null;
    }

    /** Shown in place of a photo in MVP. */
    public String initials() {
        return firstName.substring(0, 1).toUpperCase() + lastName.substring(0, 1).toUpperCase();
    }

    public String coachId() { return coachId; }
    public String firstName() { return firstName; }
    public String lastName() { return lastName; }
    public String loginEmail() { return loginEmail; }
    /** The confirmed business email, or {@code null} while one waits for its link. */
    public String businessEmail() { return businessEmail; }
    /** The confirmed addresses on the list other than the login email (Profile → Business email). */
    public List<String> confirmedBusinessEmails() { return confirmedBusinessEmails; }
    /** The addresses waiting for their link: address → the token's hash and when the link stops working. */
    public Map<String, BusinessEmails.Link> pendingBusinessEmails() { return pendingBusinessEmails; }
    /** Goes up by one with each change to the list, so two changes at once can't both land (single-use links). */
    public long businessEmailsVersion() { return businessEmailsVersion; }
    /** The waiting address whose link went out last, or {@code null}: what the "not working yet" banner names. */
    public String pendingBusinessEmail() { return businessEmails().newestPending().orElse(null); }

    /** The whole list, for a change to it ({@link Builder#businessEmails}). */
    public BusinessEmails businessEmails() {
        return new BusinessEmails(loginEmail, businessEmail, confirmedBusinessEmails, pendingBusinessEmails);
    }
    public String phone() { return phone; }
    public String coachTimezone() { return coachTimezone; }
    public Currency currency() { return currency; }
    public int requiredNoticeHours() { return requiredNoticeHours; }
    public CoachCode coachCode() { return coachCode; }
    public String paymentInstructions() { return paymentInstructions; }
    public PaymentTypes payments() { return payments; }
    public LatePaymentSettings latePayments() { return latePayments; }
    public boolean displayPhoneToClients() { return displayPhoneToClients; }
    public boolean displayEmailToClients() { return displayEmailToClients; }
    public boolean smsCancellationAlerts() { return smsCancellationAlerts; }
    /** Which of the coach's own emails are switched on (Profile → Emails you get). */
    public CoachEmails emails() { return emails; }

    @Override
    public boolean equals(Object other) {
        if (!(other instanceof CoachProfile)) {
            return false;
        }
        CoachProfile that = (CoachProfile) other;
        return requiredNoticeHours == that.requiredNoticeHours
                && displayPhoneToClients == that.displayPhoneToClients
                && displayEmailToClients == that.displayEmailToClients
                && smsCancellationAlerts == that.smsCancellationAlerts
                && emails.equals(that.emails)
                && coachId.equals(that.coachId) && firstName.equals(that.firstName) && lastName.equals(that.lastName)
                && loginEmail.equals(that.loginEmail)
                && Objects.equals(businessEmail, that.businessEmail)
                && confirmedBusinessEmails.equals(that.confirmedBusinessEmails)
                && pendingBusinessEmails.equals(that.pendingBusinessEmails)
                && businessEmailsVersion == that.businessEmailsVersion
                && Objects.equals(phone, that.phone)
                && coachTimezone.equals(that.coachTimezone) && currency == that.currency
                && coachCode.equals(that.coachCode)
                && Objects.equals(paymentInstructions, that.paymentInstructions)
                && payments.equals(that.payments) && latePayments.equals(that.latePayments);
    }

    @Override
    public int hashCode() {
        return Objects.hash(coachId, firstName, lastName, loginEmail, businessEmail, coachCode);
    }

    /** No personal data: only the ID. */
    @Override
    public String toString() {
        return "CoachProfile[" + coachId + "]";
    }

    public static final class Builder {
        private String coachId;
        private String firstName;
        private String lastName;
        private String loginEmail;
        private String businessEmail;
        private List<String> confirmedBusinessEmails = List.of();
        private Map<String, BusinessEmails.Link> pendingBusinessEmails = Map.of();
        private long businessEmailsVersion;
        private String phone;
        private String coachTimezone;
        private Currency currency = Currency.USD;
        private int requiredNoticeHours = DEFAULT_NOTICE_HOURS;
        private CoachCode coachCode;
        private String paymentInstructions;
        private PaymentTypes payments = PaymentTypes.none();
        private LatePaymentSettings latePayments = LatePaymentSettings.OFF;
        private boolean displayPhoneToClients;
        private boolean displayEmailToClients;
        private boolean smsCancellationAlerts;
        private CoachEmails emails = CoachEmails.ALL_ON;

        private Builder() {
        }

        public Builder coachId(String value) { coachId = value; return this; }
        public Builder firstName(String value) { firstName = value; return this; }
        public Builder lastName(String value) { lastName = value; return this; }
        public Builder loginEmail(String value) { loginEmail = value; return this; }
        public Builder businessEmail(String value) { businessEmail = value; return this; }
        public Builder confirmedBusinessEmails(List<String> value) { confirmedBusinessEmails = value; return this; }
        public Builder pendingBusinessEmails(Map<String, BusinessEmails.Link> value) {
            pendingBusinessEmails = value;
            return this;
        }
        public Builder businessEmailsVersion(long value) { businessEmailsVersion = value; return this; }

        /** Takes the current address and both lists from {@code emails}; the login email isn't changed. */
        public Builder businessEmails(BusinessEmails emails) {
            businessEmail = emails.current();
            confirmedBusinessEmails = emails.confirmed();
            pendingBusinessEmails = new LinkedHashMap<>(emails.pending());
            return this;
        }
        public Builder phone(String value) { phone = value; return this; }
        public Builder coachTimezone(String value) { coachTimezone = value; return this; }
        public Builder currency(Currency value) { currency = value; return this; }
        public Builder requiredNoticeHours(int value) { requiredNoticeHours = value; return this; }
        public Builder coachCode(CoachCode value) { coachCode = value; return this; }
        public Builder paymentInstructions(String value) { paymentInstructions = value; return this; }
        public Builder payments(PaymentTypes value) { payments = value; return this; }
        public Builder latePayments(LatePaymentSettings value) { latePayments = value; return this; }
        public Builder displayPhoneToClients(boolean value) { displayPhoneToClients = value; return this; }
        public Builder displayEmailToClients(boolean value) { displayEmailToClients = value; return this; }
        public Builder smsCancellationAlerts(boolean value) { smsCancellationAlerts = value; return this; }
        public Builder emails(CoachEmails value) { emails = value; return this; }

        public CoachProfile build() {
            return new CoachProfile(this);
        }
    }
}
