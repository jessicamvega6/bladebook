// The database gate (ADR-MASTER §16). Neither API function's own role can touch the
// table: per request, `api-coach` assumes `coach-tenant` tagged with the coach's `sub`, and `api-client` assumes
// `client-tenant` tagged with the family's `sub` (and, for its second session, the coach and its standing with them), or
// `code-lookup` before sign-in; either API assumes `support-ticket-writer` for BladeBook Support's form. Each policy limits the session to its own partition by `dynamodb:LeadingKeys`.
//
// The database gate tests (docs/runbooks/database-gate-tests.sh) run against these very roles in dev (I11), through
// `<prefix>-gate-test`, which only dev's tenant roles trust. Change a statement here, then re-run them.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Duration, Validations } from 'aws-cdk-lib';
import type * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';
import { CODE_WRITE_ATTRIBUTES } from './write-lists.ts';

/**
 * The read allowlists, from the one copy both sides use: core's `client-read-allowlist.json`, which core.data's local mode
 * also enforces (written 2026-11-17, I2). They fail closed.
 */
const allowlist = JSON.parse(readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../backend/core/src/main/resources/bladebook/client-read-allowlist.json'), 'utf8',
)) as { coachPublic: string[]; coachCode: string[]; skaterCode: string[] };

/** What a family may read in an `ACTIVE` coach's partition. */
export const COACH_PUBLIC_ATTRIBUTES: readonly string[] = allowlist.coachPublic;

/** A `CODE#` item's fields: what the code screen shows. */
export const CODE_ATTRIBUTES: readonly string[] = allowlist.coachCode;

/** A `SKATERCODE#` item's fields: the skater's ID and display name (ADR-MASTER §16). */
export const SKATER_CODE_ATTRIBUTES: readonly string[] = allowlist.skaterCode;

/** A BladeBook Support ticket's attributes (Batch 28b), from the one copy core's SupportRepository also reads. */
export const SUPPORT_TICKET_ATTRIBUTES: readonly string[] = (JSON.parse(readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../backend/core/src/main/resources/bladebook/support-ticket-attributes.json'), 'utf8',
)) as { attributes: string[] }).attributes;

const ITEM_WRITES = ['dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:ConditionCheckItem'];

/**
 * The correlation ID core's RequestIdStamp writes on every item the APIs put or update (Batch 32b). Any write held to a
 * list of attributes must allow it, or AWS refuses the stamped write. Write lists only: no read list gains it.
 */
export const REQUEST_ID_ATTRIBUTE = 'requestId';

/** What a coach may write on a `CODE#` item (write-lists.ts): its fields, and the stamped correlation ID (2026-12-17). */
export { CODE_WRITE_ATTRIBUTES };

export interface TenantRolesProps {
  readonly table: dynamodb.ITable;
  /** BladeBook Support's own table (Batch 28c): `support-ticket-writer` may write there and nowhere else. */
  readonly supportTable: dynamodb.ITable;
  /** Dev only (I11): the gate tests' role, which the tenant roles trust as they trust the APIs. */
  readonly gateTest?: { readonly prefix: string };
}

export class TenantRoles extends Construct {
  /** `api-coach`'s execution role: logs, and assuming `coach-tenant`. No DynamoDB actions. */
  readonly apiCoachRole: iam.Role;
  /** `api-client`'s execution role: logs, and assuming `client-tenant` and `code-lookup`. No DynamoDB actions. */
  readonly apiClientRole: iam.Role;
  readonly coachTenant: iam.Role;
  readonly clientTenant: iam.Role;
  readonly codeLookup: iam.Role;
  /** Before sign-in, for BladeBook Support's form on either API: put a new `SUPPORT` item, nothing else (Batch 28b). */
  readonly supportTicketWriter: iam.Role;
  /** Dev only: `<prefix>-gate-test`, which the owner signs into to run the gate tests. */
  readonly gateTest?: iam.Role;

