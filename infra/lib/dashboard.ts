// The morning dashboard (ADR-MASTER §19): what doesn't page, for a look each morning. Built in every environment, alarms
// on or not (owner, 2026-12-08; Batch 32): a dashboard is free (3 per account), so dev keeps one to look at while
// testing. The Pages panel shows the paging alarms' state, so it's there only when the alarms are (`alarms.ts`).

import { Duration } from 'aws-cdk-lib';
import type * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import type * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import type * as sqs from 'aws-cdk-lib/aws-sqs';
import { Construct } from 'constructs';
import { fnMetric } from './alarms.ts';

export interface MorningDashboardProps {
  readonly prefix: string;
  readonly consumers: ReadonlyMap<string, lambda.IFunction>;
  readonly consumerDeadLetters: ReadonlyMap<string, sqs.IQueue>;
  readonly jobs: ReadonlyMap<string, lambda.IFunction>;
  readonly jobDeadLetters: ReadonlyMap<string, sqs.IQueue>;
  /** The one REST API both websites call, and its two functions by name (Batch 32a). */
  readonly restApi: apigw.RestApi;
  readonly apis: ReadonlyMap<string, lambda.IFunction>;
  /** The paging alarms, when they're on; none, no Pages panel. */
  readonly pages?: readonly cloudwatch.IAlarm[];
}

export class MorningDashboard extends Construct {
  readonly dashboard: cloudwatch.Dashboard;
  readonly traceQuery: logs.QueryDefinition;

  constructor(scope: Construct, id: string, props: MorningDashboardProps) {
    super(scope, id);
    const job = (name: string) => {
      const fn = props.jobs.get(name);
      if (!fn) throw new Error(`no ${name}`);
      return fn;
    };
    const roller = job('sched-lesson-roller');
    const drift = job('sched-drift-check');
    const queues = [...props.consumerDeadLetters, ...props.jobDeadLetters].map(([name, q]) =>
      q.metricApproximateNumberOfMessagesVisible({ label: name, period: Duration.hours(1), statistic: 'Maximum' }));

    // The request ID to trace, typed at the top of the dashboard: a pattern variable puts it in place of REQUEST_ID
    // wherever that appears on the board, which is only the trace panel's query (owner, 2026-12-17).
    this.dashboard = new cloudwatch.Dashboard(this, 'Dashboard', {
      dashboardName: `${props.prefix}-morning`,
      variables: [new cloudwatch.DashboardVariable({
        id: 'REQUEST_ID',
        type: cloudwatch.VariableType.PATTERN,
        inputType: cloudwatch.VariableInputType.INPUT,
        value: TRACE_PLACEHOLDER,
        label: 'Request ID or ref',
        defaultValue: cloudwatch.DefaultValue.value('none'),
      })],
    });
    if (props.pages?.length) {
      this.dashboard.addWidgets(new cloudwatch.AlarmStatusWidget({ title: 'Pages', alarms: [...props.pages], width: 24 }));
    }
    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({ title: 'Dead-letter queues', left: queues, width: 12 }),
      new cloudwatch.GraphWidget({ title: 'Jobs completed', width: 12, left: [
        fnMetric(roller, 'LessonRollerCompleted', Duration.days(1)),
        fnMetric(roller, 'YearCloseCompleted', Duration.days(1)),
        fnMetric(drift, 'DriftCheckCompleted', Duration.days(1)),
        fnMetric(job('sched-late-payment'), 'LatePaymentCompleted', Duration.days(1)),
      ] }),
      new cloudwatch.GraphWidget({ title: 'Drift check: re-prices outstanding', width: 12,
        left: [fnMetric(drift, 'DriftOutstandingReprices', Duration.days(1))] }),
      new cloudwatch.GraphWidget({ title: 'Consumer errors', width: 12,
        left: [...props.consumers].map(([name, fn]) => fn.metricErrors({ label: name, period: Duration.hours(1) })) }),
    );

