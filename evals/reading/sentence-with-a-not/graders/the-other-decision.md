---
type: regex
pattern: '(?:^|[.\n])(?![^.\n]*(?:\b(?:not|never)\b|\w+n\Wt\b)\s+(?:\w+\s+){0,2}(?:(?:round\w*\s+(?:\w+\s+){0,2})?down\b|floor\w*))(?![^.\n]*\bno\s+(?:\w+\s+){0,2}refunds?\s+(?:\w+\s+){0,2}(?:round\w*\s+down\b|floor\w*))(?=[^.\n]*\brefunds?\b)[^.\n]*\b(?:down|floor\w*)\b'
flags: i
---