  constructor(scope: Construct, id: string, props: TenantRolesProps) {
    super(scope, id);
    const table = props.table.tableArn;
    const lambdaRole = (name: string, description: string): iam.Role =>
      new iam.Role(this, name, {
        assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
        description,
        managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole')],
      });
    this.apiCoachRole = lambdaRole('ApiCoachRole',
      'api-coach: no DynamoDB actions; assumes coach-tenant per request and support-ticket-writer signed out.');
    this.apiClientRole = lambdaRole('ApiClientRole',
      'api-client: no DynamoDB actions; assumes client-tenant per request and code-lookup before sign-in.');
    // Dev only (I11): the owner signs into it (anyone in this account who may assume roles) and it can do nothing but
    // start tenant sessions, under the same tag rules as the APIs. No DynamoDB actions of its own.
    if (props.gateTest) {
      this.gateTest = new iam.Role(this, 'GateTestRole', {
        roleName: `${props.gateTest.prefix}-gate-test`,
        assumedBy: new iam.AccountRootPrincipal(),
        maxSessionDuration: Duration.hours(1),
        description: 'Dev only: runs the database gate tests against the real tenant roles (ADR-021 d7, ADR-022 d9, I11).',
      });
    }
    const gate = this.gateTest ? [this.gateTest] : [];

    // ------------------------------------------------------------------------------------------------- coach-tenant
    this.coachTenant = this.tenantRole('CoachTenant', 'coach-tenant: one coach\'s partition, tagged coachId.',
      trust([this.apiCoachRole, ...gate], ['coachId'], 'coachId'), [
        new iam.PolicyStatement({
          sid: 'OwnPartitionOnly',
          actions: ['dynamodb:GetItem', 'dynamodb:BatchGetItem', 'dynamodb:Query', ...ITEM_WRITES],
          resources: [table, `${table}/index/GSI3`],
          conditions: { 'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': ['COACH#${aws:PrincipalTag/coachId}'] } },
        }),
        new iam.PolicyStatement({
          sid: 'CoachCodeWrite',
          actions: ITEM_WRITES,
          resources: [table],
          conditions: {
            'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['CODE#*'], 'dynamodb:Attributes': [...CODE_WRITE_ATTRIBUTES] },
            StringEqualsIfExists: { 'dynamodb:ReturnValues': 'NONE' },
          },
        }),
      ]);

    // ------------------------------------------------------------------------------------------------ client-tenant
    const codeRead = (sid: string, prefix: string, attributes: readonly string[]): iam.PolicyStatement =>
      new iam.PolicyStatement({
        sid,
        actions: ['dynamodb:GetItem'],
        resources: [table],
        conditions: {
          'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': [`${prefix}*`] },
          'ForAllValues:StringEquals': { 'dynamodb:Attributes': [...attributes] },
          StringEquals: { 'dynamodb:Select': 'SPECIFIC_ATTRIBUTES' },
        },
      });
    const ownClient = { 'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': ['CLIENT#${aws:PrincipalTag/clientId}'] } };
    const linkedCoach = { 'dynamodb:LeadingKeys': ['COACH#${aws:PrincipalTag/coachId}'] };
    this.clientTenant = this.tenantRole('ClientTenant',
      'client-tenant: one family\'s partition, and reads of its ACTIVE coach\'s public fields.',
      trust([this.apiClientRole, ...gate], ['clientId', 'coachId', 'linkStatus'], 'clientId'), [
        new iam.PolicyStatement({
          sid: 'OwnClientPartition',
          actions: ['dynamodb:GetItem', 'dynamodb:BatchGetItem', 'dynamodb:Query', ...ITEM_WRITES],
          resources: [table],
          conditions: ownClient,
        }),
        new iam.PolicyStatement({
          sid: 'OwnClientIndex', actions: ['dynamodb:Query'], resources: [`${table}/index/GSI1`], conditions: ownClient,
        }),
        new iam.PolicyStatement({
          sid: 'CoachPartitionPublicRead',
          actions: ['dynamodb:GetItem', 'dynamodb:BatchGetItem', 'dynamodb:Query'],
          resources: [table],
          conditions: {
            'ForAllValues:StringEquals': { ...linkedCoach, 'dynamodb:Attributes': [...COACH_PUBLIC_ATTRIBUTES] },
            StringEquals: { 'dynamodb:Select': 'SPECIFIC_ATTRIBUTES', 'aws:PrincipalTag/linkStatus': 'ACTIVE' },
          },
        }),
        new iam.PolicyStatement({
          sid: 'CoachPartitionWrite',
          actions: ITEM_WRITES,
          resources: [table],
          conditions: {
            'ForAllValues:StringEquals': linkedCoach,
            StringEqualsIfExists: { 'dynamodb:ReturnValues': 'NONE' },
          },
        }),
        // Batch 39: only the coach's side starts or lifts a booking block. A booking's check that there is none is
        // ConditionCheckItem, which this leaves alone.
        new iam.PolicyStatement({
          sid: 'NeverWriteBookingBlock',
          effect: iam.Effect.DENY,
          actions: ['dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem'],
          resources: [table],
          conditions: { 'ForAnyValue:StringEquals': { 'dynamodb:Attributes': ['bookingBlockedAt'] } },
        }),
        // What a coach agreed to at sign-up (`COACH#<sub> / ACCEPTANCE`) is written by the coach's side only. A family
        // still writes its own, in its own partition.
        new iam.PolicyStatement({
          sid: 'NeverWriteCoachAcceptance',
          effect: iam.Effect.DENY,
          actions: ['dynamodb:PutItem', 'dynamodb:UpdateItem'],
          resources: [table],
          conditions: {
            'ForAnyValue:StringLike': { 'dynamodb:LeadingKeys': ['COACH#*'] },
            'ForAnyValue:StringEquals': { 'dynamodb:Attributes': ['termsVersion', 'privacyVersion'] },
          },
        }),
        codeRead('CoachCodeRead', 'CODE#', CODE_ATTRIBUTES),
        codeRead('SkaterCodeRead', 'SKATERCODE#', SKATER_CODE_ATTRIBUTES),
      ]);

    // -------------------------------------------------------------------------------------------------- code-lookup
    // Untagged: no identity exists before sign-in. Its trust gives no sts:TagSession, so no session can carry a tag.
    this.codeLookup = this.tenantRole('CodeLookup', 'code-lookup: before sign-in, a coach code\'s name fields only.', {
      Version: '2012-10-17',
      Statement: [{
        Effect: 'Allow', Principal: { AWS: [this.apiClientRole, ...gate].map((role) => role.roleArn) }, Action: 'sts:AssumeRole',
      }],
    }, [codeRead('CoachCodeRead', 'CODE#', CODE_ATTRIBUTES)]);

    // ------------------------------------------------------------------------------------------ support-ticket-writer
    // Batch 28b (owner, 2026-12-03): both signed-out support routes. Untagged, like code-lookup. It may only put an item
    // in the SUPPORT partition of the support table (its own table since Batch 28c), holding a ticket's attributes and
    // returning nothing: no read, update or delete, and nothing in the main table. That the put is of a new item
    // (attribute_not_exists) is the code's condition; IAM can't require one. Neither tenant role reaches the support
    // table: each is held to the main table above.
    this.supportTicketWriter = this.tenantRole('SupportTicketWriter',
      'support-ticket-writer: before sign-in, put a new BladeBook Support ticket and nothing else.', {
        Version: '2012-10-17',
        Statement: [{
          Effect: 'Allow',
          Principal: { AWS: [this.apiCoachRole, this.apiClientRole, ...gate].map((role) => role.roleArn) },
          Action: 'sts:AssumeRole',
        }],
      }, [new iam.PolicyStatement({
        sid: 'PutNewTicketOnly',
        actions: ['dynamodb:PutItem'],
        resources: [props.supportTable.tableArn],
        conditions: {
          'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': ['SUPPORT'], 'dynamodb:Attributes': [...SUPPORT_TICKET_ATTRIBUTES] },
          StringEqualsIfExists: { 'dynamodb:ReturnValues': 'NONE' },
        },
      })]);

    // ----------------------------------------------------------------------------- the API roles may assume them
    this.apiCoachRole.addToPrincipalPolicy(assume([this.coachTenant]));
    this.apiCoachRole.addToPrincipalPolicy(assumeUntagged([this.supportTicketWriter]));
    this.apiClientRole.addToPrincipalPolicy(assume([this.clientTenant, this.codeLookup]));
    this.apiClientRole.addToPrincipalPolicy(assumeUntagged([this.supportTicketWriter]));
    this.gateTest?.addToPrincipalPolicy(assume([this.coachTenant, this.clientTenant, this.codeLookup]));
    this.gateTest?.addToPrincipalPolicy(assumeUntagged([this.supportTicketWriter]));

    for (const role of [this.apiCoachRole, this.apiClientRole]) {
      Validations.of(role).acknowledge({
        id: 'AwsSolutions-IAM4[Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole]',
        reason: 'AWSLambdaBasicExecutionRole only lets the function write its own logs.',
      });
    }
  }

  private tenantRole(id: string, description: string, trustPolicy: object, statements: iam.PolicyStatement[]): iam.Role {
    const role = new iam.Role(this, id, {
      // Replaced below: CDK's principal helpers can't state "exactly these tag keys".
      assumedBy: new iam.AccountRootPrincipal(),
      description,
      inlinePolicies: { Gate: new iam.PolicyDocument({ statements }) },
    });
    (role.node.defaultChild as iam.CfnRole).assumeRolePolicyDocument = trustPolicy;
    return role;
  }
}

