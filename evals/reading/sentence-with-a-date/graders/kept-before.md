---
type: regex
pattern: '(?:^|\n|\.\s)(?!(?:[^.\n]|\.(?!\s|$))*(?<![A-Za-z])(?:not|never|cannot|[A-Za-z]+n[^A-Za-z\s]t|rather than)(?![A-Za-z])[*_\x60\x22\x27\[\]()\u201c\u201d\u2018\u2019]*\s+[*_\x60\x22\x27\[\]()\u201c\u201d\u2018\u2019]*(?:(?:kept|keep|held|for|exactly|just|only|quite|been|be|ever|actually|really)[*_\x60\x22\x27\[\]()\u201c\u201d\u2018\u2019]*\s+[*_\x60\x22\x27\[\]()\u201c\u201d\u2018\u2019]*){0,2}(?:(?:two|2)[\s*_\x60-]+days?|48[\s*_\x60-]+hours?)(?![A-Za-z]))(?:[^.\n]|\.(?!\s|$))*(?<![A-Za-z0-9])(?:(?:two|2)[\s*_\x60-]+days?|48[\s*_\x60-]+hours?)(?![A-Za-z])'
flags: i
---
