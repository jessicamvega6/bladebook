package com.bladebook.core.service;

import com.bladebook.core.domain.AcceptanceFixtures;
import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.domain.ClientRelationship;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.RegistrationRequest;
import com.bladebook.core.domain.RegistrationRequest.SkaterRequest;
import com.bladebook.core.domain.StudentRecord;
import com.bladebook.core.domain.StudentStatus;
import com.bladebook.core.service.FamilyService.FamilyView;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Registration (ADR-MASTER section 5): codes resolved again, a PENDING record per skater per coach. */
class RegistrationServiceTest {

    private FamilyTestSupport t;
    private AccessContext dana;
    private AccessContext ben;

    @BeforeEach
    void setUp() {
        t = new FamilyTestSupport();
        dana = t.coach("Dana", "7K2Q-M9XT");
        ben = t.coach("Ben", "4R8T-WH6C");
    }

    @Test
    void aGuardianWithTwoCoachesWaitsForEach() {
        ClientContext family = FamilyTestSupport.newFamily();

        FamilyView view = t.registration.register(family, "sarah@example.com", FamilyTestSupport.guardian(List.of("7K2Q-M9XT", "4r8twh6c"),
                FamilyTestSupport.skater("Ava Park", "7K2Q-M9XT", "4R8T-WH6C"), FamilyTestSupport.skater("Jack Park", "4R8T-WH6C")));

        assertThat(view.waiting()).isTrue();
        assertThat(view.contact().email()).isEqualTo("sarah@example.com");
        assertThat(view.coaches()).extracting(FamilyService.CoachView::firstName).containsExactly("Ben", "Dana"); // by name
        assertThat(view.coaches().get(0).waitingNames()).containsExactly("Ava Park", "Jack Park");
        assertThat(t.studentRepo.list(dana)).extracting(StudentRecord::studentName).containsExactly("Ava Park");
        assertThat(t.studentRepo.list(ben)).hasSize(2)
                .allSatisfy(student -> assertThat(student.status()).isEqualTo(StudentStatus.PENDING));
    }

    @Test
    void anAdultSkatesThemselves() {
        RegistrationRequest me = new RegistrationRequest("Priya", "Shah", "205-555-0144", "SELF", List.of("7K2Q-M9XT"),
                List.of(new SkaterRequest(null, "USA_HOCKEY", "2027KQ4815MX3T", List.of("7K2Q-M9XT"))), AcceptanceFixtures.TICKED);

        FamilyView view = t.registration.register(FamilyTestSupport.newFamily(), "priya@example.com", me);

        assertThat(view.contact().relationship()).isEqualTo(ClientRelationship.SELF);
        assertThat(view.skaters()).singleElement().satisfies(skater -> {
            assertThat(skater.name()).isEqualTo("Priya Shah");
            assertThat(skater.isMinor()).isFalse();
        });
        StudentRecord studentRecord = t.studentRepo.list(dana).get(0);
        assertThat(studentRecord.relationship()).isEqualTo(ClientRelationship.SELF);
        assertThat(studentRecord.registrationNumber()).isEqualTo("2027KQ4815MX3T");
    }

    @Test
    void aCodeNoCoachHoldsStopsRegistrationAndWritesNothing() {
        ClientContext family = FamilyTestSupport.newFamily();
        assertThatThrownBy(() -> t.registration.register(family, "sarah@example.com",
                FamilyTestSupport.guardian(List.of("7K2Q-M9XT", "AAAA-AAAA"), FamilyTestSupport.skater("Ava Park", "AAAA-AAAA"))))
                .isInstanceOfSatisfying(DomainException.class, error -> {
                    assertThat(error.field()).isEqualTo("coachCodes");
                    assertThat(error.getMessage()).isEqualTo("That code doesn’t match a coach. Check it with your coach. Codes are 8 letters and numbers.");
                });
        assertThat(t.families.account(family)).isEmpty();
        assertThat(t.studentRepo.list(dana)).isEmpty();
    }

    @Test
    void registeringASecondTimeIsAConflict() {
        ClientContext family = FamilyTestSupport.newFamily();
        t.registration.register(family, "sarah@example.com", FamilyTestSupport.guardian(List.of("7K2Q-M9XT"), FamilyTestSupport.skater("Ava Park", "7K2Q-M9XT")));

        assertThatThrownBy(() -> t.registration.register(family, "sarah@example.com",
                FamilyTestSupport.guardian(List.of("7K2Q-M9XT"), FamilyTestSupport.skater("Lily Park", "7K2Q-M9XT"))))
                .isInstanceOfSatisfying(DomainException.class, error -> assertThat(error.reason()).isEqualTo(DomainException.Reason.CONFLICT));
    }