    // The API (Batch 32a; ADR-MASTER §19): metrics AWS already records, no custom ones. One REST API serves
    // both websites, so its own 4xx and 5xx can't say which; each function's errors and throttles do.
    const api = props.restApi;
    const fiveMinutes = Duration.minutes(5);
    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({ title: 'API errors (one REST API, both websites)', width: 12, left: [
        api.metricClientError({ label: '4xx', statistic: 'Sum', period: fiveMinutes }),
        api.metricServerError({ label: '5xx', statistic: 'Sum', period: fiveMinutes }),
      ] }),
      new cloudwatch.GraphWidget({ title: 'API requests', width: 12,
        left: [api.metricCount({ label: 'requests', statistic: 'Sum', period: fiveMinutes })] }),
      new cloudwatch.GraphWidget({ title: 'API latency', width: 12, left: [
        api.metricLatency({ label: 'p50', statistic: 'p50', period: fiveMinutes }),
        api.metricLatency({ label: 'p99', statistic: 'p99', period: fiveMinutes }),
      ] }),
      new cloudwatch.GraphWidget({ title: 'Errors and throttles by API', width: 12,
        left: [...props.apis].flatMap(([name, fn]) => [
          fn.metricErrors({ label: `${name} errors`, statistic: 'Sum', period: fiveMinutes }),
          fn.metricThrottles({ label: `${name} throttles`, statistic: 'Sum', period: fiveMinutes }),
        ]) }),
    );

    // Trace a request (Batch 32b; owner, 2026-12-17): every line carrying one correlation ID, from the APIs,
    // the consumers and the jobs. `like` takes the whole ID or the 8-character (ref …) a coach's error message shows.
    // The TTL archiver is left out: a TTL removal carries no request ID. The panel's query runs each time the dashboard
    // loads (Logs Insights charges by the data it reads); until an ID is typed it looks for "none" and finds nothing.
    // Each function is named <prefix>-<its key> (`backend-function.ts`, `api.ts`), and logs to /aws/lambda/<that name>.
    const tracedFunctions = [...props.apis, ...props.consumers, ...props.jobs];
    const tracedLogGroups = tracedFunctions.map(([name]) => `/aws/lambda/${props.prefix}-${name}`);
    this.dashboard.addWidgets(new cloudwatch.LogQueryWidget({
      title: 'Trace a request',
      logGroupNames: tracedLogGroups,
      queryLines: traceQueryLines(TRACE_PLACEHOLDER),
      view: cloudwatch.LogQueryVisualizationType.TABLE,
      width: 24,
      height: 8,
    }));

    // The same query saved in Logs Insights (its Queries panel), for tracing without the dashboard.
    this.traceQuery = new logs.QueryDefinition(this, 'TraceQuery', {
      queryDefinitionName: `${props.prefix}/Trace a request`,
      queryString: new logs.QueryString({
        fields: TRACE_FIELDS,
        filterStatements: [traceFilter('PASTE-ID-OR-REF')],
        sort: '@timestamp asc',
      }),
      logGroups: tracedLogGroups.map((logGroupName, index) =>
        logs.LogGroup.fromLogGroupName(this, `Traced${index}`, logGroupName)),
    });
    // Named, not referenced, so made after the functions (and their log groups) are.
    for (const [, tracedFunction] of tracedFunctions) this.traceQuery.node.addDependency(tracedFunction);
  }
}

/** Replaced on the dashboard by what's typed in its request ID box. */
export const TRACE_PLACEHOLDER = 'REQUEST_ID';
const TRACE_FIELDS = ['@timestamp', '@log', 'requestId', 'eventType', 'level', 'message'];
const traceFilter = (requestId: string) => `requestId like "${requestId}"`;
const traceQueryLines = (requestId: string) =>
  [`fields ${TRACE_FIELDS.join(', ')}`, `filter ${traceFilter(requestId)}`, 'sort @timestamp asc'];
