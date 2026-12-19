#!/bin/zsh -f
set +x
set -eu
unset op_user op_pass
IFS= read -r 'op_user?Openprovider sandbox email: ' </dev/tty
IFS= read -rs 'op_pass?Openprovider sandbox password (hidden): ' </dev/tty
print
if [[ "${1:-}" == "--preview" ]]; then
  builtin printf '%s\n%s\n' "$op_user" "$op_pass" | env -i HOME="$HOME" PATH="$PATH" PORT=3281 \
    DATABASE_URL=postgres://postgres:reservo@127.0.0.1:5432/reservo INLINE_WORKER=false \
    node "${0:A:h}/domain-preview.ts"
elif [[ "${1:-}" == "--rehearse" ]]; then
  builtin printf '%s\n%s\n' "$op_user" "$op_pass" | node "${0:A:h}/register-openprovider.ts"
else
  builtin printf '%s\n%s\n' "$op_user" "$op_pass" | node "${0:A:h}/check-openprovider.ts" "${1:-marcame-teste-$(date +%s)}" --login
fi
