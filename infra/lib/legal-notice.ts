// The role the owner's `legal-notice` command runs as (infra/scripts/legal-notice.ts; docs/runbooks/legal-notice.md): it
// lists the logins, emails them the one template that says the terms or a privacy policy is changing, and records who
// was told. It reads and writes nothing else in the table: a notice's records are in a partition of their own.

import { Duration, Validations } from 'aws-cdk-lib';
import type * as cognito from 'aws-cdk-lib/aws-cognito';
import type * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

export const LEGAL_NOTICE_EMAILS = ['legal-change'];

export interface LegalNoticeProps {
  readonly prefix: string;
  readonly table: dynamodb.ITable;
  readonly userPool: cognito.IUserPool;
  /** Who may take it on: the owner's sign-in, as for support-admin. */
  readonly trustedBy: iam.IPrincipal;
}

export class LegalNotice extends Construct {
  readonly role: iam.Role;

  constructor(scope: Construct, id: string, props: LegalNoticeProps) {
    super(scope, id);
    this.role = new iam.Role(this, 'Role', {
      roleName: `${props.prefix}-legal-notice`,
      description: 'The legal-notice command only: emails accounts that the terms or a privacy policy is changing.',
      maxSessionDuration: Duration.hours(1),
      assumedBy: props.trustedBy,
    });
    const policy = new iam.Policy(this, 'Policy', {
      statements: [
        new iam.PolicyStatement({
          sid: 'WhoWasTold',
          actions: ['dynamodb:Query', 'dynamodb:PutItem'],
          resources: [props.table.tableArn],
          conditions: { 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['LEGALNOTICE#*'] } },
        }),
        new iam.PolicyStatement({
          sid: 'Logins',
          actions: ['cognito-idp:ListUsersInGroup'],
          resources: [props.userPool.userPoolArn],
        }),
        new iam.PolicyStatement({
          sid: 'SendLimitsAndBlockedAddresses',
          actions: ['ses:GetAccount', 'ses:ListSuppressedDestinations'],
          resources: ['*'],
        }),
      ],
    });
    policy.attachToRole(this.role);
    Validations.of(policy).acknowledge({
      id: 'AwsSolutions-IAM5[Resource::*]',
      reason: 'Reading the account\'s send limits and blocked addresses: SES has no resource to name for either.',
    });
  }
}
