package com.bladebook.core.data;

import com.bladebook.core.domain.AcceptanceFixtures;
import com.bladebook.core.domain.CoachName;
import com.bladebook.core.domain.CoachPublicProfile;
import com.bladebook.core.domain.DomainException;
import com.bladebook.core.domain.FamilyEmails;
import com.bladebook.core.domain.FamilyAccount;
import com.bladebook.core.domain.FamilyProfile;
import com.bladebook.core.domain.Skater;
import com.bladebook.core.domain.SkaterLink;
import com.bladebook.core.domain.StudentRecord;
import com.bladebook.core.domain.StudentStatus;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A family's own partition, and the PENDING STUDENT# records registration writes (ADR-MASTER section 5). */
class FamilyRepositoryTest {

    private DynamoDbLocal.Fixture f;
    private FamilyRepository families;
    private StudentRepository students;
    private AccessContext dana;
    private AccessContext ben;

    @BeforeEach
    void setUp() {
        f = DynamoDbLocal.freshTable();
        families = new FamilyRepository(f.clients, f.table);
        students = new StudentRepository(f.clients, f.table);
        dana = FamilyTestData.coach(f, "Dana", "7K2Q-M9XT");
        ben = FamilyTestData.coach(f, "Ben", "4R8T-WH6C");
    }

    @Test
    void registeringWritesTheProfileSkatersLinksAndAPendingRecordPerSkaterPerCoach() {
        Skater ava = FamilyTestData.skater("Ava Park");
        Skater jack = FamilyTestData.skater("Jack Park");

        ClientContext family = FamilyTestData.register(f, List.of(ava, jack), dana, ben);

        FamilyAccount account = families.account(family).orElseThrow();
        assertThat(account.profile().fullName()).isEqualTo("Sarah Park");
        assertThat(account.skaters()).containsExactlyInAnyOrder(ava, jack);
        assertThat(account.links()).hasSize(4).allSatisfy(link -> {
            assertThat(link.status()).isEqualTo(StudentStatus.PENDING);
            assertThat(link.coachFirstName()).isEqualTo("Dana");
        });

        List<StudentRecord> danas = students.list(dana);
        assertThat(danas).extracting(StudentRecord::studentName).containsExactlyInAnyOrder("Ava Park", "Jack Park");
        StudentRecord student = danas.get(0);
        assertThat(student.status()).isEqualTo(StudentStatus.PENDING);
        assertThat(student.clientId()).isEqualTo(family.clientId());
        assertThat(student.clientName()).isEqualTo("Sarah Park");
        assertThat(student.clientEmail()).isEqualTo("sarah@example.com");
        assertThat(student.signedUpAt()).isEqualTo(FamilyTestData.SIGNED_UP);
        assertThat(students.list(ben)).hasSize(2);
    }

    @Test
    void registeringTwiceIsAConflictAndWritesNothingMore() {
        Skater ava = FamilyTestData.skater("Ava Park");
        ClientContext family = FamilyTestData.register(f, List.of(ava), dana);
        FamilyProfile profile = FamilyTestData.profile(family);
        Skater lily = FamilyTestData.skater("Lily Park");

        assertThatThrownBy(() -> families.register(family, AcceptanceFixtures.AGREED, profile, List.of(lily),
                List.of(FamilyTestData.pending(dana.coachId(), lily, profile)), List.of(FamilyTestData.found(dana.coachId()))))
                .isInstanceOfSatisfying(DomainException.class, error -> assertThat(error.reason()).isEqualTo(DomainException.Reason.CONFLICT));

        assertThat(families.account(family).orElseThrow().skaters()).containsExactly(ava);
        assertThat(students.list(dana)).hasSize(1);
    }

    @Test
    void aFamilyThatHasntRegisteredHasNoAccount() {
        assertThat(families.account(new ClientContext(UUID.randomUUID().toString()))).isEmpty();
    }

    @Test
    void aWaitingCoachsProfileCantBeRead() {
        ClientContext family = FamilyTestData.register(f, List.of(FamilyTestData.skater("Ava Park")), dana);

        LinkedCoach waiting = families.linkedCoaches(family).get(0);

        assertThat(waiting.active()).isFalse();
        assertThat(families.coachProfile(family, waiting)).isEmpty();
    }

    @Test
    void anApprovedCoachsPublicFieldsCanBeRead() {
        Skater ava = FamilyTestData.skater("Ava Park");
        ClientContext family = FamilyTestData.register(f, List.of(ava), dana);
        new SyncRepository(f.clients, f.table).setLinkStatus(family.clientId(), dana.coachId(), ava.studentId(), StudentStatus.ACTIVE);

        LinkedCoach approved = families.linkedCoaches(family).get(0);
        CoachPublicProfile coachProfile = families.coachProfile(family, approved).orElseThrow();

        assertThat(approved.active()).isTrue();
        assertThat(coachProfile.firstName()).isEqualTo("Dana");
        assertThat(coachProfile.shownPhone()).isEqualTo("(205) 555-0142");
        assertThat(coachProfile.shownEmail()).isNull();
    }

