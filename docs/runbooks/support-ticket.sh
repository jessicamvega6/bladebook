#!/usr/bin/env bash
# BladeBook Support's runbooks as one script (Batch 28c): mfa-support.md (a ticket to turn off two-step sign-in) and
# support-ticket-archive.md (moving closed tickets to the archive). Every step runs as support-admin, so every change
# is in the support-changes trail; nothing needs filling in by hand.
#
#   ./support-ticket.sh list                       the open tickets
#   ./support-ticket.sh check    <ticketId>        steps 1-2: find the account and check the ticket's details
#   ./support-ticket.sh emailed  <ticketId>        step 3: email the account's login address, and record it
#   ./support-ticket.sh turn-off <ticketId>        step 4: on a reply within 48 hours, turn it off, sign out, email
#   ./support-ticket.sh close    <ticketId> <OUTCOME>   step 5: DETAILS_DIDNT_MATCH, NO_REPLY, NO_ACCOUNT or NOT_MFA
#   ./support-ticket.sh archive                    move every closed ticket to Deep Archive
#   ./support-ticket.sh restore  <ticketId> <year> ask for an archived ticket back (up to 48 hours)
#
# BB_ENV picks the environment (dev by default); BB_PROFILE your own AWS sign-in (bladebook-<env> by default). Sign in
# first: aws sso login --sso-session bladebook
set -euo pipefail

die() { echo "ERROR: $*" >&2; exit 1; }
command -v aws >/dev/null || die "the AWS CLI is not installed"
command -v jq  >/dev/null || die "jq is not installed (brew install jq)"

usage() { sed -n '6,13p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }
case "${1:-}" in list|check|emailed|turn-off|close|archive|restore|restore-status) ;; *) usage ;; esac

ENV_NAME="${BB_ENV:-dev}"
case "$ENV_NAME" in dev|prod) ;; *) die "BB_ENV must be dev or prod" ;; esac
BASE_PROFILE="${BB_PROFILE:-bladebook-$ENV_NAME}"
STACK="bladebook-$ENV_NAME-app"
OUTCOMES="TURNED_OFF DETAILS_DIDNT_MATCH NO_REPLY NO_ACCOUNT NOT_MFA"

# ---------------------------------------------------------------- sign in as support-admin

me=$(aws sts get-caller-identity --profile "$BASE_PROFILE" --query Arn --output text 2>/dev/null) \
  || die "not signed in. Run: aws sso login --sso-session bladebook"
outputs=$(aws cloudformation describe-stacks --stack-name "$STACK" --profile "$BASE_PROFILE" \
  --query 'Stacks[0].Outputs' --output json) || die "can't read $STACK's outputs"
output() { jq -r --arg k "$1" '.[] | select(.OutputKey == $k) | .OutputValue' <<<"$outputs"; }
ROLE=$(output SupportAdminRoleArn)
[ -n "$ROLE" ] || die "$STACK has no support-admin role yet: its deploy needs the SUPPORT_ADMIN_PERMISSION_SET setting"
TICKETS=$(output SupportTableName)
TABLE=$(output TableName)
POOL=$(output UserPoolId)
BUCKET=$(output ArchiveBucketName)
# The two emails to the account (Batch 37): from support@, Reply-To the support mailbox (owner, 2026-12-16).
MAIL_FROM=$(output SupportEmailFrom)
MAILBOX=$(output SupportMailbox)
COACH_SITE=$(output CoachSiteUrl)
FAMILY_SITE=$(output FamilySiteUrl)

# The session is named after you, so the trail shows who made each change.
who=$(sed 's#.*/##' <<<"$me" | tr -c 'A-Za-z0-9+=,.@_-' '-' | cut -c1-64)
creds=$(aws sts assume-role --role-arn "$ROLE" --role-session-name "$who" --profile "$BASE_PROFILE" --output json) \
  || die "could not take on support-admin. Only the owner's Identity Center sign-in may."
export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN
AWS_ACCESS_KEY_ID=$(jq -r .Credentials.AccessKeyId <<<"$creds")
AWS_SECRET_ACCESS_KEY=$(jq -r .Credentials.SecretAccessKey <<<"$creds")
AWS_SESSION_TOKEN=$(jq -r .Credentials.SessionToken <<<"$creds")
export AWS_REGION="${AWS_REGION:-us-east-1}"
unset AWS_PROFILE

now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
s() { jq -nc --arg v "$1" '{S:$v}'; }

# ---------------------------------------------------------------- tickets

