package com.bladebook.core.data;

import com.bladebook.core.domain.FamilyAccount;
import com.bladebook.core.domain.FamilyProfile;
import com.bladebook.core.domain.Skater;
import com.bladebook.core.domain.StudentRecord;
import com.bladebook.core.domain.StudentStatus;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The writes the two event consumers make: consumer-student-link keeps a family's link in step with the
 * coach's STUDENT# record, and consumer-family-sync copies contact changes to every coach (section 5).
 */
class SyncRepositoryTest {

    private DynamoDbLocal.Fixture f;
    private SyncRepository sync;
    private FamilyRepository families;
    private StudentRepository students;
    private AccessContext dana;
    private Skater ava;
    private ClientContext family;

    @BeforeEach
    void setUp() {
        f = DynamoDbLocal.freshTable();
        sync = new SyncRepository(f.clients, f.table);
        families = new FamilyRepository(f.clients, f.table);
        students = new StudentRepository(f.clients, f.table);
        dana = FamilyTestData.coach(f, "Dana", "7K2Q-M9XT");
        ava = FamilyTestData.skater("Ava Park");
        family = FamilyTestData.register(f, List.of(ava), dana);
    }

    @Test
    void theLinkFollowsAnApproval() {
        sync.setLinkStatus(family.clientId(), dana.coachId(), ava.studentId(), StudentStatus.ACTIVE);
        assertThat(families.account(family).orElseThrow().links().get(0).status()).isEqualTo(StudentStatus.ACTIVE);
    }

    @Test
    void aMissingLinkIsLeftMissing() {
        sync.deleteLink(family.clientId(), dana.coachId(), ava.studentId(), students.list(dana).get(0).signedUpAt());
        sync.setLinkStatus(family.clientId(), dana.coachId(), ava.studentId(), StudentStatus.ACTIVE);
        assertThat(families.account(family).orElseThrow().links()).isEmpty();
    }

    @Test
    void theLinkFollowsADeclineOnce() {
        java.time.Instant signedUpAt = students.list(dana).get(0).signedUpAt();
        assertThat(sync.deleteLink(family.clientId(), dana.coachId(), ava.studentId(), signedUpAt)).isTrue();
        FamilyAccount account = families.account(family).orElseThrow();
        assertThat(account.links()).isEmpty();
        assertThat(account.skaters()).containsExactly(ava); // the account and the skater stay
        assertThat(sync.deleteLink(family.clientId(), dana.coachId(), ava.studentId(), signedUpAt)).isFalse(); // a repeat
    }

    @Test
    void theDeclineEmailIsClaimedOnceOnTheLinkAndCanBeGivenBack() {
        java.time.Instant signedUpAt = students.list(dana).get(0).signedUpAt();
        java.time.Instant now = java.time.Instant.parse("2026-11-23T12:00:00Z");
        String clientId = family.clientId(), coach = dana.coachId(), studentId = ava.studentId();

        assertThat(sync.claimDeclineEmail(clientId, coach, studentId, signedUpAt, now)).isEqualTo(SyncRepository.DeclineStep.SEND);
        assertThat(sync.claimDeclineEmail(clientId, coach, studentId, signedUpAt, now.plusSeconds(30))).isEqualTo(SyncRepository.DeclineStep.WAIT);
        sync.releaseDeclineEmail(clientId, coach, studentId, signedUpAt); // SES didn't take it
        assertThat(sync.claimDeclineEmail(clientId, coach, studentId, signedUpAt, now.plusSeconds(60))).isEqualTo(SyncRepository.DeclineStep.SEND);
        assertThat(families.account(family).orElseThrow().links()).hasSize(1); // the link stays until the email has gone
    }

    @Test
    void aClaimOlderThanAnyRunIsAbandonedAndOnlyTheLinkGoes() {
        java.time.Instant signedUpAt = students.list(dana).get(0).signedUpAt();
        java.time.Instant now = java.time.Instant.parse("2026-11-23T12:00:00Z");
        String clientId = family.clientId(), coach = dana.coachId(), studentId = ava.studentId();
        sync.claimDeclineEmail(clientId, coach, studentId, signedUpAt, now);

        assertThat(sync.claimDeclineEmail(clientId, coach, studentId, signedUpAt, now.plus(SyncRepository.DECLINE_EMAIL_ABANDONED).minusSeconds(1)))
                .isEqualTo(SyncRepository.DeclineStep.WAIT);
        assertThat(sync.claimDeclineEmail(clientId, coach, studentId, signedUpAt, now.plus(SyncRepository.DECLINE_EMAIL_ABANDONED)))
                .isEqualTo(SyncRepository.DeclineStep.DELETE);
    }

    @Test
    void noClaimOnALinkThatIsGoneOrALaterSignUps() {
        java.time.Instant signedUpAt = students.list(dana).get(0).signedUpAt();
        java.time.Instant now = java.time.Instant.parse("2026-11-23T12:00:00Z");
        String clientId = family.clientId(), coach = dana.coachId(), studentId = ava.studentId();

        assertThat(sync.claimDeclineEmail(clientId, coach, studentId, signedUpAt.minusSeconds(60), now)).isEqualTo(SyncRepository.DeclineStep.NOTHING);
        sync.deleteLink(clientId, coach, studentId, signedUpAt);
        assertThat(sync.claimDeclineEmail(clientId, coach, studentId, signedUpAt, now)).isEqualTo(SyncRepository.DeclineStep.NOTHING);
    }

    @Test
    void aDeclineLeavesTheLinkOfALaterSignUp() {
        java.time.Instant earlier = students.list(dana).get(0).signedUpAt().minusSeconds(60);
        assertThat(sync.deleteLink(family.clientId(), dana.coachId(), ava.studentId(), earlier)).isFalse();
        assertThat(families.account(family).orElseThrow().links()).hasSize(1);
    }

    @Test
    void contactChangesReachEveryCoachsRecordOfTheFamilysSkaters() {
        families.updateContact(family, "Sara", "Park-Lee", "(205) 555-0100");
        FamilyAccount account = sync.account(family.clientId()).orElseThrow();

        int copied = sync.copyContact(account);

        StudentRecord student = students.list(dana).get(0);
        assertThat(copied).isEqualTo(1);
        assertThat(student.clientName()).isEqualTo("Sara Park-Lee");
        assertThat(student.clientPhone()).isEqualTo("(205) 555-0100");
    }

    @Test
    void contactIsCopiedOnlyOntoTheFamilysOwnRecords() {
        // Another family's skater under the same coach, but this family's link claims it.
        Skater other = FamilyTestData.skater("Owen Hart");
        FamilyTestData.register(f, List.of(other), dana);
        families.updateContact(family, "Sara", "Park-Lee", "(205) 555-0100");
        FamilyAccount account = sync.account(family.clientId()).orElseThrow();
        FamilyProfile profile = account.profile();
        FamilyAccount forged = new FamilyAccount(profile, account.skaters(), List.of(
                new com.bladebook.core.domain.SkaterLink(dana.coachId(), other.studentId(), "Owen Hart", StudentStatus.PENDING, "Dana", "Whitfield")));

        assertThat(sync.copyContact(forged)).isZero();
        assertThat(students.list(dana)).filteredOn(student -> student.studentId().equals(other.studentId()))
                .allSatisfy(student -> assertThat(student.clientName()).isEqualTo("Sarah Park"));
    }
}