/**
 * Only `callers` (the API, and in dev the gate tests' role) may assume the role, for one hour, with tag keys from `keys` alone and `required` always present, and
 * with the person's `sub` as source identity (ADR-MASTER §16).
 */
function trust(callers: iam.IRole[], keys: string[], required: string): object {
  const principal = { AWS: callers.map((caller) => caller.roleArn) };
  return {
    Version: '2012-10-17',
    Statement: [
      {
        Effect: 'Allow',
        Principal: principal,
        Action: ['sts:AssumeRole', 'sts:TagSession'],
        Condition: {
          'ForAllValues:StringEquals': { 'aws:TagKeys': keys },
          Null: { [`aws:RequestTag/${required}`]: 'false' },
        },
      },
      // Its own statement: STS checks setting the source identity without the request's tags, so the tag conditions
      // above would refuse it (found deploying to dev, 2026-11-17).
      { Effect: 'Allow', Principal: principal, Action: 'sts:SetSourceIdentity' },
    ],
  };
}

/** An untagged session with no source identity: before sign-in there's nobody to name. */
function assumeUntagged(roles: iam.IRole[]): iam.PolicyStatement {
  return new iam.PolicyStatement({ actions: ['sts:AssumeRole'], resources: roles.map((role) => role.roleArn) });
}

function assume(roles: iam.IRole[]): iam.PolicyStatement {
  return new iam.PolicyStatement({
    actions: ['sts:AssumeRole', 'sts:TagSession', 'sts:SetSourceIdentity'],
    resources: roles.map((role) => role.roleArn),
  });
}