    @Test
    void theSignUpTimeIsStampedOnEachRecord() {
        t.registration.register(FamilyTestSupport.newFamily(), "sarah@example.com",
                FamilyTestSupport.guardian(List.of("7K2Q-M9XT"), FamilyTestSupport.skater("Ava Park", "7K2Q-M9XT")));
        assertThat(t.studentRepo.list(dana).get(0).signedUpAt()).isEqualTo(FamilyTestSupport.NOW);
    }

    @Test
    void whatTheFamilyAgreedToIsSavedWithTheServersTime() {
        ClientContext family = FamilyTestSupport.newFamily();
        t.registration.register(family, "sarah@example.com",
                FamilyTestSupport.guardian(List.of("7K2Q-M9XT"), FamilyTestSupport.skater("Ava Park", "7K2Q-M9XT")));

        assertThat(t.acceptance(family.partitionKey())).containsEntry("termsVersion", "1.0").containsEntry("privacyVersion", "1.0")
                .containsEntry("acceptedAt", FamilyTestSupport.NOW.toString());
    }

    @Test
    void withoutTheBoxNothingIsWritten() {
        ClientContext family = FamilyTestSupport.newFamily();
        RegistrationRequest ticked = FamilyTestSupport.guardian(List.of("7K2Q-M9XT"), FamilyTestSupport.skater("Ava Park", "7K2Q-M9XT"));
        RegistrationRequest unticked = new RegistrationRequest(ticked.firstName(), ticked.lastName(), ticked.phone(),
                ticked.relationship(), ticked.coachCodes(), ticked.skaters(), null);

        assertThatThrownBy(() -> t.registration.register(family, "sarah@example.com", unticked))
                .isInstanceOfSatisfying(DomainException.class, error -> assertThat(error.field()).isEqualTo("acceptance"));
        assertThat(t.families.account(family)).isEmpty();
        assertThat(t.studentRepo.list(dana)).isEmpty();
    }

    // ------------------------------------------------ Profile: Add a skater and Add a coach (A9; item k)

    private ClientContext parkWithAvaAtDana() {
        ClientContext park = FamilyTestSupport.newFamily();
        t.registration.register(park, "sarah@example.com", FamilyTestSupport.guardian(List.of("7K2Q-M9XT"),
                FamilyTestSupport.skater("Ava Park", "7K2Q-M9XT")));
        return park;
    }

    private static FamilyService.SkaterView skater(FamilyView view, String name) {
        return view.skaters().stream().filter(candidate -> candidate.name().equals(name)).findFirst().orElseThrow();
    }

    @Test
    void anAddedSkaterWaitsForEachCoachPicked() {
        ClientContext park = parkWithAvaAtDana();
        t.studentRepo.list(dana).forEach(student -> t.links.approved(t.studentRepo.approve(dana, student.studentId())));

        FamilyView view = t.registration.addSkater(park, new RegistrationService.AddSkater(" Lily Park ", "USFS", "3407715", List.of(dana.coachId()), false));

        assertThat(skater(view, "Lily Park").isMinor()).isTrue();
        assertThat(skater(view, "Lily Park").coaches()).singleElement().satisfies(coach -> {
            assertThat(coach.firstName()).isEqualTo("Dana");
            assertThat(coach.status()).isEqualTo(StudentStatus.PENDING);
        });
        assertThat(t.studentRepo.list(dana)).extracting(StudentRecord::studentName).containsExactlyInAnyOrder("Ava Park", "Lily Park");
        assertThat(t.studentRepo.list(dana).stream().filter(student -> student.studentName().equals("Lily Park")).findFirst().orElseThrow().clientName())
                .isEqualTo("Sarah Park");
    }

    @Test
    void noneOfMyCoachesYetWritesTheSkaterAndNoCoachIsAsked() {
        ClientContext park = parkWithAvaAtDana();

        FamilyView view = t.registration.addSkater(park, new RegistrationService.AddSkater("Lily Park", "LEARN_TO_SKATE_USA", "3407715", List.of(), true));

        assertThat(skater(view, "Lily Park").coaches()).isEmpty();
        assertThat(t.studentRepo.list(dana)).hasSize(1);
        assertThat(t.studentRepo.list(ben)).isEmpty();
    }