open_tickets() {
  aws dynamodb query --table-name "$TICKETS" --key-condition-expression 'PK = :pk' \
    --filter-expression 'ticketStatus = :o' \
    --expression-attribute-values '{":pk":{"S":"SUPPORT"},":o":{"S":"OPEN"}}' --output json
}

# The ticket with this ID, as the table stores it; dies if there isn't one.
ticket() {
  local id="$1" t
  [[ "$id" =~ ^[A-Za-z0-9-]+$ ]] || die "a ticket ID is letters, digits and dashes"
  t=$(aws dynamodb query --table-name "$TICKETS" --key-condition-expression 'PK = :pk' \
    --filter-expression 'ticketId = :id' \
    --expression-attribute-values "$(jq -nc --arg id "$id" '{":pk":{S:"SUPPORT"},":id":{S:$id}}')" --output json \
    | jq -c '.Items[0] // empty')
  [ -n "$t" ] || die "no ticket $id"
  echo "$t"
}
field() { jq -r --arg f "$2" '.[$f] | (.S // .N // "")' <<<"$1"; }

set_on_open() { # ticket-json update-expression values-json
  aws dynamodb update-item --table-name "$TICKETS" \
    --key "$(jq -c '{PK, SK}' <<<"$1")" --update-expression "$2" --condition-expression 'ticketStatus = :open' \
    --expression-attribute-values "$(jq -c '. + {":open":{S:"OPEN"}}' <<<"$3")" >/dev/null \
    || die "the ticket isn't open any more"
}

close_ticket() { # ticket-json outcome
  set_on_open "$1" 'SET ticketStatus = :c, closedAt = :t, outcome = :o' \
    "$(jq -nc --arg t "$(now)" --arg o "$2" '{":c":{S:"CLOSED"},":t":{S:$t},":o":{S:$o}}')"
  echo "Closed $(field "$1" ticketId): $2."
}

# ---------------------------------------------------------------- the account

