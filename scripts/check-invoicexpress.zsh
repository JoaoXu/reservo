#!/bin/zsh -f
set -eu
set +x
unset ix_input
read -rs 'ix_input?InvoiceXpress API key (hidden): ' </dev/tty
print
print -r -- "$ix_input" | node "${0:A:h}/check-invoicexpress.ts"