    @Test
    void addingASkaterMustChooseCoachesOrNoneAndOnlyTheFamilysOwnCoaches() {
        ClientContext park = parkWithAvaAtDana();
        assertThatThrownBy(() -> t.registration.addSkater(park, new RegistrationService.AddSkater("Lily Park", "USFS", "3407715", List.of(), false)))
                .hasMessage("Pick each coach Lily Park will take lessons with, or “None of my coaches yet”.");
        assertThatThrownBy(() -> t.registration.addSkater(park, new RegistrationService.AddSkater("Lily Park", "USFS", "3407715", List.of(dana.coachId()), true)))
                .hasMessage("Pick coaches or “None of my coaches yet”, not both.");
        assertThatThrownBy(() -> t.registration.addSkater(park, new RegistrationService.AddSkater("Lily Park", "USFS", "3407715", List.of(ben.coachId()), false)))
                .hasMessage("Pick from your approved coaches. For any other coach, use Add a coach.");
        // Dana hasn't approved anyone yet, so she isn't offered either.
        assertThatThrownBy(() -> t.registration.addSkater(park, new RegistrationService.AddSkater("Lily Park", "USFS", "3407715", List.of(dana.coachId()), false)))
                .hasMessage("Pick from your approved coaches. For any other coach, use Add a coach.");
        assertThatThrownBy(() -> t.registration.addSkater(park, new RegistrationService.AddSkater(" ", "USFS", "3407715", List.of(), true)))
                .hasMessage("Enter the skater’s full name.");
        assertThatThrownBy(() -> t.registration.addSkater(park, new RegistrationService.AddSkater("ava park", "USFS", "3407715", List.of(), true)))
                .hasMessage("Ava Park is already on your account.");
        assertThat(t.familyService.view(park).skaters()).hasSize(1);
    }

    @Test
    void anAdultWhoSkatesThemselvesCantAddASkater() {
        ClientContext priya = FamilyTestSupport.newFamily();
        t.registration.register(priya, "priya@example.com", new RegistrationRequest("Priya", "Shah", "205-555-0144", "SELF",
                List.of("7K2Q-M9XT"), List.of(new SkaterRequest(null, "USA_HOCKEY", "2027KQ4815MX3T", List.of("7K2Q-M9XT"))), AcceptanceFixtures.TICKED));
        assertThatThrownBy(() -> t.registration.addSkater(priya, new RegistrationService.AddSkater("Lily Shah", "USFS", "3407715", List.of(), true)))
                .hasMessage("You skate yourself. To book for a child, they need their own family account.");
    }

    @Test
    void addingACoachLinksEachChosenSkaterToThatCoachAloneAndLeavesTheRestAlone() {
        ClientContext park = parkWithAvaAtDana();
        t.studentRepo.list(dana).forEach(student -> t.links.approved(t.studentRepo.approve(dana, student.studentId())));
        String lily = skater(t.registration.addSkater(park, new RegistrationService.AddSkater("Lily Park", "USFS", "3407715", List.of(), true)), "Lily Park").studentId();
        String ava = skater(t.familyService.view(park), "Ava Park").studentId();

        FamilyView view = t.registration.addCoach(park, "4r8t-wh6c", List.of(ava, lily));

        assertThat(skater(view, "Ava Park").coaches()).extracting(FamilyService.CoachStatus::firstName, FamilyService.CoachStatus::status)
                .containsExactlyInAnyOrder(org.assertj.core.groups.Tuple.tuple("Dana", StudentStatus.ACTIVE),
                        org.assertj.core.groups.Tuple.tuple("Ben", StudentStatus.PENDING));
        assertThat(skater(view, "Lily Park").coaches()).extracting(FamilyService.CoachStatus::firstName).containsExactly("Ben");
        assertThat(view.waiting()).isFalse(); // Dana approved Ava, so the family can still book with her
        assertThat(t.studentRepo.list(ben)).extracting(StudentRecord::studentName).containsExactlyInAnyOrder("Ava Park", "Lily Park");
    }

    @Test
    void addingACoachSkipsSkatersAlreadyWithThemAndRefusesWhenNoneAreLeft() {
        ClientContext park = parkWithAvaAtDana();
        String ava = skater(t.familyService.view(park), "Ava Park").studentId();
        assertThatThrownBy(() -> t.registration.addCoach(park, "7K2Q-M9XT", List.of(ava)))
                .hasMessage("Those skaters are already with Coach Dana.");
        assertThatThrownBy(() -> t.registration.addCoach(park, "4R8T-WH6K", List.of(ava)))
                .hasMessage("That code doesn’t match a coach. Check it with the coach who gave it to you. Codes are 8 letters and numbers.");
        assertThatThrownBy(() -> t.registration.addCoach(park, "4R8T-WH6C", List.of()))
                .hasMessage("Pick at least one skater for Coach Ben.");
        assertThatThrownBy(() -> t.registration.addCoach(park, "4R8T-WH6C", List.of(java.util.UUID.randomUUID().toString())))
                .isInstanceOfSatisfying(DomainException.class, error -> assertThat(error.reason()).isEqualTo(DomainException.Reason.NO_SUCH_ITEM));
        assertThat(t.studentRepo.list(ben)).isEmpty();
    }
}