    @Test
    void contactDetailsChangeOnTheFamilysOwnProfile() {
        ClientContext family = FamilyTestData.register(f, List.of(FamilyTestData.skater("Ava Park")), dana);

        families.updateContact(family, "Sara", "Park-Lee", "(205) 555-0100");

        FamilyProfile profile = families.account(family).orElseThrow().profile();
        assertThat(profile.fullName()).isEqualTo("Sara Park-Lee");
        assertThat(profile.phone()).isEqualTo("(205) 555-0100");
        assertThat(profile.email()).isEqualTo("sarah@example.com");
    }

    @Test
    void emailSwitchesStartOnAndASwitchedOffEmailStaysOffThroughAContactChange() {
        ClientContext family = FamilyTestData.register(f, List.of(FamilyTestData.skater("Ava Park")), dana);
        assertThat(families.account(family).orElseThrow().profile().emails()).isEqualTo(FamilyEmails.ALL_ON);

        families.updateEmails(family, new FamilyEmails(false, true));
        families.updateContact(family, "Sara", "Park-Lee", "(205) 555-0100");

        assertThat(families.account(family).orElseThrow().profile().emails()).isEqualTo(new FamilyEmails(false, true));
        assertThatThrownBy(() -> families.updateEmails(new ClientContext(UUID.randomUUID().toString()), FamilyEmails.ALL_ON))
                .isInstanceOf(DomainException.class);
    }

    @Test
    void contactDetailsNeedAnAccount() {
        assertThatThrownBy(() -> families.updateContact(new ClientContext(UUID.randomUUID().toString()), "A", "B", "2055550100"))
                .isInstanceOfSatisfying(DomainException.class, error -> assertThat(error.reason()).isEqualTo(DomainException.Reason.NOT_FOUND));
    }

    @Test
    void linksReadBackAsLinks() {
        Skater ava = FamilyTestData.skater("Ava Park");
        ClientContext family = FamilyTestData.register(f, List.of(ava), dana);
        SkaterLink link = families.account(family).orElseThrow().links().get(0);
        assertThat(link.coachId()).isEqualTo(dana.coachId());
        assertThat(link.studentId()).isEqualTo(ava.studentId());
        assertThat(link.studentName()).isEqualTo("Ava Park");
    }

    @Test
    void eachCoachIsWrittenInItsOwnTransactionAndALaterFailureNamesTheMissedCoach() {
        Skater ava = FamilyTestData.skater("Ava Park");
        ClientContext family = new ClientContext(UUID.randomUUID().toString());
        FamilyProfile profile = FamilyTestData.profile(family);
        // Ava's record is already with Ben, so Ben's transaction fails; Dana's, written first, stands (I30).
        f.clients.forSetup().putItem(software.amazon.awssdk.services.dynamodb.model.PutItemRequest.builder().tableName(f.table)
                .item(FamilyItems.studentItem(FamilyTestData.pending(ben.coachId(), ava, profile))).build());

        assertThatThrownBy(() -> families.register(family, AcceptanceFixtures.AGREED, profile, List.of(ava),
                List.of(FamilyTestData.pending(dana.coachId(), ava, profile), FamilyTestData.pending(ben.coachId(), ava, profile)),
                List.of(FamilyTestData.found(dana.coachId()), FamilyTestData.found(ben.coachId()))))
                .isInstanceOfSatisfying(DomainException.class, error -> {
                    assertThat(error.reason()).isEqualTo(DomainException.Reason.CONFLICT);
                    assertThat(error.getMessage()).contains("You’re signed up", "Coach Dana", "Profile → Add a coach");
                });

        FamilyAccount account = families.account(family).orElseThrow();
        assertThat(account.skaters()).containsExactly(ava);
        assertThat(account.links()).extracting(SkaterLink::coachId).containsExactly(dana.coachId());
        assertThat(students.list(dana)).extracting(StudentRecord::studentName).containsExactly("Ava Park");
    }

    @Test
    void aRecordForACoachThatWasntResolvedIsRefusedBeforeAnythingIsWritten() {
        Skater ava = FamilyTestData.skater("Ava Park");
        ClientContext family = new ClientContext(UUID.randomUUID().toString());
        FamilyProfile profile = FamilyTestData.profile(family);

        assertThatThrownBy(() -> families.register(family, AcceptanceFixtures.AGREED, profile, List.of(ava),
                List.of(FamilyTestData.pending(ben.coachId(), ava, profile)), List.of(FamilyTestData.found(dana.coachId()))))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(families.account(family)).isEmpty();
    }
}
