// The alarms (ADR-MASTER §16, §19): what pages the owner. The rest is on the morning dashboard
// (`dashboard.ts`), which is built even when the alarms aren't (owner, 2026-12-08; Batch 32).
//
// - One paging topic. Pages go to the owner's phone by text; until the account can send US texts, it also emails the
//   owner (owner, 2026-11-18, I26). The phone and the address are deploy-time settings, never in the repo.
// - Alarms live in production permanently; in dev they're switched on only to prove they fire (`-c alarms=on`).
// - The never-linked counts read the access log's security lines (I12): a metric filter for everyone in a day, and a
//   Contributor Insights rule for one family in a fixed 15-minute period.
// - The up-check (production only, I26) calls the coach site's home page and the API's /health from US locations
//   only, so the US-only rule lets it in.

import { Duration, Stack, Validations } from 'aws-cdk-lib';
import type * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as actions from 'aws-cdk-lib/aws-cloudwatch-actions';
import type * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import type * as pipes from 'aws-cdk-lib/aws-pipes';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subs from 'aws-cdk-lib/aws-sns-subscriptions';
import type * as sqs from 'aws-cdk-lib/aws-sqs';
import { Construct } from 'constructs';

/** The thresholds ADR-MASTER §16 and §19 give, as configuration. */
export const THRESHOLDS = {
  /** One family's never-linked failures in a fixed 15-minute period. */
  neverLinkedOneFamily: 3,
  /** Everyone's never-linked failures in a day. */
  neverLinkedADay: 10,
  /** "Approaching" SES's 5% bounce and 0.1% complaint limits. */
  sesBounceRate: 0.04,
  sesComplaintRate: 0.0008,
  /** Signed-in requests refused in 5 minutes because Cognito couldn't say whether the session is live (503). */
  sessionCheckUnavailable: 5,
  /** The API's 5xx in each of 2 running 5-minute periods (owner, 2026-11-30; Batch 32a). */
  api5xx: 5,
  /** Stream records waiting this long mean the Pipe or the archiver has stalled. */
  iteratorAgeMs: 15 * 60 * 1000,
} as const;

/** The completion and finding metrics the jobs report (core.events.ScheduledRuns), by function. */
const NAMESPACE = 'BladeBook';

/** One of the metrics core reports for a function (core.events.ScheduledRuns), summed over `period`. */
export const fnMetric = (fn: lambda.IFunction, metric: string, period: Duration) =>
  new cloudwatch.Metric({ namespace: NAMESPACE, metricName: metric, dimensionsMap: { Function: fn.functionName },
    statistic: 'Sum', period });

/** What core's Sending logs when SES refuses an email (backend/core/.../service/Sending.java). Keep the two the same. */
export const EMAIL_REFUSED_LINE = 'email refused by SES, not retried';

/** What core's CognitoSessions logs when Cognito can't answer a session check (backend/core/.../auth). Keep the two the same. */
export const SESSION_CHECK_UNAVAILABLE_LINE = 'session check: Cognito unavailable';

/** What auth-post-confirmation logs when a sign-in fails (backend/consumers/.../PostConfirmation.java). Keep the two the same. */
export const SIGN_IN_FAILED_LINE = 'post-authentication failed, the sign-in was refused';

/** What it logs when a sign-up confirmation fails, leaving the account with no group. Keep the two the same. */
export const CONFIRMATION_FAILED_LINE = 'post-confirmation failed, the account has no group';

export interface AlarmsProps {
  readonly prefix: string;
  /** Deploy-time settings (I26): the owner's phone for texts, and an address while texts can't be sent. */
  readonly pagePhone?: string;
  readonly pageEmail?: string;
  readonly consumers: ReadonlyMap<string, lambda.IFunction>;
  readonly consumerDeadLetters: ReadonlyMap<string, sqs.IQueue>;
  readonly jobs: ReadonlyMap<string, lambda.IFunction>;
  readonly jobDeadLetters: ReadonlyMap<string, sqs.IQueue>;
  readonly pipe: pipes.CfnPipe;
  readonly pipeDeadLetters: sqs.IQueue;
  readonly ttlArchiver: lambda.IFunction;
  readonly accessLog: logs.ILogGroup;
  /** The one REST API both websites call (Batch 32a: its 5xx pages). */
  readonly restApi: apigw.RestApi;
  /** `api-coach` and `api-client`: each asks Cognito on every signed-in request. */
  readonly apis: readonly lambda.IFunction[];
  /** `auth-post-confirmation`, in the identity stack: by name, so no cross-stack reference. */
  readonly postConfirmationName: string;
  /** The up-check's targets; none in dev unless switched on. */
  readonly upCheck?: { readonly siteHost: string; readonly apiHost: string };
}