account_for() { # login email -> the Cognito user as JSON, or nothing
  local email="$1"
  [[ "$email" =~ ^[^\"\\[:space:]]+@[^\"\\[:space:]]+$ ]] || die "the ticket's email doesn't look like one: $email"
  aws cognito-idp list-users --user-pool-id "$POOL" --filter "email = \"$email\"" --output json | jq -c '.Users[0] // empty'
}
attr() { jq -r --arg n "$2" '.Attributes[] | select(.Name == $n) | .Value' <<<"$1"; }
mfa_on() { aws cognito-idp admin-get-user --user-pool-id "$POOL" --username "$1" --output json \
  | jq -e '(.UserMFASettingList // []) | index("SOFTWARE_TOKEN_MFA")' >/dev/null; }

row() { printf '  %-14s %-28s %-28s %s\n' "$1" "$2" "$3" "$4"; }
norm() { tr '[:upper:]' '[:lower:]' <<<"$1" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//; s/[[:space:]]+/ /g'; }
same() { [ "$(norm "$1")" = "$(norm "$2")" ]; }
between() { [ "$1" -ge "$2" ] && [ "$1" -le "$3" ]; }
mark() { if "$@"; then echo "yes"; else echo "NO"; fi; }

# ---------------------------------------------------------------- the emails to the account (Batch 37)

need_mail() {
  [ -n "$MAIL_FROM" ] || die "$STACK has no SupportEmailFrom: support-admin can't send email (no email domain?)"
  [ -n "$MAILBOX" ] || die "$STACK has no SupportMailbox: deploy with the supportMailbox setting"
}

# Sends one of the two support templates to a login email from Cognito; prints SES's message ID, or fails.
send_template() { # template to data-json
  local content
  content=$(jq -nc --arg t "$1" --arg d "$3" '{Template: {TemplateName: $t, TemplateData: $d}}')
  aws sesv2 send-email --from-email-address "BladeBook Support <$MAIL_FROM>" \
    --destination "$(jq -nc --arg to "$2" '{ToAddresses: [$to]}')" --reply-to-addresses "$MAILBOX" \
    --content "$content" --query MessageId --output text
}

# ---------------------------------------------------------------- the commands

cmd_list() {
  local items
  items=$(open_tickets)
  [ "$(jq '.Items | length' <<<"$items")" -eq 0 ] && { echo "No open tickets."; return; }
  printf '%-38s %-22s %-6s %-22s %s\n' TICKET CREATED SIDE EMAILED LOGIN-EMAIL
  jq -r '.Items | sort_by(.createdAt.S)[] |
    [.ticketId.S, (.createdAt.S[0:19]), .side.S, ((.emailedAt.S // "-")[0:19]), .loginEmail.S] | @tsv' <<<"$items" \
    | while IFS=$'\t' read -r a b c d e; do printf '%-38s %-22s %-6s %-22s %s\n' "$a" "$b" "$c" "$d" "$e"; done
}

cmd_check() {
  local t user sub email groups side ok=1
  t=$(ticket "$1")
  [ "$(field "$t" ticketStatus)" = OPEN ] || die "ticket $1 is already closed ($(field "$t" outcome))"
  side=$(field "$t" side)
  echo "Ticket $1 · $side · sent $(field "$t" createdAt)"

  # Step 1: the account.
  user=$(account_for "$(field "$t" loginEmail)")
  if [ -z "$user" ]; then
    echo "No account has that login email. Reply to nobody, then: $0 close $1 NO_ACCOUNT"; return
  fi
  sub=$(attr "$user" sub); email=$(attr "$user" email)
  groups=$(aws cognito-idp admin-list-groups-for-user --user-pool-id "$POOL" --username "$sub" --output json \
    | jq -r '[.Groups[].GroupName] | join(",")')
  echo "Account: $sub · groups: ${groups:-none} · login email: $email"
  if ! mfa_on "$sub"; then
    echo "Two-step sign-in is NOT on for this account: point them to Forgot password, then: $0 close $1 NOT_MFA"; return
  fi
  echo "Two-step sign-in is on."

  # Step 2: the details, against the account's own records (reads of personal data: this account's items only).
  local name count member last4 items profile names actual_count phone
  name="$(field "$t" firstName) $(field "$t" lastName)"
  count=$(field "$t" memberCount); member=$(field "$t" memberName); last4=$(field "$t" phoneLast4)
  echo
  row FIELD TICKET ACCOUNT MATCHES
  if [ "$side" = FAMILY ]; then
    [[ ",$groups," == *,Client,* ]] || { echo "  The account isn't a family's (groups: $groups)."; ok=0; }
    items=$(aws dynamodb query --table-name "$TABLE" --key-condition-expression 'PK = :pk' \
      --expression-attribute-values "$(jq -nc --arg p "CLIENT#$sub" '{":pk":{S:$p}}')" --output json)
    profile=$(jq -c '.Items[] | select(.SK.S == "PROFILE")' <<<"$items")
    names=$(jq -r '.Items[] | select(.SK.S | startswith("SKATER#")) | .studentName.S' <<<"$items")
    actual_count=$(grep -c . <<<"$names" || true)
    phone=$(jq -r '.clientPhone.S // ""' <<<"$profile")
    row Name "$name" "$(jq -r '.clientName.S // ""' <<<"$profile")" "$(mark same "$name" "$(jq -r '.clientName.S // ""' <<<"$profile")")"
    row Skater "$member" "$(tr '\n' ',' <<<"$names" | sed 's/,$//')" "$(mark grep -qixF "$member" <<<"$names")"
    row Skaters "$count" "$actual_count" "$(mark [ "$count" = "$actual_count" ])"
  else
    [[ ",$groups," == *,Coach,* ]] || { echo "  The account isn't a coach's (groups: $groups)."; ok=0; }
    profile=$(aws dynamodb get-item --table-name "$TABLE" --output json \
      --key "$(jq -nc --arg p "COACH#$sub" '{PK:{S:$p},SK:{S:"PROFILE"}}')" --projection-expression 'firstName, lastName, phone' \
      | jq -c '.Item // {}')
    items=$(aws dynamodb query --table-name "$TABLE" --output json \
      --key-condition-expression 'PK = :pk AND begins_with(SK, :s)' --projection-expression 'studentName, studentStatus' \
      --expression-attribute-values "$(jq -nc --arg p "COACH#$sub" '{":pk":{S:$p},":s":{S:"STUDENT#"}}')")
    names=$(jq -r '.Items[].studentName.S' <<<"$items")
    local active waiting
    active=$(jq '[.Items[] | select(.studentStatus.S == "ACTIVE")] | length' <<<"$items")
    waiting=$(jq '[.Items[] | select(.studentStatus.S == "PENDING")] | length' <<<"$items")
    phone=$(jq -r '.phone.S // ""' <<<"$profile")
    local acct_name; acct_name="$(jq -r '.firstName.S // ""' <<<"$profile") $(jq -r '.lastName.S // ""' <<<"$profile")"
    row Name "$name" "$acct_name" "$(mark same "$name" "$acct_name")"
    row Student "$member" "$(jq -r '.Items | length' <<<"$items") on file" "$(mark grep -qixF "$member" <<<"$names")"
    # Allow for a waiting one or two (mfa-support.md step 2).
    row Students "$count" "$active active, $waiting waiting" "$(mark between "$count" "$active" $((active + waiting)))"
  fi
  if [ -n "$phone" ]; then
    row "Phone, last 4" "$last4" "${phone: -4}" "$(mark [ "$last4" = "${phone: -4}" ])"
  else
    row "Phone, last 4" "$last4" "(none on file)" "check the others only"
  fi
  set_on_open "$t" 'SET detailsCheckedAt = :t' "$(jq -nc --arg t "$(now)" '{":t":{S:$t}}')"
  echo
  echo "Every row should say yes (a name may differ only in spelling you're sure of). Then:"
  echo "  - all match: $0 emailed $1 (emails $email and starts the 48 hours)"
  echo "  - any wrong: send nothing, then: $0 close $1 DETAILS_DIDNT_MATCH"
  [ "$ok" -eq 1 ] || echo "  The account's side doesn't match the ticket's: treat that as a detail that's wrong."
}

cmd_emailed() {
  local t user email id sent
  need_mail
  t=$(ticket "$1")
  [ "$(field "$t" ticketStatus)" = OPEN ] || die "ticket $1 is already closed"
  [ -n "$(field "$t" detailsCheckedAt)" ] || die "the details haven't been checked yet (run: $0 check $1)"
  sent=$(field "$t" emailedAt)
  [ -z "$sent" ] || die "the login address was already emailed at $sent; the 48 hours run from then"
  # Always the login email from Cognito, never the address typed in the ticket (mfa-support.md step 3).
  user=$(account_for "$(field "$t" loginEmail)")
  [ -n "$user" ] || die "no account has that login email any more"
  email=$(attr "$user" email)
  id=$(send_template support-mfa-confirm "$email" "$(jq -nc --arg id "$1" '{ticketId: $id}')") \
    || die "SES didn't send the email: nothing recorded, so run it again or email by hand (mfa-support.md step 3)"
  set_on_open "$t" 'SET emailedAt = :t, emailedTo = :e, emailedMessageId = :m' \
    "$(jq -nc --arg t "$(now)" --arg e "$email" --arg m "$id" '{":t":{S:$t},":e":{S:$e},":m":{S:$m}}')"
  echo "Emailed $email (SES message $id), from $MAIL_FROM with Reply-To $MAILBOX, at $(now)."
  echo "A reply from $email within 48 hours: $0 turn-off $1. None: $0 close $1 NO_REPLY"
}

cmd_turn_off() {
  local t emailed age user sub email answer
  t=$(ticket "$1")
  [ "$(field "$t" ticketStatus)" = OPEN ] || die "ticket $1 is already closed"
  emailed=$(field "$t" emailedAt)
  [ -n "$emailed" ] || die "the login address hasn't been emailed yet (run: $0 emailed $1)"
  age=$(( $(date -u +%s) - $(jq -n --arg t "$emailed" '$t | fromdateiso8601') ))
  [ "$age" -le $((48 * 3600)) ] || die "the email went $((age / 3600)) hours ago: past 48, so close it NO_REPLY and they send a new ticket"
  user=$(account_for "$(field "$t" loginEmail)")
  [ -n "$user" ] || die "no account has that login email any more"
  sub=$(attr "$user" sub); email=$(attr "$user" email)
  echo "Turn off two-step sign-in for $email ($sub) and sign out every session?"
  echo "Only if the reply came from $email itself and quotes ticket $1."
  read -r -p "Type yes to go ahead: " answer
  [ "$answer" = yes ] || { echo "Nothing changed."; return; }
  aws cognito-idp admin-set-user-mfa-preference --user-pool-id "$POOL" --username "$sub" \
    --software-token-mfa-settings Enabled=false,PreferredMfa=false
  aws cognito-idp admin-user-global-sign-out --user-pool-id "$POOL" --username "$sub"
  if mfa_on "$sub"; then die "Cognito still lists two-step sign-in for $sub: the ticket stays open"; fi

  # Tell them it's off (Batch 37). It's already off, so a failed send still closes the ticket.
  local coach=false site="$FAMILY_SITE" id data
  [ "$(field "$t" side)" = COACH ] && { coach=true; site="$COACH_SITE"; }
  data=$(jq -nc --arg id "$1" --argjson c "$coach" --arg u "$site" '{ticketId: $id, coach: $c, logInUrl: $u}')
  if [ -n "$MAIL_FROM" ] && [ -n "$MAILBOX" ] && id=$(send_template support-mfa-turned-off "$email" "$data"); then
    set_on_open "$t" 'SET turnedOffEmailedAt = :t, turnedOffMessageId = :m' \
      "$(jq -nc --arg t "$(now)" --arg m "$id" '{":t":{S:$t},":m":{S:$m}}')"
    echo "Emailed $email that it's off (SES message $id)."
  else
    echo "WARNING: the turned-off email wasn't sent. Send it by hand from the support mailbox to $email"
    echo "(the text is in mfa-support.md step 4)."
  fi
  close_ticket "$t" TURNED_OFF
}

cmd_close() {
  local t outcome="${2:-}"
  [[ " $OUTCOMES " == *" $outcome "* ]] || die "the outcome is one of: $OUTCOMES"
  [ "$outcome" != TURNED_OFF ] || die "use turn-off, which closes it as TURNED_OFF itself"
  t=$(ticket "$1")
  close_ticket "$t" "$outcome"
}

cmd_archive() { # support-ticket-archive.md steps 2-6
  local work closed n
  work=$(mktemp -d); chmod 700 "$work"; trap 'rm -rf "$work"' RETURN
  closed=$(aws dynamodb query --table-name "$TICKETS" --key-condition-expression 'PK = :pk' \
    --filter-expression 'ticketStatus = :c' \
    --expression-attribute-values '{":pk":{"S":"SUPPORT"},":c":{"S":"CLOSED"}}' --output json)
  n=$(jq '.Items | length' <<<"$closed")
  [ "$n" -gt 0 ] || { echo "No closed tickets to archive."; return; }
  echo "$n closed ticket(s) to archive."
  local item id year key
  while read -r item; do
    id=$(jq -r .ticketId.S <<<"$item"); year=$(jq -r '.closedAt.S[0:4]' <<<"$item"); key="support-tickets/$year/$id.json"
    printf '%s\n' "$item" > "$work/$id.json"
    aws s3api put-object --bucket "$BUCKET" --key "$key" --body "$work/$id.json" --storage-class DEEP_ARCHIVE \
      --server-side-encryption aws:kms --checksum-algorithm SHA256 >/dev/null
    [ "$(aws s3api head-object --bucket "$BUCKET" --key "$key" --query StorageClass --output text)" = DEEP_ARCHIVE ] \
      || die "$key didn't arrive in Deep Archive: stopping before any delete"
    # Deleted only while still closed, so a ticket reopened meanwhile stays.
    if aws dynamodb delete-item --table-name "$TICKETS" --key "$(jq -c '{PK, SK}' <<<"$item")" \
         --condition-expression 'ticketStatus = :c' --expression-attribute-values '{":c":{"S":"CLOSED"}}' 2>/dev/null; then
      echo "archived $id"
    else
      echo "kept $id: it was reopened (its archived copy is overwritten when it closes again)"
    fi
  done < <(jq -c '.Items[]' <<<"$closed")
  echo "Done. The copies on this computer are deleted."
}

cmd_restore() {
  local id="${1:-}" year="${2:-}" key
  [[ "$id" =~ ^[A-Za-z0-9-]+$ && "$year" =~ ^[0-9]{4}$ ]] || die "usage: $0 restore <ticketId> <year it was closed>"
  key="support-tickets/$year/$id.json"
  aws s3api restore-object --bucket "$BUCKET" --key "$key" --restore-request '{"Days":7,"GlacierJobParameters":{"Tier":"Bulk"}}'
  echo "Asked for $key back (up to 48 hours; readable for 7 days). Check with:"
  echo "  $0 restore-status $id $year"
}

cmd_restore_status() {
  local key="support-tickets/${2:-}/${1:-}.json" r
  r=$(aws s3api head-object --bucket "$BUCKET" --key "$key" --query Restore --output text)
  case "$r" in
    *'ongoing-request="false"'*) aws s3 cp "s3://$BUCKET/$key" - ;;
    *) echo "Not ready yet: ${r:-no restore asked for}" ;;
  esac
}

case "${1:-}" in
  list)           cmd_list ;;
  check)          [ -n "${2:-}" ] || die "usage: $0 check <ticketId>"; cmd_check "$2" ;;
  emailed)        [ -n "${2:-}" ] || die "usage: $0 emailed <ticketId>"; cmd_emailed "$2" ;;
  turn-off)       [ -n "${2:-}" ] || die "usage: $0 turn-off <ticketId>"; cmd_turn_off "$2" ;;
  close)          [ -n "${2:-}" ] || die "usage: $0 close <ticketId> <OUTCOME>"; cmd_close "$2" "${3:-}" ;;
  archive)        cmd_archive ;;
  restore)        cmd_restore "${2:-}" "${3:-}" ;;
  restore-status) cmd_restore_status "${2:-}" "${3:-}" ;;
  *) usage ;;
esac
