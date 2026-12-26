package com.bladebook.core.data;

import com.bladebook.core.domain.AcceptanceFixtures;
import com.bladebook.core.domain.ClientRelationship;
import com.bladebook.core.domain.CoachCode;
import com.bladebook.core.domain.CoachName;
import com.bladebook.core.domain.CoachProfile;
import com.bladebook.core.domain.FamilyProfile;
import com.bladebook.core.domain.IceType;
import com.bladebook.core.domain.LessonTime;
import com.bladebook.core.domain.ScheduleChange;
import com.bladebook.core.domain.Skater;
import com.bladebook.core.domain.SkatingOrg;
import com.bladebook.core.domain.StudentRecord;
import com.bladebook.core.domain.StudentStatus;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Families and coaches for the data tests. */
final class FamilyTestData {

    static final Instant SIGNED_UP = Instant.parse("2026-11-09T15:00:00Z");

    private FamilyTestData() {
    }

    /** A coach whose code works, written through CoachRepository. */
    static AccessContext coach(DynamoDbLocal.Fixture fixture, String first, String code) {
        AccessContext ctx = new AccessContext(UUID.randomUUID().toString());
        new CoachRepository(fixture.clients, fixture.table).create(ctx, AcceptanceFixtures.AGREED, CoachProfile.builder().coachId(ctx.coachId())
                .firstName(first).lastName("Whitfield").loginEmail(first.toLowerCase() + "@gmail.com")
                .businessEmail(first.toLowerCase() + "@gmail.com").phone("(205) 555-0142")
                .coachTimezone("America/Chicago").currency(CoachProfile.Currency.USD)
                .coachCode(CoachCode.parse(code)).displayPhoneToClients(true).build());
        return ctx;
    }

    static FamilyProfile profile(ClientContext ctx) {
        return new FamilyProfile(ctx.clientId(), "Sarah", "Park", "sarah@example.com", "(205) 555-0196",
                ClientRelationship.GUARDIAN, SIGNED_UP);
    }

    static Skater skater(String name) {
        return new Skater(UUID.randomUUID().toString(), name, true, SkatingOrg.USFS, "1234567");
    }

    static StudentRecord pending(String coachId, Skater skater, FamilyProfile profile) {
        return new StudentRecord(coachId, skater.studentId(), profile.clientId(), StudentStatus.PENDING, skater.name(),
                skater.isMinor(), profile.relationship(), profile.fullName(), profile.email(), profile.phone(),
                skater.skatingOrg(), skater.registrationNumber(), profile.createdAt());
    }

    /** The coach approves the skater, and the family's link follows, as consumer-student-link does. */
    static void approve(DynamoDbLocal.Fixture fixture, AccessContext coach, ClientContext family, Skater skater) {
        new StudentRepository(fixture.clients, fixture.table).approve(coach, skater.studentId());
        new SyncRepository(fixture.clients, fixture.table).setLinkStatus(family.clientId(), coach.coachId(), skater.studentId(), StudentStatus.ACTIVE);
    }

    /** One open lesson time in the coach's partition, as a schedule save makes it. */
    static LessonTime openTime(DynamoDbLocal.Fixture fixture, AccessContext coach, LocalDate date, LocalTime start, int price, int maxSkaters) {
        Instant startsAt = date.atTime(start).atZone(ZoneId.of("America/Chicago")).toInstant();
        LessonTime lessonTime = new LessonTime(date, start, startsAt, "America/Chicago", 30, price, "USD", 0, 24, maxSkaters, 0, 1,
                IceType.PUBLIC, 1, LessonTime.Status.OPEN);
        new ScheduleRepository(fixture.clients, fixture.table)
                .apply(coach, new ScheduleChange(List.of(lessonTime), List.of(), List.of()));
        return lessonTime;
    }

    /** Registers a family with each skater joining every coach given. */
    static ClientContext register(DynamoDbLocal.Fixture fixture, List<Skater> skaters, AccessContext... coaches) {
        ClientContext ctx = new ClientContext(UUID.randomUUID().toString());
        FamilyProfile profile = profile(ctx);
        List<StudentRecord> students = new ArrayList<>();
        List<CodeRepository.Found> names = new ArrayList<>();
        for (AccessContext coach : coaches) {
            names.add(found(coach.coachId()));
            for (Skater skater : skaters) {
                students.add(pending(coach.coachId(), skater, profile));
            }
        }
        new FamilyRepository(fixture.clients, fixture.table).register(ctx, AcceptanceFixtures.AGREED, profile, skaters, students, names);
        return ctx;
    }

    /** A coach as registration resolves it from a code: its ID, waiting, named Dana Whitfield. */
    static CodeRepository.Found found(String coachId) {
        return new CodeRepository.Found(new LinkedCoach(coachId, StudentStatus.PENDING), new CoachName("Dana", "Whitfield"));
    }
}
