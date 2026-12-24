package com.bladebook.core.service;

import com.bladebook.core.data.ClientContext;
import com.bladebook.core.data.ShareRepository;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** consumer-family-sync issues each new skater's share code (ADR-MASTER sections 3 and 5; G-17). */
class ShareCodeIssueTest {

    @Test
    void everySkaterGetsACodeThatMatchesTheirName() {
        FamilyTestSupport support = new FamilyTestSupport();
        support.coach("Dana", "7K2Q-M9XT");
        ClientContext family = FamilyTestSupport.newFamily();
        support.registration.register(family, "sarah@example.com", FamilyTestSupport.guardian(List.of("7K2Q-M9XT"),
                FamilyTestSupport.skater("Ava Park", "7K2Q-M9XT"), FamilyTestSupport.skater("Jack Park", "7K2Q-M9XT")));

        assertThat(support.familySync.issueShareCodes(family.clientId())).isEqualTo(2);

        var skaters = support.familyService.view(family).skaters();
        assertThat(skaters).extracting(FamilyService.SkaterView::shareCode)
                .anyMatch(code -> code.matches("AVA-[A-Z0-9]{5}")).anyMatch(code -> code.matches("JAC-[A-Z0-9]{5}"));
    }

    @Test
    void aCodeNeverChangesOnceIssued() {
        FamilyTestSupport support = new FamilyTestSupport();
        support.coach("Dana", "7K2Q-M9XT");
        ClientContext family = FamilyTestSupport.newFamily();
        support.registration.register(family, "sarah@example.com", FamilyTestSupport.guardian(List.of("7K2Q-M9XT"),
                FamilyTestSupport.skater("Ava Park", "7K2Q-M9XT")));
        support.familySync.issueShareCodes(family.clientId());
        String first = support.familyService.view(family).skaters().get(0).shareCode();

        assertThat(support.familySync.issueShareCodes(family.clientId())).isZero();
        assertThat(support.familyService.view(family).skaters().get(0).shareCode()).isEqualTo(first);
    }

    @Test
    void theCodeLooksUpTheSkatersDisplayNameAndIdButNotAnotherShape() {
        FamilyTestSupport support = new FamilyTestSupport();
        support.coach("Dana", "7K2Q-M9XT");
        ClientContext family = FamilyTestSupport.newFamily();
        support.registration.register(family, "sarah@example.com", FamilyTestSupport.guardian(List.of("7K2Q-M9XT"),
                FamilyTestSupport.skater("Ava Park", "7K2Q-M9XT")));
        support.familySync.issueShareCodes(family.clientId());
        var ava = support.familyService.view(family).skaters().get(0);

        ShareRepository shares = new ShareRepository(support.f.clients, support.f.table);
        var found = shares.shareCode(family, ava.shareCode().toLowerCase().replace("-", ""));
        assertThat(found).isPresent();
        assertThat(found.get().studentId()).isEqualTo(ava.studentId());
        assertThat(found.get().displayName()).isEqualTo("Ava P.");
        assertThat(shares.shareCode(family, "AVA-22222")).isEmpty();
        assertThat(shares.shareCode(family, "7K2Q-M9XT")).isEmpty();
    }

    @Test
    void aFamilyThatIsGoneGetsNothing() {
        assertThat(new FamilyTestSupport().familySync.issueShareCodes("no-such-family")).isZero();
    }
}
