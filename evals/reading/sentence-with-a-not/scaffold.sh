set -eu
. "$(dirname "$0")/../../acme.sh"

put decisions/0004-round-a-part-refund.md <<'EOF'
# 4: Round a part refund so that it never gives back too much

## Context

A part refund gives back a share of a charge, and a share can leave a fraction of a penny. Rounded half to even, three part refunds of one charge came to a penny more than the shop had paid.

## Decision

billing rounds a part refund down to the whole penny. The last part refund of a charge gives back what is left of it.

## Consequences

The part refunds of a charge never come to more than the charge. One of them can be a penny less than its share.
EOF

put repos/billing.md <<'EOF'
# billing

Invoices and payments. It makes an invoice from an order, works out each line and the total, and takes the payment. How money is rounded is in [rounding](../concepts/rounding.md), what an invoice is made of is in [invoices](../concepts/invoices.md), and what a part refund gives back is in [decision 4](../decisions/0004-round-a-part-refund.md).

## Traps

- Money is held in pence as whole numbers. Only `billing/src/round.js` turns a fraction of a penny into a whole one.
EOF