export class Alarms extends Construct {
  readonly topic: sns.Topic;
  /** Every alarm that pages, by name. */
  readonly paging = new Map<string, cloudwatch.Alarm>();

  constructor(scope: Construct, id: string, props: AlarmsProps) {
    super(scope, id);
    this.topic = new sns.Topic(this, 'Pages', {
      topicName: `${props.prefix}-pages`,
      displayName: 'BladeBook',
      enforceSSL: true,
    });
    // enforceSSL gives the topic a policy, which replaces SNS's default one, so CloudWatch must be let in explicitly:
    // this account's alarms with this environment's prefix only (found proving the alarms in dev, 2026-11-18).
    const { account, region, partition } = Stack.of(this);
    this.topic.addToResourcePolicy(new iam.PolicyStatement({
      sid: 'AlarmsMayPage',
      principals: [new iam.ServicePrincipal('cloudwatch.amazonaws.com')],
      actions: ['sns:Publish'],
      resources: [this.topic.topicArn],
      conditions: {
        StringEquals: { 'aws:SourceAccount': account },
        ArnLike: { 'aws:SourceArn': `arn:${partition}:cloudwatch:${region}:${account}:alarm:${props.prefix}-*` },
      },
    }));
    if (props.pagePhone) this.topic.addSubscription(new subs.SmsSubscription(props.pagePhone));
    if (props.pageEmail) this.topic.addSubscription(new subs.EmailSubscription(props.pageEmail));
    Validations.of(this.topic).acknowledge({
      id: 'AwsSolutions-SNS2',
      reason: 'Alarm pages carry no personal data (metric names and counts); CloudWatch alarms can\'t publish to a topic under the AWS-managed SNS key.',
    });
    const page = new actions.SnsAction(this.topic);
    const alarm = (name: string, metric: cloudwatch.IMetric, o: {
      threshold: number; op: cloudwatch.ComparisonOperator; periods?: number; missing?: cloudwatch.TreatMissingData;
      description: string;
    }) => {
      const a = new cloudwatch.Alarm(this, name, {
        alarmName: `${props.prefix}-${name}`,
        alarmDescription: o.description,
        metric,
        threshold: o.threshold,
        comparisonOperator: o.op,
        evaluationPeriods: o.periods ?? 1,
        datapointsToAlarm: o.periods ?? 1,
        treatMissingData: o.missing ?? cloudwatch.TreatMissingData.NOT_BREACHING,
      });
      a.addAlarmAction(page);
      this.paging.set(name, a);
      return a;
    };
    const BELOW = cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD;
    const AT_LEAST = cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD;
    const ABOVE = cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD;
    const BREACHING = cloudwatch.TreatMissingData.BREACHING;
    const job = (name: string) => {
      const fn = props.jobs.get(name);
      if (!fn) throw new Error(`no ${name}`);
      return fn;
    };

    // --------------------------------------------------------------- scheduled jobs: a dead man's switch (§19)
    alarm('day-reminder-missed', job('sched-day-reminder').metricInvocations({ period: Duration.days(1), statistic: 'Sum' }),
      { threshold: 1, op: BELOW, missing: BREACHING, description: 'The 7am reminder didn\'t run today (ADR-MASTER §19).' });
    alarm('unpaid-reminder-missed', job('sched-unpaid-reminder').metricInvocations({ period: Duration.days(1), statistic: 'Sum' }),
      { threshold: 1, op: BELOW, periods: 7, missing: BREACHING, description: 'The Monday unpaid reminder hasn\'t run for a week.' });
    alarm('drift-check-missed', job('sched-drift-check').metricInvocations({ period: Duration.days(1), statistic: 'Sum' }),
      { threshold: 1, op: BELOW, missing: BREACHING, description: 'The nightly drift check didn\'t run (I25).' });
    alarm('sweep-missed', fnMetric(job('sched-deadline-sweep'), 'DeadlineSweepCompleted', Duration.hours(1)),
      { threshold: 1, op: BELOW, periods: 2, missing: BREACHING, description: 'No completed deadline sweep for 2 hours (§19).' });
    alarm('roller-missed', fnMetric(job('sched-lesson-roller'), 'LessonRollerCompleted', Duration.days(1)),
      { threshold: 1, op: BELOW, periods: 3, missing: BREACHING, description: 'No completed lesson roller for 3 nights (§19).' });
    // Two nights, not one: a missed night's fees are added by the next run (Batch 38).
    alarm('late-payment-missed', fnMetric(job('sched-late-payment'), 'LatePaymentCompleted', Duration.days(1)),
      { threshold: 1, op: BELOW, periods: 2, missing: BREACHING, description: 'No completed late-payment run for 2 nights (§19).' });

    // ------------------------------------------------------------------------ the drift check's findings (I25)
    const drift = job('sched-drift-check');
    alarm('drift-finish-failed', fnMetric(drift, 'DriftReconcileFailed', Duration.days(1)),
      { threshold: 1, op: AT_LEAST, description: 'A stuck change batch couldn\'t be finished (§19).' });
    alarm('drift-missed-cancellation', fnMetric(drift, 'DriftMissedCancellations', Duration.days(1)),
      { threshold: 1, op: AT_LEAST, description: 'A lesson that should have been cancelled wasn\'t (§19).' });

    // -------------------------------------------------------------------------------------- queues and streams
    for (const name of ['consumer-change-notifier', 'consumer-schedule-change']) {
      const q = props.consumerDeadLetters.get(name);
      if (!q) throw new Error(`no queue for ${name}`);
      alarm(`${name.replace('consumer-', '')}-queue`, q.metricApproximateNumberOfMessagesVisible({ period: Duration.minutes(5), statistic: 'Maximum' }),
        { threshold: 0, op: ABOVE, description: `${name}'s dead-letter queue has a message (§19: ${name === 'consumer-schedule-change' ? 'reconcile, never replay' : 'replay at once'}).` });
    }
    // If the Pipe stalls, no consumer runs and no consumer alarm fires (§19).
    alarm('pipe-queue', props.pipeDeadLetters.metricApproximateNumberOfMessagesVisible({ period: Duration.minutes(5), statistic: 'Maximum' }),
      { threshold: 0, op: ABOVE, description: 'The Pipe couldn\'t put stream records on the bus.' });
    alarm('pipe-failing', new cloudwatch.Metric({ namespace: 'AWS/EventBridge/Pipes', metricName: 'ExecutionFailed',
      dimensionsMap: { PipeName: props.pipe.name! }, statistic: 'Sum', period: Duration.minutes(15) }),
    { threshold: 1, op: AT_LEAST, description: 'The Pipe is failing to put stream records on the bus.' });
    alarm('archiver-behind', props.ttlArchiver.metric('IteratorAge', { period: Duration.minutes(5), statistic: 'Maximum' }),
      { threshold: THRESHOLDS.iteratorAgeMs, op: ABOVE, periods: 3, description: 'The TTL archiver is falling behind the stream.' });

    // ------------------------------------- auth-post-confirmation: a refused sign-in, a new account left with no group
    // One function in two of Cognito's slots (Batch 33; owner, 2026-11-30): a sign-in that fails and an account
    // confirmed with no group are different emergencies, so each pages through its own alarm. Lambda's Errors can't tell
    // them apart, so the function logs a line for a failed sign-in, and the no-group alarm takes every other error:
    // Errors less those lines, so a timeout or a failed start, which log no line, still pages.
    const signInRefused = new logs.MetricFilter(this, 'SignInRefused', {
      logGroup: logs.LogGroup.fromLogGroupName(this, 'PostConfirmationLogs', `/aws/lambda/${props.postConfirmationName}`),
      filterPattern: logs.FilterPattern.stringValue('$.message', '=', `${SIGN_IN_FAILED_LINE}*`),
      metricNamespace: NAMESPACE,
      metricName: 'SignInRefused',
      metricValue: '1',
    }).metric({ statistic: 'Sum', period: Duration.minutes(5) });
    alarm('post-authentication-errors', signInRefused,
      { threshold: 1, op: AT_LEAST, description: 'auth-post-confirmation refused a sign-in: someone couldn\'t log in to a website or the rinkside page. Its log has the reason.' });
    const triggerErrors = new cloudwatch.Metric({ namespace: 'AWS/Lambda', metricName: 'Errors',
      dimensionsMap: { FunctionName: props.postConfirmationName }, statistic: 'Sum', period: Duration.minutes(5) });
    alarm('post-confirmation-errors', new cloudwatch.MathExpression({
      expression: 'FILL(errors, 0) - FILL(signIns, 0)',
      usingMetrics: { errors: triggerErrors, signIns: signInRefused },
      period: Duration.minutes(5),
      label: 'auth-post-confirmation errors other than refused sign-ins',
    }),
    { threshold: 1, op: AT_LEAST, description: 'auth-post-confirmation failed other than on a sign-in: an account may be confirmed with no group (or the function timed out or failed to start). See docs/runbooks/stuck-account.md.' });

    // ------------------------------------------------------------------------------------------- SES (§19)
    const ses = (metricName: string) => new cloudwatch.Metric({ namespace: 'AWS/SES', metricName, statistic: 'Maximum', period: Duration.hours(1) });
    alarm('ses-bounces', ses('Reputation.BounceRate'), { threshold: THRESHOLDS.sesBounceRate, op: AT_LEAST, description: 'SES bounce rate approaching 5%.' });
    alarm('ses-complaints', ses('Reputation.ComplaintRate'), { threshold: THRESHOLDS.sesComplaintRate, op: AT_LEAST, description: 'SES complaint rate approaching 0.1%.' });
    // A refused email (SES's MessageRejected, or no sending address) is final and never retried (owner, 2026-11-17), and
    // isn't a bounce, so neither rate above sees it. Its causes (an unverified sending domain, a sandbox recipient, no
    // email domain at all) refuse every email, not one, so the first refusal pages (2026-11-21). The line is written by
    // core's Sending, in each consumer's and job's own log group.
    const refusals = [...props.consumers.values(), ...props.jobs.values()].map((fn, i) => {
      const filter = new logs.MetricFilter(this, `EmailRefused${i}`, {
        logGroup: logs.LogGroup.fromLogGroupName(this, `EmailRefusedLogs${i}`, `/aws/lambda/${fn.functionName}`),
        // Lines are JSON (Batch 32b): the message field starts with the line, then the template.
        filterPattern: logs.FilterPattern.stringValue('$.message', '=', `${EMAIL_REFUSED_LINE}*`),
        metricNamespace: NAMESPACE,
        metricName: 'EmailsRefused',
        metricValue: '1',
      });
      filter.node.addDependency(fn); // the function's log group is made with it
      return filter;
    });
    alarm('email-refused', refusals[0]!.metric({ statistic: 'Sum', period: Duration.minutes(5) }),
      { threshold: 1, op: AT_LEAST, description: 'SES refused an email, or there is no sending address. Usually every email is refused: check the sending domain\'s verification, the sandbox, and the functions\' BLADEBOOK_MAIL_FROM.' });

    // ------------------------------------------------------------- the session check
    // Every signed-in request asks Cognito whether its session is live, and fails (503) when Cognito can't answer: an
    // outage, a timeout, or its request quota. A few in a row means families and coaches are being turned away.
    const sessionChecks = props.apis.map((fn, i) => {
      const filter = new logs.MetricFilter(this, `SessionCheckUnavailable${i}`, {
        logGroup: logs.LogGroup.fromLogGroupName(this, `SessionCheckLogs${i}`, `/aws/lambda/${fn.functionName}`),
        filterPattern: logs.FilterPattern.stringValue('$.message', '=', `${SESSION_CHECK_UNAVAILABLE_LINE}*`),
        metricNamespace: NAMESPACE,
        metricName: 'SessionCheckUnavailable',
        metricValue: '1',
      });
      filter.node.addDependency(fn);
      return filter;
    });
    alarm('session-check-unavailable', sessionChecks[0]!.metric({ statistic: 'Sum', period: Duration.minutes(5) }),
      { threshold: THRESHOLDS.sessionCheckUnavailable, op: AT_LEAST, description: 'Cognito couldn\'t answer 5 or more session checks in 5 minutes, so those requests got 503 (ADR-023, amended 2026-11-25). Check Cognito\'s health and its GetUser request quota.' });

    // ---------------------------------------------------------------- the API's server errors (Batch 32a)
    // One REST API serves both websites, so its 5xx counts both. One bad request, or a cold start's timeout, doesn't
    // page; 5 or more in each of 2 running 5-minute periods does (owner, 2026-11-30).
    alarm('api-5xx', props.restApi.metricServerError({ statistic: 'Sum', period: Duration.minutes(5) }),
      { threshold: THRESHOLDS.api5xx, op: AT_LEAST, periods: 2, description: 'The API answered 5 or more requests with a 5xx in each of 2 running 5-minute periods (ADR-010 d4). Look at the morning dashboard\'s API panels and the API functions\' logs.' });

    // ------------------------------------------------------------------- never-linked families (§16; I12)
    const neverLinked = new logs.MetricFilter(this, 'NeverLinked', {
      logGroup: props.accessLog,
      filterPattern: logs.FilterPattern.stringValue('$.operation', '=', 'security:never-linked*'),
      metricNamespace: NAMESPACE,
      metricName: 'NeverLinked',
      metricValue: '1',
    });
    alarm('never-linked-a-day', neverLinked.metric({ statistic: 'Sum', period: Duration.days(1) }),
    { threshold: THRESHOLDS.neverLinkedADay, op: AT_LEAST, description: '10 or more never-linked asks across every family today (§16).' });
    const rule = new cloudwatch.CfnInsightRule(this, 'NeverLinkedByFamily', {
      ruleName: `${props.prefix}-never-linked-by-family`,
      ruleState: 'ENABLED',
      ruleBody: JSON.stringify({
        Schema: { Name: 'CloudWatchLogRule', Version: 1 },
        LogGroupNames: [props.accessLog.logGroupName],
        LogFormat: 'JSON',
        Contribution: { Keys: ['$.actor'], Filters: [{ Match: '$.operation', StartsWith: ['security:never-linked'] }] },
        AggregateOn: 'Count',
      }),
    });
    alarm('never-linked-one-family', new cloudwatch.MathExpression({
      expression: `INSIGHT_RULE_METRIC("${rule.ruleName}", "MaxContributorValue")`,
      period: Duration.minutes(15),
      label: 'The most never-linked asks by one family',
    }), { threshold: THRESHOLDS.neverLinkedOneFamily, op: AT_LEAST, description: 'One family made 3 or more never-linked asks in 15 minutes (§16).' });

    // ---------------------------------------------------------------------------- the up-check (§19; I26)
    if (props.upCheck) {
      const check = (cid: string, host: string, path: string) => {
        const hc = new route53.CfnHealthCheck(this, cid, {
          healthCheckConfig: {
            type: 'HTTPS', fullyQualifiedDomainName: host, resourcePath: path, port: 443,
            requestInterval: 30, failureThreshold: 3,
            // The US-only rule refuses anywhere else.
            regions: ['us-east-1', 'us-west-1', 'us-west-2'],
          },
        });
        alarm(`${cid}-down`, new cloudwatch.Metric({ namespace: 'AWS/Route53', metricName: 'HealthCheckStatus',
          dimensionsMap: { HealthCheckId: hc.attrHealthCheckId }, statistic: 'Minimum', period: Duration.minutes(1) }),
        { threshold: 1, op: BELOW, periods: 3, missing: BREACHING, description: `${host}${path} isn't answering (§19).` });
      };
      check('up-site', props.upCheck.siteHost, '/');
      check('up-api', props.upCheck.apiHost, '/api/coach/health');
    }
  }
}
