#!/bin/zsh -f
set +x
set -eu
unset op_user op_pass
IFS= read -r 'op_user?Openprovider sandbox email: ' </dev/tty
IFS= read -rs 'op_pass?Openprovider sandbox password (hidden): ' </dev/tty
print
builtin printf '%s\n%s\n' "$op_user" "$op_pass" | node "${0:A:h}/check-openprovider.ts" "${1:-marcame-teste-$(date +%s)}" --login
