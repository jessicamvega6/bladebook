// The scheduled jobs (ADR-MASTER §2, §14, §19): EventBridge Scheduler invokes each `sched-*` function directly, in the
// launch time zone (America/Chicago, I7), with the time it was scheduled for; nothing goes through the bus. Each schedule
// is named after its rule. The roller's function also runs the year close, on a second schedule (Batch 26).
//
// - The reminders and the drift check have a dead-letter queue (discarded once their date has passed). The roller, the year close, the
//   late-payment run and the sweep have none: each is safe to run twice, and its completion metric drives its missed-run alarm (piece 7).
// - Each role grants what its code calls, held by leading key to the partitions it touches (owner, 2026-11-18, I23).
//   The cross-coach indexes stay with the jobs that need them: GSI2 the reminder, GSI3 the unpaid list and the late-payment run, GSI4 the sweep.

import { Duration } from 'aws-cdk-lib';
import type { RemovalPolicy } from 'aws-cdk-lib';
import type * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import type * as lambda from 'aws-cdk-lib/aws-lambda';
import type * as logs from 'aws-cdk-lib/aws-logs';
import * as scheduler from 'aws-cdk-lib/aws-scheduler';
import type * as sqs from 'aws-cdk-lib/aws-sqs';
import { Construct } from 'constructs';
import { backendCode } from './api.ts';
import { backendFunction, deadLetterQueue } from './backend-function.ts';
import type { Email } from './email.ts';
import { LATE_PAYMENT_ATTRIBUTES } from './write-lists.ts';

/** The launch time zone every schedule uses (owner, 2026-11-17, I7). */
export const LAUNCH_TZ = 'America/Chicago';

const COACH = 'COACH#*';
const CLIENT = 'CLIENT#*';

