set -eu
. "$(dirname "$0")/../../acme.sh"

put decisions/0004-keep-an-export-file.md <<'EOF'
# 4: Keep an export file for a set time

Decided on 2025-11-18.

## Context

An export file holds a shop's orders, and nobody had said how long worker keeps one once the shop is sent its link.

## Decision

worker keeps an export file for two days and then removes it.

## Consequences

A shop that opens its link later than that has to ask for the export again.
EOF

put decisions/0005-keep-an-export-file-longer.md <<'EOF'
# 5: Keep an export file longer

Decided on 2026-01-07.

## Context

Shops that asked for an export at the end of a week found the link dead when they came back to it.

## Decision

worker keeps an export file for seven days and then removes it. This takes the place of [decision 4](0004-keep-an-export-file.md).

## Consequences

The files take more room in the file store, which was judged worth it.
EOF

put concepts/exports.md <<'EOF'
# Exports

A shop asks for an export on a screen in web. api queues a job, and worker builds the file and keeps it for seven days, as [decision 5](../decisions/0005-keep-an-export-file-longer.md) settled. The shop is sent a link when the file is ready.

An export that fails is marked failed, and the shop is told to ask again.

The one format today is CSV.
EOF
