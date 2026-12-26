package com.bladebook.api.coach.config;

import java.util.UUID;
import com.bladebook.core.data.PublishedLegalVersions;
import com.bladebook.core.service.SupportService;
import com.bladebook.core.data.SupportRepository;
import com.bladebook.core.data.AttendanceRepository;
import com.bladebook.core.data.CancellationRepository;
import com.bladebook.core.data.PaymentRepository;
import com.bladebook.core.data.CoachRepository;
import com.bladebook.core.data.FinancialRepository;
import com.bladebook.core.data.LocalTable;
import com.bladebook.core.data.ScheduleRepository;
import com.bladebook.core.data.StudentRepository;
import com.bladebook.core.data.SyncRepository;
import com.bladebook.core.data.TenantClients;
import com.bladebook.core.service.AttendanceService;
import com.bladebook.core.service.CalendarService;
import com.bladebook.core.service.ClosedYearJob;
import com.bladebook.core.service.FinancialService;
import com.bladebook.core.service.RinksideWeekService;
import com.bladebook.core.service.Mailer;
import com.bladebook.core.service.LatePaymentJob;
import com.bladebook.core.service.PaymentService;
import com.bladebook.core.service.CoachCancelService;
import com.bladebook.core.data.BookingBlockRepository;
import com.bladebook.core.data.ShareRepository;
import com.bladebook.core.service.BookingBlockService;
import com.bladebook.core.service.CoachProfileService;
import com.bladebook.core.service.InviteSyncService;
import com.bladebook.core.service.ScheduleChangeService;
import com.bladebook.core.service.ScheduleService;
import com.bladebook.core.service.SeatEvents;
import com.bladebook.core.service.StudentLinkService;
import com.bladebook.core.service.StudentService;
import com.bladebook.core.service.TempScheduleService;
import com.bladebook.core.service.TodayService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

import java.net.URI;
import java.time.Clock;

/** Wires core/ into Spring. core/ itself has no Spring in it. */
@Configuration
public class CoreConfig {

    /**
     * DynamoDB Local. {@link TenantClients#local} refuses any endpoint that isn't localhost. The
     * table is made on start if it's missing.
     */
    /**
     * On AWS: the tenant roles, assumed per request with the caller's tags (ADR-MASTER section 16). Their ARNs come from
     * the function's environment.
     */
    @Bean
    @Profile("!local")
    TenantClients awsTenantClients(@Value("${bladebook.roles.coach-tenant}") String coachTenant,
                                   @Value("${bladebook.roles.support-ticket-writer}") String ticketWriter) {
        return TenantClients.aws(new TenantClients.Roles(coachTenant, null, null, ticketWriter));
    }

    @Bean
    @Profile("local")
    TenantClients localTenantClients(@Value("${bladebook.dynamodb.endpoint}") URI endpoint,
                                     @Value("${bladebook.table}") String table,
                                     @Value("${bladebook.support.table}") String supportTable) {
        TenantClients clients = TenantClients.local(endpoint);
        LocalTable.ensure(clients.forSetup(), table);
        LocalTable.ensureSupport(clients.forSetup(), supportTable);
        LocalTable.backfillSeatIndexes(clients.forSetup(), table); // seats from before Batch 13
        clients.localStream().switchOn(); // SC-20: each request's writes go to the consumers afterwards
        return clients;
    }

    @Bean
    CoachRepository coachRepository(TenantClients clients, @Value("${bladebook.table}") String table) {
        return new CoachRepository(clients, table);
    }

    @Bean
    CoachProfileService coachProfileService(CoachRepository repo, Mailer mailer, Clock clock,
                                            @Value("${bladebook.coach-site-url:http://localhost:5173/coach}") String site) {
        // The business-email confirmation link is sent straight from api-coach.
        return new CoachProfileService(repo, CoachProfileService.randomCodes(),
                new CoachProfileService.ConfirmationMail(mailer, site, clock, CoachProfileService.randomTokens()),
                PublishedLegalVersions.load());
    }

    @Bean
    ScheduleRepository scheduleRepository(TenantClients clients, @Value("${bladebook.table}") String table) {
        return new ScheduleRepository(clients, table);
    }

    @Bean
    ScheduleService scheduleService(ScheduleRepository schedules, CoachRepository coaches) {
        return new ScheduleService(schedules, coaches);
    }

    /** What consumer-schedule-change will run on AWS; locally {@code LocalEventDispatcher} calls it. */
    @Bean
    ScheduleChangeService scheduleChangeService(ScheduleRepository schedules, CoachRepository coaches, Clock clock) {
        return new ScheduleChangeService(schedules, coaches, clock);
    }

    @Bean
    CalendarService calendarService(ScheduleRepository schedules, CoachRepository coaches, StudentRepository students, Clock clock) {
        return new CalendarService(schedules, coaches, students, clock);
    }

    /** The Payments page (Batch 8). */
    @Bean
    PaymentService paymentService(TenantClients clients, @Value("${bladebook.table}") String table, ScheduleRepository schedules,
                                  StudentRepository students, CoachRepository coaches, Clock clock) {
        return new PaymentService(new PaymentRepository(clients, table), schedules, students, coaches, clock);
    }