const keys = (actions: string[], resource: string, prefixes: string[]): iam.PolicyStatement => new iam.PolicyStatement({
  actions: actions.map((action) => `dynamodb:${action}`),
  resources: [resource],
  conditions: { 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': prefixes } },
});

/** Listing the coaches: the keys only (ADR-MASTER §2). */
const LIST_COACHES = (table: string): iam.PolicyStatement => new iam.PolicyStatement({
  actions: ['dynamodb:Scan'],
  resources: [table],
  conditions: {
    'ForAllValues:StringEquals': { 'dynamodb:Attributes': ['PK', 'SK'] },
    StringEquals: { 'dynamodb:Select': 'SPECIFIC_ATTRIBUTES' },
  },
});

export interface JobSpec {
  readonly name: string;
  readonly handler: string;
  readonly description: string;
  readonly templates: readonly string[];
  readonly dynamo: (table: string) => iam.PolicyStatement[];
  /** Each schedule this function runs on: its rule name and cron expression (Scheduler's syntax). */
  readonly schedules: readonly { readonly rule: string; readonly cron: string }[];
  readonly deadLetters: boolean;
  readonly timeout: Duration;
}

export const JOBS: readonly JobSpec[] = [
  {
    name: 'sched-day-reminder', handler: 'DayReminder', templates: ['day-of-reminder', 'coach-morning'],
    description: '~7:00 AM: the families\' day-of reminders and the coaches\' morning emails',
    dynamo: (table) => [
      keys(['Query'], `${table}/index/GSI2`, ['DATE#*']),
      keys(['GetItem'], table, [COACH, CLIENT]),
      keys(['UpdateItem'], table, [COACH]),
    ],
    schedules: [{ rule: 'sched-day-reminder', cron: 'cron(0 7 * * ? *)' }],
    deadLetters: true, timeout: Duration.minutes(5),
  },
  {
    name: 'sched-unpaid-reminder', handler: 'UnpaidReminder', templates: ['coach-unpaid-weekly'],
    description: 'Monday morning: long-unpaid lessons, to the coach',
    dynamo: (table) => [
      new iam.PolicyStatement({ actions: ['dynamodb:Scan'], resources: [`${table}/index/GSI3`] }),
      keys(['GetItem', 'Query', 'UpdateItem'], table, [COACH]),
    ],
    schedules: [{ rule: 'sched-unpaid-reminder', cron: 'cron(0 8 ? * MON *)' }],
    deadLetters: true, timeout: Duration.minutes(5),
  },
  {
    name: 'sched-late-payment', handler: 'LatePayment', templates: [],
    description: '2:00 AM: the late-payment fee and the booking block, on lessons left unpaid too long',
    // It sends nothing. Its one write names only the fee's and the block's attributes, so it can never mark a lesson paid.
    dynamo: (table) => [
      new iam.PolicyStatement({ actions: ['dynamodb:Scan'], resources: [`${table}/index/GSI3`] }),
      LIST_COACHES(table), // to lift a block left on a family that owes nothing now
      // ConditionCheckItem writes nothing: a block starts only while the line it's for is still unpaid.
      keys(['GetItem', 'Query', 'ConditionCheckItem'], table, [COACH]),
      new iam.PolicyStatement({
        actions: ['dynamodb:UpdateItem'],
        resources: [table],
        conditions: { 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': [COACH], 'dynamodb:Attributes': [...LATE_PAYMENT_ATTRIBUTES] } },
      }),
    ],
    schedules: [{ rule: 'sched-late-payment', cron: 'cron(0 2 * * ? *)' }],
    deadLetters: false, timeout: Duration.minutes(5),
  },
  {
    name: 'sched-lesson-roller', handler: 'LessonRoller', templates: [],
    description: 'nightly: lesson times stored ~15 months ahead; and sched-year-close, January 1 to 7',
    dynamo: (table) => [
      LIST_COACHES(table),
      // Only adds: lesson times and CLOSEDYEAR# items, each under attribute_not_exists (held by the code). A lesson time
      // is added only while the schedule it was planned from is unchanged, checked in the same transaction (2026-11-21).
      keys(['GetItem', 'Query', 'PutItem', 'ConditionCheckItem'], table, [COACH]),
    ],
    schedules: [
      { rule: 'sched-lesson-roller', cron: 'cron(30 2 * * ? *)' },
      // 8:00 AM Central is after midnight everywhere a coach can be (Batch 26).
      { rule: 'sched-year-close', cron: 'cron(0 8 1-7 1 ? *)' },
    ],
    deadLetters: false, timeout: Duration.minutes(10),
  },
  {
    name: 'sched-drift-check', handler: 'DriftCheck', templates: [],
    description: 'nightly, reading only: stuck change batches and missed cancellations (ADR-MASTER §19)',
    // Read-only: no writes at all. It finishes a stuck batch by invoking consumer-schedule-change (granted below).
    dynamo: (table) => [
      keys(['Query'], `${table}/index/GSI2`, ['DATE#*']),
      keys(['GetItem', 'Query'], table, [COACH]),
    ],
    // After the roller (2:30 AM), so it checks a full store.
    schedules: [{ rule: 'sched-drift-check', cron: 'cron(0 3 * * ? *)' }],
    deadLetters: true, timeout: Duration.minutes(10),
  },
  {
    name: 'sched-deadline-sweep', handler: 'DeadlineSweep', templates: [],
    description: 'hourly: shared-lesson deadlines (GSI4)',
    dynamo: (table) => [
      keys(['Query'], `${table}/index/GSI4`, ['DUE']),
      keys(['GetItem', 'PutItem', 'UpdateItem', 'DeleteItem'], table, [COACH]),
    ],
    schedules: [{ rule: 'sched-deadline-sweep', cron: 'cron(0 * * * ? *)' }],
    deadLetters: false, timeout: Duration.minutes(5),
  },
];

export interface JobsProps {
  readonly prefix: string;
  readonly table: dynamodb.ITable;
  readonly accessLog: logs.ILogGroup;
  readonly coachSiteUrl: string;
  readonly familySiteUrl: string;
  readonly email?: Email;
  /** `consumer-schedule-change`: the drift check hands it a stuck batch to finish (ADR-MASTER §2, §19). */
  readonly scheduleChange: lambda.IFunction;
  /** The weekly unpaid reminder's threshold in days, from the deploy's config (ADR-MASTER §12). */
  readonly unpaidThresholdDays: number;
  readonly removalPolicy: RemovalPolicy;
}

export class Jobs extends Construct {
  readonly functions = new Map<string, lambda.Function>();
  readonly deadLetters = new Map<string, sqs.Queue>();

  constructor(scope: Construct, id: string, props: JobsProps) {
    super(scope, id);
    const code = backendCode(this, 'consumers');
    const schedulerRole = new iam.Role(this, 'SchedulerRole', {
      assumedBy: new iam.ServicePrincipal('scheduler.amazonaws.com'),
      description: 'EventBridge Scheduler: invokes the sched-* functions (ADR-MASTER §14).',
    });

    for (const spec of JOBS) {
      const deadLetters = spec.deadLetters ? deadLetterQueue(this, `${spec.handler}DeadLetters`, props.removalPolicy) : undefined;
      const fn = backendFunction(this, {
        prefix: props.prefix, name: spec.name, handler: spec.handler, description: spec.description, code,
        table: props.table, dynamo: spec.dynamo(props.table.tableArn), accessLog: props.accessLog,
        coachSiteUrl: props.coachSiteUrl, familySiteUrl: props.familySiteUrl,
        templates: spec.templates, ...(props.email ? { email: props.email } : {}),
        timeout: spec.timeout, ...(deadLetters ? { deadLetters } : {}), removalPolicy: props.removalPolicy,
        ...(spec.name === 'sched-unpaid-reminder'
          ? { environment: { BLADEBOOK_UNPAIDTHRESHOLDDAYS: String(props.unpaidThresholdDays) } }
          : spec.name === 'sched-drift-check'
            ? { environment: { BLADEBOOK_RECONCILEFUNCTION: props.scheduleChange.functionName } }
            : {}),
      });
      if (spec.name === 'sched-drift-check') {
        // consumer-schedule-change only (ADR-MASTER §2; owner, 2026-11-17).
        fn.addToRolePolicy(new iam.PolicyStatement({ actions: ['lambda:InvokeFunction'], resources: [props.scheduleChange.functionArn] }));
      }
      // The function itself, not its versions: Scheduler invokes the plain ARN.
      schedulerRole.addToPolicy(new iam.PolicyStatement({ actions: ['lambda:InvokeFunction'], resources: [fn.functionArn] }));
      deadLetters?.grantSendMessages(schedulerRole);

      for (const schedule of spec.schedules) {
        new scheduler.CfnSchedule(this, `${schedule.rule}Schedule`, {
          name: `${props.prefix}-${schedule.rule}`,
          description: `${schedule.rule} (ADR-MASTER §14)`,
          scheduleExpression: schedule.cron,
          scheduleExpressionTimezone: LAUNCH_TZ,
          flexibleTimeWindow: { mode: 'OFF' },
          target: {
            arn: fn.functionArn,
            roleArn: schedulerRole.roleArn,
            // The time it's for, which the job turns into its date: a re-run or a late run works on its own date.
            input: JSON.stringify({ job: schedule.rule, scheduledTime: '<aws.scheduler.scheduled-time>' }),
            retryPolicy: { maximumRetryAttempts: 2, maximumEventAgeInSeconds: 3600 },
            ...(deadLetters ? { deadLetterConfig: { arn: deadLetters.queueArn } } : {}),
          },
        });
      }
      this.functions.set(spec.name, fn);
      if (deadLetters) this.deadLetters.set(spec.name, deadLetters);
    }
  }
}
