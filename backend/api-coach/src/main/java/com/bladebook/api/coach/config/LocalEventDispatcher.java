package com.bladebook.api.coach.config;

import com.bladebook.core.data.AccessContext;
import com.bladebook.core.domain.ChangeBatch;
import com.bladebook.core.domain.StudentRecord;
import com.bladebook.core.service.NotificationService;
import com.bladebook.core.service.ScheduleChangeService;
import com.bladebook.core.service.StudentLinkService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * <b>Local profile only; listed shortcuts (SC-5, SC-8).</b> On AWS a schedule write reaches
 * {@code consumer-schedule-change}, and a {@code STUDENT#} change reaches {@code consumer-student-link}, through
 * DynamoDB Streams and EventBridge (ADR-MASTER sections 9 and 5). Neither runs locally, so this calls the
 * same core services in-process straight after the write (implementation plan, Question 4). The emails those writes
 * cause go through the local stream stand-in after the request (SC-20), except the decline, below.
 */
@Component
@Profile("local")
public class LocalEventDispatcher {

    private static final Logger LOG = LoggerFactory.getLogger(LocalEventDispatcher.class);

    private final ScheduleChangeService scheduleChange;
    private final StudentLinkService studentLink;
    private final NotificationService notifications;

    public LocalEventDispatcher(ScheduleChangeService scheduleChange, StudentLinkService studentLink, NotificationService notifications) {
        this.scheduleChange = scheduleChange;
        this.studentLink = studentLink;
        this.notifications = notifications;
    }

    /** {@code ScheduleChanged}, from the weekly schedule ({@code DEFAULT}) or a dated one ({@code DATE_OVERRIDE}). */
    public ScheduleChangeService.Result scheduleChanged(AccessContext ctx, ChangeBatch.Source source) {
        ScheduleChangeService.Result result = scheduleChange.apply(ctx, source);
        LOG.info("ScheduleChanged (local): {} added, {} removed, {} updated, {} skipped; {} cancelled, {} re-priced, {} families",
                result.added(), result.removed(), result.replaced(), result.skipped(), result.cancelled(), result.repriced(),
                result.families());
        return result;
    }

    /** {@code StudentChanged}, status now {@code ACTIVE}. No approval email: Phase 2 (A10). */
    public void studentApproved(StudentRecord after) {
        studentLink.approved(after);
        LOG.info("StudentChanged (local): approved; the family's link updated");
    }

    /**
     * {@code StudentChanged}, record removed: the family's link goes, and {@code consumer-student-link} emails the family
     * that the coach has no room for new students (Batch 13, closing SC-9; the removed record carries the address, which a
     * stream's old image would too).
     */
    public void studentDeclined(StudentRecord before) {
        boolean sent = studentLink.declined(before, giveBack -> notifications.declined(before, giveBack));
        LOG.info("StudentChanged (local): declined; decline email {}; the family's link removed", sent ? "sent" : "not sent");
    }
}
