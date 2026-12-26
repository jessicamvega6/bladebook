package com.bladebook.core.service;

import com.bladebook.core.domain.AcceptanceFixtures;
import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.CoachRepository;
import com.bladebook.core.data.DynamoDbLocal;
import com.bladebook.core.domain.BusinessEmails;
import com.bladebook.core.domain.CoachCode;
import com.bladebook.core.domain.CoachProfile;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.LatePaymentSettings;
import com.bladebook.core.domain.Email;
import com.bladebook.core.domain.LinkToken;
import com.bladebook.core.domain.PaymentTypes.Type;
import com.bladebook.core.service.CoachProfileService.BusinessDetails;
import com.bladebook.core.service.CoachProfileService.Details;
import com.bladebook.core.service.CoachProfileService.Payments;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The business-details step, Profile → Details and Payments, and the coach code. */
class CoachProfileServiceTest {

    private static final String LOGIN = "dana.whitfield@gmail.com";

    private static final Instant START = Instant.parse("2026-11-16T20:15:00Z"); // 2:15 PM in Chicago

    /** A clock the test moves on. */
    static final class TestClock extends Clock {
        Instant now = START;

        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }

        void advance(Duration duration) { now = now.plus(duration); }
    }

    private CoachRepository repo;
    private Deque<CoachCode> queued;
    private CoachProfileService service;
    private AccessContext ctx;
    private LocalOutbox outbox;
    private TestClock clock;
    private int tokens;

    @BeforeEach
    void setUp() {
        DynamoDbLocal.Fixture fixture = DynamoDbLocal.freshTable();
        repo = new CoachRepository(fixture.clients, fixture.table);
        queued = new ArrayDeque<>();
        clock = new TestClock();
        outbox = new LocalOutbox(clock);
        tokens = 0;
        Supplier<CoachCode> random = CoachProfileService.randomCodes();
        service = new CoachProfileService(repo, () -> queued.isEmpty() ? random.get() : queued.poll(),
                new CoachProfileService.ConfirmationMail(outbox, "https://app.bladebook.test/", clock, () -> "token-" + (++tokens)),
                AcceptanceFixtures.VERSIONS);
        ctx = new AccessContext(UUID.randomUUID().toString());
    }

    /** The token in the newest confirmation email's link. */
    private String lastToken() {
        String url = (String) outbox.list().get(0).email().data().get("confirmUrl");
        return url.substring(url.lastIndexOf('/') + 1);
    }

    private static final LatePaymentSettings.Request NO_LATE_FEE = new LatePaymentSettings.Request(false, null, null, false, null, false);

    private static BusinessDetails sameEmail() {
        return new BusinessDetails("Dana", "Whitfield", true, null, "(205) 555-0142", "America/Chicago", "USD",
                new Payments("Venmo or cash at the rink.", EnumSet.of(Type.CASH, Type.VENMO),
                Map.of(Type.VENMO, "@dana-skates"), NO_LATE_FEE), AcceptanceFixtures.TICKED);
    }

    private static BusinessDetails differentEmail(String address) {
        return new BusinessDetails("Dana", "Whitfield", false, address, "416-555-0188", "America/Chicago", "CAD",
                new Payments(null, EnumSet.noneOf(Type.class), Map.of(), NO_LATE_FEE), AcceptanceFixtures.TICKED);
    }

    // ---- business details: login email ----

    @Test
    void withTheLoginEmailTheCodeWorksAtOnce() {
        CoachProfile profile = service.completeSignup(ctx, LOGIN, sameEmail());

        assertThat(profile.businessEmail()).isEqualTo(LOGIN);
        assertThat(profile.pendingBusinessEmail()).isNull();
        assertThat(profile.codeWorks()).isTrue();
        assertThat(profile.payments().isOn(Type.VENMO)).isTrue();
        assertThat(profile.paymentInstructions()).isEqualTo("Venmo or cash at the rink.");
        assertThat(profile.phone()).isEqualTo("(205) 555-0142");
        assertThat(service.profile(ctx)).isEqualTo(profile);
    }

    @Test
    void typingTheLoginEmailAsTheDifferentEmailCountsAsTheLoginEmail() {
        CoachProfile profile = service.completeSignup(ctx, LOGIN, differentEmail("Dana.Whitfield@Gmail.com"));
        assertThat(profile.businessEmail()).isEqualTo(LOGIN);
        assertThat(profile.codeWorks()).isTrue();
    }

    // ---- business details: different email ----

    @Test
    void withADifferentEmailTheCodeWaitsForTheLink() {
        CoachProfile profile = service.completeSignup(ctx, LOGIN, differentEmail("lessons@dana.com"));

        assertThat(profile.businessEmail()).isNull(); // the login email is not a fallback
        assertThat(profile.pendingBusinessEmails()).containsOnlyKeys("lessons@dana.com");
        assertThat(profile.codeWorks()).isFalse();
        assertThat(profile.currency()).isEqualTo(CoachProfile.Currency.CAD);
        assertThat(profile.coachCode()).isNotNull();
    }

    @Test
    void aDifferentEmailMustBeAnEmail() {
        assertThatThrownBy(() -> service.completeSignup(ctx, LOGIN, differentEmail("lessons")))
                .isInstanceOf(DomainException.class)
                .extracting("field").isEqualTo("businessEmail");
    }

    // ---- business details: checks ----

    @Test
    void withoutTheBoxNothingIsWritten() {
        BusinessDetails unticked = new BusinessDetails("Dana", "Whitfield", true, null, "(205) 555-0142", "America/Chicago", "USD",
                new Payments(null, EnumSet.noneOf(Type.class), Map.of(), NO_LATE_FEE), null);
        assertThatThrownBy(() -> service.completeSignup(ctx, LOGIN, unticked))
                .isInstanceOf(DomainException.class).extracting("field").isEqualTo("acceptance");
        assertThat(repo.find(ctx)).isEmpty();
    }

    @Test
    void signingUpTwiceIsRefused() {
        service.completeSignup(ctx, LOGIN, sameEmail());
        assertThatThrownBy(() -> service.completeSignup(ctx, LOGIN, sameEmail()))
                .isInstanceOf(DomainException.class)
                .extracting("reason").isEqualTo(DomainException.Reason.CONFLICT);
    }

    @Test
    void everyFieldIsCheckedBeforeAnythingIsWritten() {
        BusinessDetails noTimezone = new BusinessDetails("Dana", "Whitfield", true, null, "(205) 555-0142", "Mars/Base", "USD",
                new Payments(null, EnumSet.noneOf(Type.class), Map.of(), NO_LATE_FEE), AcceptanceFixtures.TICKED);
        assertThatThrownBy(() -> service.completeSignup(ctx, LOGIN, noTimezone))
                .isInstanceOf(DomainException.class)
                .extracting("field").isEqualTo("coachTimezone");

        BusinessDetails noPhone = new BusinessDetails("Dana", "Whitfield", true, null, " ", "America/Chicago", "USD",
                new Payments(null, EnumSet.noneOf(Type.class), Map.of(), NO_LATE_FEE), AcceptanceFixtures.TICKED);
        assertThatThrownBy(() -> service.completeSignup(ctx, LOGIN, noPhone))
                .isInstanceOf(DomainException.class)
                .extracting("field").isEqualTo("phone");                       // required (owner, 2026-12-03)

        BusinessDetails venmoNoHandle = new BusinessDetails("Dana", "Whitfield", true, null, "(205) 555-0142", "America/Chicago",
                "USD", new Payments(null, EnumSet.of(Type.VENMO), Map.of(), NO_LATE_FEE), AcceptanceFixtures.TICKED);
        assertThatThrownBy(() -> service.completeSignup(ctx, LOGIN, venmoNoHandle))
                .isInstanceOf(DomainException.class)
                .extracting("field").isEqualTo("venmoHandle");

        assertThat(repo.find(ctx)).isEmpty();
    }

    @Test
    void theLoginEmailComesFromTheTokenAndMustBeValid() {
        assertThatThrownBy(() -> service.completeSignup(ctx, "not-an-email", sameEmail()))
                .isInstanceOf(DomainException.class);
    }

    // ---- collision retry ----

    @Test
    void aTakenCodeIsRetriedWithANewOne() {
        CoachProfile first = service.completeSignup(ctx, LOGIN, sameEmail());
        AccessContext other = new AccessContext(UUID.randomUUID().toString());
        CoachCode fresh = CoachCode.parse("AAAA-BBBB");
        queued.addAll(List.of(first.coachCode(), first.coachCode(), fresh));

        CoachProfile second = service.completeSignup(other, "sam@gmail.com", sameEmail());

        assertThat(second.coachCode()).isEqualTo(fresh);
        assertThat(queued).isEmpty();
    }

    @Test
    void retryingGivesUpAfterFiveTakenCodes() {
        CoachProfile first = service.completeSignup(ctx, LOGIN, sameEmail());
        for (int attempt = 0; attempt < CoachProfileService.CODE_ATTEMPTS; attempt++) {
            queued.add(first.coachCode());
        }
        AccessContext other = new AccessContext(UUID.randomUUID().toString());

        assertThatThrownBy(() -> service.completeSignup(other, "sam@gmail.com", sameEmail()))
                .isInstanceOf(IllegalStateException.class);
        assertThat(repo.find(other)).isEmpty();
    }

    // ---- profile ----

    @Test
    void aCoachWithNoProfileIsNotFound() {
        assertThatThrownBy(() -> service.profile(ctx))
                .isInstanceOf(DomainException.class)
                .extracting("reason").isEqualTo(DomainException.Reason.NOT_FOUND);
    }

    // ---- details ----

    @Test
    void detailsUpdateNamesPhoneAndTimeZoneOnly() {
        CoachProfile before = service.completeSignup(ctx, LOGIN, sameEmail());

        CoachProfile after = service.updateDetails(ctx, new Details(" Danielle ", "Whitfield", "205-555-0199", "America/Toronto"));

        assertThat(after.firstName()).isEqualTo("Danielle");
        assertThat(after.phone()).isEqualTo("205-555-0199");
        assertThat(service.profile(ctx).phone()).isEqualTo("205-555-0199");
        assertThat(after.coachTimezone()).isEqualTo("America/Toronto");
        assertThat(after.currency()).isEqualTo(before.currency());
        assertThat(after.coachCode()).isEqualTo(before.coachCode());
        assertThat(after.payments()).isEqualTo(before.payments());
    }

    @Test
    void badDetailsChangeNothing() {
        CoachProfile before = service.completeSignup(ctx, LOGIN, sameEmail());
        assertThatThrownBy(() -> service.updateDetails(ctx, new Details("", "Whitfield", null, "America/Chicago")))
                .isInstanceOf(DomainException.class);
        assertThat(service.profile(ctx)).isEqualTo(before);
    }

    @Test
    void thePhoneCantBeCleared() {
        CoachProfile before = service.completeSignup(ctx, LOGIN, sameEmail());
        assertThatThrownBy(() -> service.updateDetails(ctx, new Details("Dana", "Whitfield", "", "America/Chicago")))
                .isInstanceOf(DomainException.class)
                .extracting("field").isEqualTo("phone");                       // required (owner, 2026-12-03)
        assertThat(service.profile(ctx)).isEqualTo(before);
    }

    // ---- payments ----

    @Test
    void paymentsAreSavedWhole() {
        service.completeSignup(ctx, LOGIN, sameEmail());

        CoachProfile after = service.updatePayments(ctx, new Payments("Interac e-transfer", EnumSet.of(Type.PAYPAL),
                Map.of(Type.PAYPAL, "paypal.me/dana", Type.VENMO, "@dana-skates"), null));

        assertThat(after.paymentInstructions()).isEqualTo("Interac e-transfer");
        assertThat(after.payments().isOn(Type.PAYPAL)).isTrue();
        assertThat(after.payments().isOn(Type.VENMO)).isFalse();
        assertThat(after.payments().handle(Type.VENMO)).contains("@dana-skates"); // switched off, handle kept
        assertThat(after.payments().isOn(Type.CASH)).isFalse();
    }

    private static Payments late(LatePaymentSettings.Request request) {
        return new Payments(null, EnumSet.noneOf(Type.class), Map.of(), request);
    }

    private static BusinessDetails signupWith(LatePaymentSettings.Request request) {
        return new BusinessDetails("Dana", "Whitfield", true, null, "(205) 555-0142", "America/Chicago", "USD", late(request), AcceptanceFixtures.TICKED);
    }

    @Test
    void signUpMakesTheCoachChooseTheLateFeeAndWritesNothingUntilThen() {
        assertThatThrownBy(() -> service.completeSignup(ctx, LOGIN, signupWith(null)))
                .isInstanceOf(DomainException.class).extracting("field").isEqualTo("latePaymentFeeOn");
        assertThatThrownBy(() -> service.profile(ctx)).isInstanceOf(DomainException.class);
    }

    @Test
    void theLateSettingsChosenAtSignUpAreSaved() {
        service.completeSignup(ctx, LOGIN, signupWith(new LatePaymentSettings.Request(true, 1000, 7, true, 7, true)));

        LatePaymentSettings saved = service.profile(ctx).latePayments();
        assertThat(saved.feeMinor()).isEqualTo(1000);
        assertThat(saved.feeDays()).isEqualTo(7);
        assertThat(saved.blockDays()).isEqualTo(7);
        assertThat(saved.feeSince()).isNotNull().isEqualTo(saved.acknowledgedAt());
    }

    @Test
    void switchingALateSettingOffRemovesWhatItHeld() {
        service.completeSignup(ctx, LOGIN, signupWith(new LatePaymentSettings.Request(true, 1000, 7, true, 7, true)));

        CoachProfile after = service.updatePayments(ctx, late(new LatePaymentSettings.Request(false, null, null, true, 7, false)));

        assertThat(after.latePayments().feeOn()).isFalse();
        assertThat(after.latePayments().blockDays()).isEqualTo(7);
        assertThat(service.profile(ctx)).isEqualTo(after);
    }

    @Test
    void aSaveWithNoLateSettingsLeavesThemAlone() {
        service.completeSignup(ctx, LOGIN, signupWith(new LatePaymentSettings.Request(true, 1000, 7, false, null, false)));
        LatePaymentSettings before = service.profile(ctx).latePayments();

        service.updatePayments(ctx, late(null));

        assertThat(service.profile(ctx).latePayments()).isEqualTo(before);
    }

    @Test
    void switchingOnWithoutAHandleIsRefused() {
        service.completeSignup(ctx, LOGIN, sameEmail());
        assertThatThrownBy(() -> service.updatePayments(ctx, new Payments(null, EnumSet.of(Type.CASHAPP), Map.of(), null)))
                .isInstanceOf(DomainException.class)
                .extracting("field").isEqualTo("cashappHandle");
    }

    // ---- rotate ----

    @Test
    void rotatingGivesANewCode() {
        CoachProfile before = service.completeSignup(ctx, LOGIN, sameEmail());
        CoachProfile after = service.rotateCode(ctx);
        assertThat(after.coachCode()).isNotEqualTo(before.coachCode());
        assertThat(service.profile(ctx).coachCode()).isEqualTo(after.coachCode());
    }

    @Test
    void rotatingRetriesATakenCode() {
        CoachProfile dana = service.completeSignup(ctx, LOGIN, sameEmail());
        AccessContext other = new AccessContext(UUID.randomUUID().toString());
        service.completeSignup(other, "sam@gmail.com", sameEmail());
        CoachCode fresh = CoachCode.parse("AAAA-BBBB");
        queued.addAll(List.of(dana.coachCode(), fresh));

        assertThat(service.rotateCode(other).coachCode()).isEqualTo(fresh);
    }

    @Test
    void rotatingNeverLandsOnTheSameCode() {
        CoachProfile dana = service.completeSignup(ctx, LOGIN, differentEmail("lessons@dana.com"));
        CoachCode fresh = CoachCode.parse("AAAA-BBBB");
        queued.addAll(List.of(dana.coachCode(), fresh));

        assertThat(service.rotateCode(ctx).coachCode()).isEqualTo(fresh);
    }

    // ---- business email (architecture.md section 6.13) ----

    @Test
    void signingUpWithADifferentEmailSendsItsConfirmationLink() {
        CoachProfile profile = service.completeSignup(ctx, LOGIN, differentEmail("lessons@dana.com"));

        assertThat(outbox.list()).hasSize(1);
        Email email = outbox.list().get(0).email();
        assertThat(email.template()).isEqualTo("business-email-confirmation");
        assertThat(email.to()).isEqualTo("lessons@dana.com"); // the new address, not the login email
        assertThat(email.fromName()).isEqualTo("BladeBook");
        assertThat(email.replyTo()).isNull();
        assertThat(email.data()).containsEntry("coachFirst", "Dana").containsEntry("newEmail", "lessons@dana.com")
                .containsEntry("confirmUrl", "https://app.bladebook.test/#/confirm-email/token-1")
                .containsEntry("expiresAt", "Thu, Nov 19 at 2:15 PM"); // 3 days, in the coach's time zone
        // only the token's hash is kept
        assertThat(profile.pendingBusinessEmails().get("lessons@dana.com"))
                .isEqualTo(BusinessEmails.Link.sentAt(LinkToken.hash("token-1"), START));
        assertThat(service.profile(ctx).pendingBusinessEmails()).isEqualTo(profile.pendingBusinessEmails());
    }

    @Test
    void signingUpWithTheLoginEmailSendsNothing() {
        service.completeSignup(ctx, LOGIN, sameEmail());
        assertThat(outbox.list()).isEmpty();
    }

    @Test
    void confirmingFromTheLinkMakesTheCodeWork() {
        service.completeSignup(ctx, LOGIN, differentEmail("lessons@dana.com"));
        clock.advance(Duration.ofDays(2));

        CoachProfileService.Confirmed confirmed = service.confirmBusinessEmail(ctx, lastToken());

        assertThat(confirmed.address()).isEqualTo("lessons@dana.com");
        assertThat(confirmed.profile().businessEmail()).isEqualTo("lessons@dana.com");
        assertThat(confirmed.profile().codeWorks()).isTrue();
        assertThat(confirmed.profile().pendingBusinessEmails()).isEmpty();
        assertThat(service.profile(ctx)).isEqualTo(confirmed.profile());
    }

    @Test
    void aLinkWorksOnce() {
        service.completeSignup(ctx, LOGIN, differentEmail("lessons@dana.com"));
        String token = lastToken();
        service.confirmBusinessEmail(ctx, token);

        assertThatThrownBy(() -> service.confirmBusinessEmail(ctx, token))
                .isInstanceOf(DomainException.class).hasMessage(BusinessEmails.LINK_DOESNT_WORK);
        assertThatThrownBy(() -> service.checkBusinessEmailLink(ctx, token)).hasMessage(BusinessEmails.LINK_DOESNT_WORK);
    }

    @Test
    void aLinkStopsWorkingAfterThreeDays() {
        service.completeSignup(ctx, LOGIN, differentEmail("lessons@dana.com"));
        String token = lastToken();
        clock.advance(Duration.ofDays(3));

        assertThatThrownBy(() -> service.confirmBusinessEmail(ctx, token))
                .isInstanceOf(DomainException.class)
                .hasMessage(BusinessEmails.LINK_DOESNT_WORK)
                .extracting("reason").isEqualTo(DomainException.Reason.CONFLICT);
        assertThat(service.profile(ctx).codeWorks()).isFalse();
    }

    @Test
    void resendGivesANewLinkAndTheOldOneStopsWorking() {
        service.completeSignup(ctx, LOGIN, differentEmail("lessons@dana.com"));
        String first = lastToken();
        clock.advance(Duration.ofMinutes(5));

        CoachProfile profile = service.resendBusinessEmailLink(ctx, "lessons@dana.com");

        assertThat(outbox.list()).hasSize(2);
        String second = lastToken();
        assertThat(second).isNotEqualTo(first);
        assertThat(profile.pendingBusinessEmails().get("lessons@dana.com").expiresAt())
                .isEqualTo(clock.now.plus(Duration.ofDays(3)));
        assertThatThrownBy(() -> service.confirmBusinessEmail(ctx, first)).hasMessage(BusinessEmails.LINK_DOESNT_WORK);
        assertThat(service.confirmBusinessEmail(ctx, second).profile().codeWorks()).isTrue();
    }

    @Test
    void resendRightAwaySendsNothing() {
        service.completeSignup(ctx, LOGIN, differentEmail("lessons@dana.com"));
        assertThatThrownBy(() -> service.resendBusinessEmailLink(ctx, "lessons@dana.com"))
                .isInstanceOf(DomainException.class);
        assertThat(outbox.list()).hasSize(1);
    }

    @Test
    void checkingALinkNamesItsAddressAndChangesNothing() {
        service.completeSignup(ctx, LOGIN, differentEmail("lessons@dana.com"));
        CoachProfile before = service.profile(ctx);

        assertThat(service.checkBusinessEmailLink(ctx, lastToken())).isEqualTo("lessons@dana.com");
        assertThat(service.profile(ctx)).isEqualTo(before);
        assertThatThrownBy(() -> service.checkBusinessEmailLink(ctx, null)).hasMessage(BusinessEmails.LINK_DOESNT_WORK);
        assertThatThrownBy(() -> service.checkBusinessEmailLink(ctx, "x".repeat(500))).hasMessage(BusinessEmails.LINK_DOESNT_WORK);
    }

    @Test
    void anotherCoachsLinkMatchesNothing() {
        service.completeSignup(ctx, LOGIN, differentEmail("lessons@dana.com"));
        String danasToken = lastToken();
        AccessContext sam = new AccessContext(UUID.randomUUID().toString());
        service.completeSignup(sam, "sam@gmail.com", differentEmail("lessons@sam.com"));

        assertThatThrownBy(() -> service.confirmBusinessEmail(sam, danasToken)).hasMessage(BusinessEmails.LINK_DOESNT_WORK);
        assertThat(service.profile(sam).codeWorks()).isFalse();
    }

    @Test
    void changingTheAddressAtSignUpSendsANewLinkAndKillsTheOldOne() {
        service.completeSignup(ctx, LOGIN, differentEmail("lesons@dana.com"));
        String typo = lastToken();

        CoachProfile profile = service.addBusinessEmail(ctx, "lessons@dana.com", "lesons@dana.com");

        assertThat(profile.pendingBusinessEmails()).containsOnlyKeys("lessons@dana.com");
        assertThat(outbox.list().get(0).email().to()).isEqualTo("lessons@dana.com");
        assertThatThrownBy(() -> service.confirmBusinessEmail(ctx, typo)).hasMessage(BusinessEmails.LINK_DOESNT_WORK);
    }

    @Test
    void onTheProfileANewAddressWaitsAndFamiliesKeepTheCurrentOneUntilItsConfirmed() {
        service.completeSignup(ctx, LOGIN, sameEmail());

        CoachProfile waiting = service.addBusinessEmail(ctx, " club@dana.com ", null);
        assertThat(waiting.businessEmail()).isEqualTo(LOGIN);
        assertThat(waiting.pendingBusinessEmails()).containsOnlyKeys("club@dana.com");
        assertThat(outbox.list().get(0).email().to()).isEqualTo("club@dana.com");

        CoachProfile confirmed = service.confirmBusinessEmail(ctx, lastToken()).profile();
        assertThat(confirmed.businessEmail()).isEqualTo("club@dana.com");
        assertThat(confirmed.coachCode()).isEqualTo(waiting.coachCode()); // the code is untouched

        CoachProfile back = service.chooseBusinessEmail(ctx, LOGIN);
        assertThat(back.businessEmail()).isEqualTo(LOGIN);
        assertThat(service.removeBusinessEmail(ctx, "club@dana.com").confirmedBusinessEmails()).isEmpty();
    }

    @Test
    void aNewAddressMustBeAnEmailAndNotAlreadyListed() {
        service.completeSignup(ctx, LOGIN, sameEmail());
        assertThatThrownBy(() -> service.addBusinessEmail(ctx, "club", null))
                .isInstanceOf(DomainException.class).extracting("field").isEqualTo("address");
        assertThatThrownBy(() -> service.addBusinessEmail(ctx, LOGIN.toUpperCase(), null))
                .isInstanceOf(DomainException.class).hasMessage("That address is already on your list.");
        assertThat(outbox.list()).isEmpty();
    }

    @Test
    void anEmailThatCantBeSentIsSaidSoAndResendStillWorks() {
        CoachProfileService failing = new CoachProfileService(repo, CoachProfileService.randomCodes(),
                new CoachProfileService.ConfirmationMail(email -> { throw new IllegalStateException("SES down"); },
                        "https://app.bladebook.test", clock, () -> "token-x"), AcceptanceFixtures.VERSIONS);
        failing.completeSignup(ctx, LOGIN, sameEmail());

        assertThatThrownBy(() -> failing.addBusinessEmail(ctx, "club@dana.com", null))
                .isInstanceOf(DomainException.class).hasMessageContaining("couldn’t send");
        assertThat(service.profile(ctx).pendingBusinessEmails()).containsOnlyKeys("club@dana.com");
    }

    @Test
    void useMyLoginEmailInsteadMakesTheCodeWork() {
        service.completeSignup(ctx, LOGIN, differentEmail("lessons@dana.com"));
        String token = lastToken();

        CoachProfile profile = service.useLoginEmail(ctx);

        assertThat(profile.businessEmail()).isEqualTo(LOGIN);
        assertThat(profile.codeWorks()).isTrue();
        assertThat(profile.pendingBusinessEmails()).containsOnlyKeys("lessons@dana.com"); // still on the list, still confirmable
        assertThat(service.confirmBusinessEmail(ctx, token).profile().businessEmail()).isEqualTo("lessons@dana.com");
    }

    @Test
    void confirmingRetriesATakenCode() {
        CoachProfile dana = service.completeSignup(ctx, LOGIN, sameEmail());
        AccessContext other = new AccessContext(UUID.randomUUID().toString());
        queued.add(dana.coachCode()); // Sam's pending profile is given Dana's code
        service.completeSignup(other, "sam@gmail.com", differentEmail("lessons@sam.com"));
        CoachCode fresh = CoachCode.parse("AAAA-BBBB");
        queued.add(fresh);

        CoachProfile sam = service.confirmBusinessEmail(other, lastToken()).profile();

        assertThat(sam.coachCode()).isEqualTo(fresh);
        assertThat(sam.codeWorks()).isTrue();
    }

    @Test
    void useMyLoginEmailIsOnlyForACodeThatIsntWorking() {
        service.completeSignup(ctx, LOGIN, sameEmail());
        assertThatThrownBy(() -> service.useLoginEmail(ctx))
                .isInstanceOf(DomainException.class)
                .extracting("reason").isEqualTo(DomainException.Reason.CONFLICT);
    }

    // ---- visibility (Profile → Visibility & texts; ADR-MASTER section 4, "What families see"; A3) ----

    @Test
    void bothContactSwitchesStartOffAndAreSavedAndReadBack() {
        CoachProfile start = service.completeSignup(ctx, LOGIN, sameEmail());
        assertThat(start.displayPhoneToClients()).isFalse();
        assertThat(start.displayEmailToClients()).isFalse();

        CoachProfile after = service.updateVisibility(ctx, true, true);

        assertThat(after.displayPhoneToClients()).isTrue();
        assertThat(after.displayEmailToClients()).isTrue();
        assertThat(service.updateVisibility(ctx, false, true).displayPhoneToClients()).isFalse();
        assertThat(service.profile(ctx).displayEmailToClients()).isTrue();
    }

    @Test
    void showingAPhoneOrEmailThatIsntThereIsRefused() {
        // the email waits for its link
        CoachProfile profile = service.completeSignup(ctx, LOGIN, differentEmail("lessons@dana.com"));
        repo.updateDetails(ctx, profile.toBuilder().phone(null).build());           // signed up before the phone was required
        assertThatThrownBy(() -> service.updateVisibility(ctx, true, false))
                .isInstanceOf(DomainException.class).hasMessage("Add your phone number under Details first.")
                .extracting("field").isEqualTo("showPhone");
        assertThatThrownBy(() -> service.updateVisibility(ctx, false, true))
                .isInstanceOf(DomainException.class).hasMessage("Your business email isn’t confirmed yet. Use the link we emailed you first.")
                .extracting("field").isEqualTo("showEmail");
        assertThat(service.updateVisibility(ctx, false, false).displayPhoneToClients()).isFalse();
    }
}
