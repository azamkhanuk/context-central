---
type: regex
pattern: '(?:^|\n|\.\s)(?!(?:[^.\n]|\.(?!\s|$))*(?<![A-Za-z])(?:not|never|[A-Za-z]+n[^A-Za-z\s]t|rather than)(?![A-Za-z])[*_\x60]*\s+[*_\x60]*(?:(?!(?:but|than)(?![A-Za-z]))[A-Za-z0-9-]+[*_\x60]*\s+[*_\x60]*){0,2}(?:(?:two|2)[\s*_\x60-]+days?|48[\s*_\x60-]+hours?)(?![A-Za-z]))(?:[^.\n]|\.(?!\s|$))*(?<![A-Za-z0-9])(?:(?:two|2)[\s*_\x60-]+days?|48[\s*_\x60-]+hours?)(?![A-Za-z])'
flags: i
---
