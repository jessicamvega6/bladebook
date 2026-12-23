package com.bladebook.core.service;

import com.bladebook.core.data.AccessContext;
import com.bladebook.core.data.ClientContext;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.StudentStatus;
import com.bladebook.core.service.FamilyService.CoachView;
import com.bladebook.core.service.FamilyService.FamilyView;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** What Home and Profile show a family, waiting or approved (ADR-MASTER section 5; ClientHomeView). */
class FamilyServiceTest {

    private FamilyTestSupport t;
    private AccessContext dana;
    private ClientContext family;

    @BeforeEach
    void setUp() {
        t = new FamilyTestSupport();
        dana = t.coach("Dana", "7K2Q-M9XT");
        family = FamilyTestSupport.newFamily();
        t.registration.register(family, "sarah@example.com",
                FamilyTestSupport.guardian(List.of("7K2Q-M9XT"), FamilyTestSupport.skater("Jack Park", "7K2Q-M9XT"), FamilyTestSupport.skater("Ava Park", "7K2Q-M9XT")));
    }

    private void approve(String name) {
        t.studentRepo.list(dana).stream().filter(student -> student.studentName().equals(name)).forEach(student ->
                t.links.approved(t.studentRepo.approve(dana, student.studentId())));
    }

    @Test
    void aWaitingFamilySeesTheCoachsNameButNothingElse() {
        FamilyView view = t.familyService.view(family);

        assertThat(view.waiting()).isTrue();
        CoachView coach = view.coaches().get(0);
        assertThat(coach.firstName()).isEqualTo("Dana");
        assertThat(coach.status()).isEqualTo(StudentStatus.PENDING);
        assertThat(coach.details()).isNull();
    }

    @Test
    void skatersAreListedByNameWithTheirStatusWithEachCoach() {
        FamilyView view = t.familyService.view(family);
        assertThat(view.skaters()).extracting(FamilyService.SkaterView::name).containsExactly("Ava Park", "Jack Park");
        assertThat(view.skaters().get(0).coaches()).singleElement()
                .satisfies(coachStatus -> assertThat(coachStatus.status()).isEqualTo(StudentStatus.PENDING));
    }

    @Test
    void oneApprovalEndsTheWaitAndOpensTheCoachsDetails() {
        approve("Ava Park");

        FamilyView view = t.familyService.view(family);

        assertThat(view.waiting()).isFalse();
        CoachView coach = view.coaches().get(0);
        assertThat(coach.status()).isEqualTo(StudentStatus.ACTIVE);
        assertThat(coach.waitingNames()).containsExactly("Jack Park");
        assertThat(coach.details().shownPhone()).isEqualTo("(205) 555-0142");
        assertThat(coach.details().shownEmail()).isNull();
        assertThat(coach.details().payments().handle(com.bladebook.core.domain.PaymentTypes.Type.VENMO)).contains("@dana-skates");
    }

    @Test
    void contactDetailsAreCheckedAndSaved() {
        FamilyView view = t.familyService.updateContact(family, " Sara ", "Park-Lee", "(205) 555-0100");
        assertThat(view.contact().firstName()).isEqualTo("Sara");

        assertThatThrownBy(() -> t.familyService.updateContact(family, "Sara", "Park", ""))
                .isInstanceOfSatisfying(DomainException.class, error -> assertThat(error.field()).isEqualTo("phone"));
        assertThatThrownBy(() -> t.familyService.updateContact(family, "", "Park", "(205) 555-0100"))
                .isInstanceOfSatisfying(DomainException.class, error -> assertThat(error.field()).isEqualTo("firstName"));
    }

    @Test
    void aFamilyThatHasntSignedUpIsNotFound() {
        assertThatThrownBy(() -> t.familyService.view(FamilyTestSupport.newFamily()))
                .isInstanceOfSatisfying(DomainException.class,
                        error -> assertThat(error.reason()).isEqualTo(DomainException.Reason.NOT_FOUND));
    }
}
