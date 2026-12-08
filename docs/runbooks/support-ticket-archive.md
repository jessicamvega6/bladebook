# Move closed support tickets to the archive

*Decided by the owner 2026-12-03 (ADR-017, amended; `FeatureDecriptions/Support.md`). Built with Batch 28.*

## The quick way

```sh
aws sso login --sso-session bladebook
docs/runbooks/support-ticket.sh archive          # BB_ENV=prod for production
```

It does steps 2 to 6 below as `support-admin`, stops before deleting anything if a ticket didn't arrive in Deep
Archive, and deletes its copies on this computer. `support-ticket.sh restore <ticketId> <year>` and `restore-status`
do *Getting a ticket back*. The steps below are what it runs, for reference.

## The role

Run every command here as the **support admin role** (`<prefix>-support-admin`), which only the owner's IAM Identity
Center sign-in can take on (Identity Center asks for MFA). Set `<profile>` to an AWS CLI profile that assumes it;
`support-ticket.sh` takes it on for you. CloudTrail logs every change it makes, with who made it (ADR-012, amended
2026-12-03): dev's trail is `bladebook-dev-support-changes` (Batch 28c); production's goes to the central log bucket.

## When

Whenever you choose. Support tickets have no expiry, so closed ones stay in the table until you run this. Only
**closed** tickets are moved; an open one is never touched. Each closed ticket becomes one object in the archive
bucket, stored straight into **S3 Glacier Deep Archive**, and is then deleted from the table.

Deep Archive is the cheapest storage S3 has. Getting a ticket back takes up to 48 hours (see the end). The bucket
already moves everything else there after 30 days, so a ticket written there directly isn't moved or charged twice.

A ticket holds personal data: names, a skater's name, phone digits. The copies you make on this computer are
deleted at the end.

## 1. Find the table and the archive bucket

```sh
STACK=bladebook-<env>-app      # bladebook-dev-app or the production stack
PROFILE=<profile>
# The support table: tickets have their own table, apart from the main one and its backups (Batch 28c).
TABLE=$(aws cloudformation describe-stacks --stack-name "$STACK" --profile "$PROFILE" \
  --query "Stacks[0].Outputs[?OutputKey=='SupportTableName'].OutputValue" --output text)
aws cloudformation describe-stack-resources --stack-name "$STACK" --profile "$PROFILE" \
  --query "StackResources[?ResourceType=='AWS::S3::Bucket'].[LogicalResourceId,PhysicalResourceId]" --output table
```

The archive bucket is the one whose logical ID contains `Archive` but **not** `AccessLogArchive`.

```sh
BUCKET=<that bucket's physical ID>
```

## 2. List the closed tickets

```sh
WORK=$(mktemp -d) && chmod 700 "$WORK"
aws dynamodb query --table-name "$TABLE" --profile "$PROFILE" \
  --key-condition-expression 'PK = :pk' --filter-expression 'ticketStatus = :c' \
  --expression-attribute-values '{":pk":{"S":"SUPPORT"},":c":{"S":"CLOSED"}}' > "$WORK/closed.json"
jq '.Items | length' "$WORK/closed.json"
jq -r '.Items[] | [.SK.S, .outcome.S, .closedAt.S] | @tsv' "$WORK/closed.json"
```

Check the count and the list look right. Nothing has changed yet. (If `LastEvaluatedKey` is in the output there are
more than one page: run this runbook again afterwards to move the rest.)

## 3. Write each ticket to the archive

Each ticket goes to `support-tickets/<year it was closed>/<ticketId>.json`, as the table stored it.

```sh
jq -c '.Items[]' "$WORK/closed.json" | while read -r item; do
  id=$(jq -r '.ticketId.S' <<<"$item"); year=$(jq -r '.closedAt.S[0:4]' <<<"$item")
  printf '%s\n' "$item" > "$WORK/$id.json"
  aws s3api put-object --bucket "$BUCKET" --key "support-tickets/$year/$id.json" --body "$WORK/$id.json" \
    --storage-class DEEP_ARCHIVE --server-side-encryption aws:kms --checksum-algorithm SHA256 \
    --profile "$PROFILE" > /dev/null && echo "archived $id"
done
```

## 4. Check every ticket arrived

```sh
jq -c '.Items[]' "$WORK/closed.json" | while read -r item; do
  id=$(jq -r '.ticketId.S' <<<"$item"); year=$(jq -r '.closedAt.S[0:4]' <<<"$item")
  aws s3api head-object --bucket "$BUCKET" --key "support-tickets/$year/$id.json" --profile "$PROFILE" \
    --query StorageClass --output text | sed "s/^/$id /"
done
```

Every line must say `DEEP_ARCHIVE`. If any ticket is missing or says something else, **stop**: don't delete anything,
and run step 3 again for it.

## 5. Delete them from the table

The delete only goes ahead while the ticket is still closed, so a ticket reopened meanwhile is left alone.

```sh
jq -c '.Items[]' "$WORK/closed.json" | while read -r item; do
  sk=$(jq -r '.SK.S' <<<"$item")
  aws dynamodb delete-item --table-name "$TABLE" --profile "$PROFILE" \
    --key "{\"PK\":{\"S\":\"SUPPORT\"},\"SK\":{\"S\":\"$sk\"}}" \
    --condition-expression 'ticketStatus = :c' --expression-attribute-values '{":c":{"S":"CLOSED"}}' \
    && echo "deleted $sk"
done
```

A `ConditionalCheckFailedException` means that ticket was reopened: it stays in the table, and its archived copy is
harmless (the next run overwrites it once it closes again).

## 6. Remove the copies on this computer

```sh
rm -rf "$WORK"
```

## Getting a ticket back

Deep Archive objects must be restored before they can be read. Bulk restores are the cheapest and take up to 48
hours; this keeps the readable copy for 7 days.

```sh
aws s3api restore-object --bucket "$BUCKET" --key "support-tickets/<year>/<ticketId>.json" \
  --restore-request '{"Days":7,"GlacierJobParameters":{"Tier":"Bulk"}}' --profile "$PROFILE"
aws s3api head-object --bucket "$BUCKET" --key "support-tickets/<year>/<ticketId>.json" \
  --query Restore --profile "$PROFILE"      # ongoing-request="false" means it's ready
aws s3 cp "s3://$BUCKET/support-tickets/<year>/<ticketId>.json" - --profile "$PROFILE"
```

## How long the archive keeps them

The archive bucket has no expiry yet: it waits on the legal review (ADR-017). Tickets follow whatever it is given.