    /** The Today page's lessons and figures (Batch 22, G-6). */
    @Bean
    TodayService todayService(TenantClients clients, @Value("${bladebook.table}") String table, ScheduleRepository schedules,
                              StudentRepository students, CoachRepository coaches, Clock clock) {
        return new TodayService(new PaymentRepository(clients, table), schedules, students, coaches, clock);
    }

    /**
     * The financial page and its download (Batch 12), built on the Payments page's rows; a closed year is read from its
     * saved figures (Batch 26).
     */
    @Bean
    FinancialService financialService(PaymentService payments, CoachRepository coaches, TenantClients clients,
                                      @Value("${bladebook.table}") String table, Clock clock) {
        return new FinancialService(payments, coaches, new FinancialRepository(clients, table), clock);
    }

    /** {@code sched-late-payment}: the nightly run that adds the late-payment fee, starts booking blocks and emails the coach about them. */
    @Bean
    LatePaymentJob latePaymentJob(com.bladebook.core.data.NotifyRepository repo, BookingBlockRepository blocks,
                                  com.bladebook.core.service.NotificationService notifications, com.bladebook.core.service.Mailer mailer) {
        return new LatePaymentJob(repo, blocks, notifications, mailer);
    }

    @Bean
    BookingBlockRepository bookingBlockRepository(TenantClients clients, @Value("${bladebook.table}") String table) {
        return new BookingBlockRepository(clients, table);
    }

    /** The coach's keep-or-cancel answer about a blocked family's lessons. */
    @Bean
    BookingBlockService bookingBlockService(BookingBlockRepository blocks, ScheduleRepository schedules, TenantClients clients,
                                            @Value("${bladebook.table}") String table, CoachRepository coaches, Clock clock, SeatEvents events) {
        return new BookingBlockService(blocks, schedules, new CancellationRepository(clients, table), coaches, clock, events);
    }

    /** <b>Local profile: a listed shortcut</b>, as in api-client: on AWS the table's stream tells {@code consumer-invite}. */
    @Bean
    @Profile("local")
    SeatEvents localSeatEvents(TenantClients clients, @Value("${bladebook.table}") String table) {
        return new InviteSyncService(new ShareRepository(clients, table));
    }

    @Bean
    @Profile("!local")
    SeatEvents seatEvents() {
        return SeatEvents.NONE;
    }

    /** {@code sched-year-close} saves last year's figures for every coach in the first days of January. */
    @Bean
    ClosedYearJob closedYearJob(com.bladebook.core.data.NotifyRepository repo, FinancialService finances) {
        return new ClosedYearJob(repo, finances);
    }

    /** Attendance: the rinkside page and the Lessons page. */
    @Bean
    AttendanceService attendanceService(TenantClients clients, @Value("${bladebook.table}") String table, ScheduleRepository schedules,
                                        StudentRepository students, CoachRepository coaches, Clock clock) {
        return new AttendanceService(new AttendanceRepository(clients, table), schedules, students, coaches,
                new CancellationRepository(clients, table), clock);
    }

    /** The rinkside Week tab. */
    @Bean
    RinksideWeekService rinksideWeekService(ScheduleRepository schedules, CoachRepository coaches, StudentRepository students, Clock clock) {
        return new RinksideWeekService(schedules, coaches, students, clock);
    }

    /** Time off and special schedules. */
    @Bean
    TempScheduleService tempScheduleService(ScheduleRepository schedules, CoachRepository coaches, ScheduleChangeService change, Clock clock) {
        return new TempScheduleService(schedules, coaches, change, clock);
    }

    /** Cancelling from the calendar. */
    @Bean
    CoachCancelService coachCancelService(ScheduleRepository schedules, TenantClients clients, @Value("${bladebook.table}") String table,
                                          ScheduleChangeService change, CoachRepository coaches, Clock clock) {
        // A day or the rest of the week is time off, cancelled by the schedule change in this request (I24).
        return new CoachCancelService(schedules, new CancellationRepository(clients, table), change, coaches, clock);
    }

    @Bean
    StudentRepository studentRepository(TenantClients clients, @Value("${bladebook.table}") String table) {
        return new StudentRepository(clients, table);
    }

    @Bean
    StudentService studentService(StudentRepository students) {
        return new StudentService(students);
    }

    /** What consumer-student-link will run on AWS; locally {@code LocalEventDispatcher} calls it. */
    @Bean
    StudentLinkService studentLinkService(TenantClients clients, @Value("${bladebook.table}") String table, Clock clock) {
        return new StudentLinkService(new SyncRepository(clients, table), clock);
    }

    @Bean
    SupportRepository supportRepository(TenantClients clients, @Value("${bladebook.support.table}") String table) {
        return new SupportRepository(clients, table);
    }

    /**
     * BladeBook Support's form (Batch 28b): a coach's ticket, emailed through this function's mailer (SES on AWS, whose
     * role may send {@code support-ticket} too; the local outbox locally) to the support mailbox, a deploy-time setting.
     */
    @Bean
    SupportService supportService(SupportRepository tickets, Mailer mailer, Clock clock,
                                  @Value("${bladebook.support.mailbox:}") String mailbox) {
        return new SupportService(tickets, mailer, mailbox, clock, () -> UUID.randomUUID().toString());
    }
}
