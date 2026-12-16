#!/bin/zsh -f
# Stores the InvoiceXpress API key as the first version of an existing, empty
# secret. Run it yourself in a private terminal:
#   zsh -f scripts/store-invoicexpress.zsh
# The key is typed at a hidden prompt and travels only through pipes: never in
# arguments, the environment, a file or the output. It doesn't enable billing.
set -eu
set -o pipefail
set +axv
# Either could make Node log request URLs, which carry the key.
unset ix_key NODE_OPTIONS NODE_DEBUG
export AWS_PAGER=''

aws=/opt/homebrew/bin/aws # CLI v2; a pyenv v1 shim shadows `aws`
region=eu-west-1
secret=reservo/INVOICEXPRESS_API_KEY
# A fixed version ID: if two runs overlap, AWS refuses the second key instead of replacing the first.
version=marcame-invoicexpress-initial-version-v1
sequence=6693998 # receipts
credit_sequence=6694003 # credit notes
zero_tax=1225859

fail() { print -ru2 -- "$1"; exit 1; }

require_empty() {
  local count
  count=$("$aws" secretsmanager list-secret-version-ids --region "$region" --secret-id "$secret" \
    --include-deprecated --query 'length(Versions || `[]`)' --output json) ||
    fail "Could not read the versions of $secret. Check the AWS session and that the secret exists. Nothing stored."
  [[ "$count" == 0 ]] || fail "$secret already has a version. Nothing stored."
}

[[ -x "$aws" ]] || fail "AWS CLI v2 not found at $aws."
# The CLI's optional history keeps request bodies on disk.
[[ "$("$aws" configure get cli_history 2>/dev/null)" != enabled ]] ||
  fail 'Turn off cli_history in the AWS CLI configuration first. It would save the key to disk.'
require_empty

read -rs 'ix_key?InvoiceXpress API key (hidden): ' </dev/tty
print
[[ -n "$ix_key" && "$ix_key" != *[^[:graph:]]* ]] || fail 'The key is empty or contains spaces. Nothing stored.'

result=$(print -rn -- "$ix_key" | node "${0:A:h}/check-invoicexpress.ts") || fail 'Validation failed. Nothing stored.'
result=$'\n'"$result"$'\n'
[[ "$result" == *$'\n'"INVOICEXPRESS_SEQUENCE_ID=$sequence"$'\n'* &&
   "$result" == *$'\n'"INVOICEXPRESS_CREDIT_SEQUENCE_ID=$credit_sequence"$'\n'* &&
   "$result" == *$'\n'"INVOICEXPRESS_ZERO_TAX_ID=$zero_tax"$'\n'* ]] ||
  fail "This key's account does not have receipt series $sequence, credit note series $credit_sequence and tax $zero_tax. Nothing stored."

require_empty
stage=$(print -rn -- "$ix_key" | "$aws" secretsmanager put-secret-value --region "$region" --secret-id "$secret" \
  --client-request-token "$version" --secret-string file:///dev/stdin \
  --query 'VersionStages[0]' --output text 2>/dev/null) ||
  fail 'AWS did not confirm the write. Run this again: it stops if a version was stored.'
unset ix_key
[[ "$stage" == AWSCURRENT ]] || fail 'Stored, but the version is not current. Check the secret in the AWS console.'
print -r -- "Validated and stored in $secret ($region). Billing settings unchanged."
