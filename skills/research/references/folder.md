# A research's folder

One research is one folder of the map, made by `context-central research new`, and everything a run finds goes into it. It is written to be read by someone who has the folder and nothing else, such as another planner. So:

- Every file is plain Markdown.
- A file links only the research's own files, by a path counted from the file itself, and a full address. With an item it may also link a file of that item's `sources/`.
- No file the run writes names a step of the plugin or a command that starts one. A skill of the estate's own that the start line names is no step. What comes next is said in the closing answer and, with an item, in its state file, never here.
- A fact's words never change once it is written, a number is never used again, and a saved source is never edited: it is kept as it came, whatever it says.

`research new` wrote five files and an empty `sources/`. Each file has its headings already: write under them, and leave the headings and the lines above them as they are. The plugin reads the lines below in the form given here. `context-central research open` counts them and `context-central lint` warns of one it cannot read, so keep each to its form.

## The fact sheet

`index.md` holds what was found, under its five headings:

- `## Questions`: the questions, numbered `Q1` on. Each asks what is so, never what is wanted.
- `## Check again by`: one day, as `<YYYY-MM-DD>`, then why that day. Take it from the `dates:` line of `research open`: the later of the two days it gives where what was found is settled, such as released code, and the nearer where it moves, such as open work.
- `## Not reached`: each thing the questions needed that the run could not reach, one a line: what was wanted, what pointed at it, and how it could be reached, in plain words. A line that says `none` where there is none.
- `## Facts`: the facts that stand, in the order of their numbers.
- `## Sources`: every source a fact names, on the sheet or in the log, and each saved page that none names, once, with its kind.

````
## Questions

- Q1: How many times does the gateway retry a failed call?
- Q2: What limit does the gateway set on calls a minute?

## Check again by

2026-11-29: the limiter is being rebuilt, so what is here may move.

## Not reached

- The notes of the last outage | the second comment on the ticket points at them | connect the place the notes are kept, or paste them

## Facts

- **F7** `verified` The gateway retries a failed call three times.
  - Source: [03-2026-11-22-chat-retries-full-text.md](sources/03-2026-11-22-chat-retries-full-text.md)
  - Source: `api/src/gateway.js:41-58` at `3f2a9c1`
  - Supersedes F3, 2026-11-22: the count was raised from two.
- **F8** `inferred` An export retries the same way, since it calls the gateway.
  - From: F7 and `worker/src/export.js:12` at `9c04e7d`
- **F9** `verified` `disputed` The limit is 100 calls a minute by one source and 60 by the other.
  - Source: [04-2026-11-22-mail-limits-full-text.md](sources/04-2026-11-22-mail-limits-full-text.md): 100
  - Source: [05-2026-11-22-page-example.com-limits-full-text.md](sources/05-2026-11-22-page-example.com-limits-full-text.md): 60
- **F10** `verified` Every client is given the same limit.
  - Source: [01-2026-01-09-PROJ-12-full-text.md](../../work/PROJ-12/sources/01-2026-01-09-PROJ-12-full-text.md)

## Sources

- [02-2026-11-21-pr-88-full-text.md](sources/02-2026-11-21-pr-88-full-text.md): pull-requests
- [03-2026-11-22-chat-retries-full-text.md](sources/03-2026-11-22-chat-retries-full-text.md): chat
- [04-2026-11-22-mail-limits-full-text.md](sources/04-2026-11-22-mail-limits-full-text.md): mail
- [05-2026-11-22-page-example.com-limits-full-text.md](sources/05-2026-11-22-page-example.com-limits-full-text.md): web
- [01-2026-01-09-PROJ-12-full-text.md](../../work/PROJ-12/sources/01-2026-01-09-PROJ-12-full-text.md): tickets
- `api` at `3f2a9c1`: code
- `worker` at `9c04e7d`: code
````

**A fact** is a list item at no indent: `- **F<n>** `, its mark in backticks, then one sentence that says one thing.

- It says the thing itself, and never that a source says it: `Export files are kept for seven days`, with a `Source` line for each source that says so, and not `The thread says that files are kept for a week`. Who said a thing, and where, is what its `Source` lines are for. The one fact that is about a source is what a source says against what holds, as below.
- Its number is the next one: the `facts:` line of `research open` gives it when the round is opened, and each fact written after it takes one more.
- The first mark, `verified`, is earned only where the source itself was read in this run, by the session or by an agent that was handed the source and gives the lines it read: the code at a commit, or the saved text of a ticket, a thread or a page of the web. A search result, a digest, a summary, a recollection, what the web reader returned of a page and a note of the map are leads and not sources: read what they point at, or mark the fact `inferred`.
- Under a fact marked `verified` there is a `- Source:` line for every source that says it, and under one marked `inferred` one `- From:` line, with the facts it was reasoned from, by number, and anything else. A fact that rests on what the web reader returned of a page has `- From: <the address the web reader read>, as the web reader gave it`.
- Two sources that say one thing are one fact with a `Source` line for each, never two facts, however differently they word it: a thread that says a week, a record that says seven days and the code that sets 7 say one thing. The same holds where the question names the sources: what they say is not a fact for each of them.
- Where sources disagree and the run cannot tell which holds, write one fact that says what each holds, with `disputed` in backticks after its mark, a `Source` line for each, and after each a colon and what that source says. A page that could not be saved, or whose saved text does not hold what it is said to give, is no side of such a fact, since it has no `Source` line to give: the fact says what the saved source holds and carries no `disputed`, and what the page is said to give is a fact of its own, about that source, which names that fact's number as the one it goes against, as below. Where neither side has saved text, each is such a fact, and the second names the first's number. Where the run can tell, as where one of them is the thing itself, such as the code that runs, nothing is disputed: one fact says what holds, with every source that says so, and what another source says against it is a fact of its own, about that source. That fact names the source, what it gives and the number of the fact it goes against, as `The page at https://example.com/limits gives the limit as 100 calls a minute, against F7`, with that source under it. Its mark is `verified`, since the source itself was read, or `inferred`, with its `From` line, where the source is a page that could not be saved or whose saved text does not hold it.
- A fact that no longer holds is superseded, never rewritten. The fact that takes its place has the next number and a line under it, `- Supersedes F<n>, <YYYY-MM-DD>: <the reason>`. The older fact leaves the sheet for the log, as below.

**A source under a fact** is one of three things:

- A saved file, as a link, `[<file>](sources/<file>)`. A file the item saved is linked the same way, by its path from the sheet's folder.
- A page on the web that could not be saved, or whose saved text does not hold the fact, by its full address, in the `From` line of a fact marked `inferred` and never in a `Source` line. A page whose saved text holds the fact is its saved file.
- A line of code, as `` `<path>:<line>` at `<short commit>` `` or with a range, `<first>-<last>`, in place of the line. The path is counted from the estate root, which `context-central where` prints, and the commit is the one of that repo the line was read at, which `git -C <the repo's folder> rev-parse --short HEAD` prints. Two places in one file are cited apart, each as its own `<path>:<line>`, and never as one with a comma.

**The list of sources** gives each source once, then a colon and its kind. For what came through a connection the kind is the word that connection `holds`, as `context-central connections --json` gives it. Otherwise it is `web` for a page that `fetch page` saved, and for one named by its address, as `- https://example.com/terms: web`, `paste` for pasted text, `note` for a copy of a note of the map, and `code` for a repo, written as its name and the commit read. `context-central graph` reports a saved source that no file names, so a page whose saved text does not hold the fact has two lines here, its saved file and its address.

Where the `sheet:` line of `research open` says the sheet is past its size, a round that writes the sheet first moves facts to pages by subject, as the round is opened and before any file of the research is drafted. `context-central research split <name> <subject> F1-F9 F14` moves the facts it names, a number or a range each, whole and word for word to the page `facts-<subject>.md` beside the sheet, a subject in small letters, digits and dashes, and lists that page under `## Facts` with the numbers it holds. It ends on the `sheet:` line as it then is: run it again, for the same subject or another, until that line no longer says the sheet is past its size or the sheet holds no fact. A refusal has moved nothing, and says what is in the way. No fact is moved to a page with any other tool. A new page's line ends in its subject: where other words say better what the page holds, write them there by hand, after the numbers and their comma. The numbers are the command's to write, save that a fact which leaves the page for the log, as below, is taken out of them by hand in the same form: `F7 to F12` without F9 is `F7, F8 and F10 to F12`. A page left with no fact loses its line on the sheet and stays in the folder: `graph` names it as an `ORPHAN` from then on, which is no fault, and a later `split` to its subject fills it again.

## The brief

`brief.md` holds what was asked and where the run looked:

- `## Questions`: the same questions as the sheet, with their numbers.
- `## Sources to cover`: each place the run will look, a line each: a connection, a repo, a page.
- `## Depth`: the depth of the run, with its two caps.
- `## Out of scope`: what the person said to leave out, a line each, or `none`.
- `## Start line`: what the run goes with: each connection and how it is reached and searched, each tool of the session that the map does not record, each kind the questions need that nothing reaches, and whether git keeps the folder.

It is written before anything is gathered but the item's own ticket, and `references/run.md` has how.

## The log

`log.md` gets one entry for each round, added at its end when that round's reading is done, before the next round is opened, and never changed afterwards. Two rounds are never written in one go. A round's number is one more than the `rounds:` line of `research open` gives when the round is opened, and 1 where that line says `none`. Its day is the one the `dates:` line gives.

````
## Round 3, 2026-11-22

- Answered: Q1 by F7 and F8
- Open: Q2, which F9 leaves disputed
- New leads: Retry policy review | https://example.com/wiki/retry-policy | 2026-11-02 | it may give the reason for three tries
- Set aside: Release notes 4.1 | they name the gateway only in passing
- Gaps: The notes of the last outage | the second comment on the ticket | connect the place the notes are kept, or paste them
- Stopped: the cap of the depth was reached: 3 rounds

### Superseded

- **F3** `verified` The gateway retries a failed call twice.
  - Source: [02-2026-11-21-pr-88-full-text.md](sources/02-2026-11-21-pr-88-full-text.md)
````

- `Answered` and `Open` name the questions by number, with the facts that answer each. Several are joined by commas, as `Q1 by F7 and F8, Q2 by F9`, and a line with nothing to name says `none`.
- `New leads`, `Set aside` and `Gaps` hold one thing each in the forms above, the parts parted by ` | `. For more than one, the line is written again for each, and a line with none says `none`. A lead is something that may bear on a question and was not read: its title, its address, the date the source gives it, and why it may bear. What is beside the point is set aside with its reason, never dropped, and unread only where it is one of the two kinds of lead that `references/run.md` lets a run set aside so. A gap is what was wanted and could not be reached.
- `Stopped` is written at no indent, in the last round of a run only: the test that stopped the run, as `references/run.md` words it. A check of a research that is there writes an entry of its own form, which `references/checks.md` gives.
- `### Superseded` is there only in a round that superseded a fact. The fact is moved under it from the sheet, or from the page that held it, word for word, with the lines under it.

## The set-aside list

`set-aside.md` holds what was judged beside the point, since a run sorts and never drops: a line each under `## Set aside`, as `- <title> | <its address or its saved file> | <why>`, and in the `Set aside` line of the round. The person moves a line under `## Bring in` to have it read, or back, and a later round keeps to where each line is: no round uses what is still under `## Set aside`, and a line under `## Bring in` that nothing reaches is a gap.

The reason of a thing set aside unread opens with `unread: `, as `unread: its title is about the look of the email`, and that of one which went with its source reads `unread: named only by <that source's title>, which is set aside`. Where a source that is kept names, in a later round, a thing whose reason opens so, the reason is gone: the run moves the line under `## Bring in` itself, changes its reason to `named by <that source's title>`, and writes the thing in that round's `New leads`, so that the next round reads it, or in its `Gaps` where nothing reaches it.

The round that reads the thing of a line under `## Bring in` changes the line, so that no later round takes it for one still to read. A line the run moved there goes back under `## Set aside` where the reading finds the thing beside the point, with what it found as the reason. Otherwise it stays and `read: ` goes before its reason, which then opens `read: named by `, as `read: named by The refund rules`. A line the person moved there stays whatever the reading finds, with the reason `brought in by the person`. A line whose thing could not be reached keeps its reason, whoever moved it, so that a later round may try it again. Every other line stays where it is, and so does one that was brought in and the person moved back.

## The reading

`reading.md` is the judgement of the facts, written for the person. Each run adds one part after the last part headed by a day, which is at its end where the estate sets no template, headed `## <YYYY-MM-DD>` with the day of the run: the questions, as the brief has them, the answer in a few lines, then the four groups of the closing answer in its order, Needs a fix, Yours to decide, Fine as it is and Not known, each a heading `### <group>` with its points under it, or `none`. It holds the points that rest on what was found, what was not reached and each lead left open among them, under Not known, and not the ones about the run itself, such as a link that is missing or a command that refused. A point starts on a line of its own and names the facts it rests on by number, as `(F7, F8)`. Its recommendation, where it has one, is the line under it, as `- **Recommended:** <the answer, and why>`. A fact's sources are not repeated in the reading: its number leads to them.

An estate can lay the reading out its own way. Run `context-central config --get readingTemplate` before a run writes its part: where it exits 1 the estate sets no template, and each part is as above. Where it prints a path, that path is counted from the estate root, which `context-central where` prints: read the template there, and where it lies in the map's folder, at the path `context-central draft` prints for it counted from that folder. `research new` wrote that file as `reading.md`, so the two hold the same text until a run first writes its part.

- **A part** is a `## ` heading and what is under it, to the next `## ` heading or the end of the file. The template's first part is the estate's sample of how a part is laid out, and the text above it is the head of `reading.md`. A template with no `## ` heading is a head alone, and each part is then as above.
- **Where the first part of `reading.md` is headed by no day**, it is the sample: the run writes its own part in its place. Otherwise the run adds its part after the last part headed by a day, so that any part the template shows after its sample stays last, where it stands.
- **Each part** is headed `## <YYYY-MM-DD>` and opens as above, with the questions and the answer, or for a check with what was checked, as `references/checks.md` has it. Where the sample, the template's first part as the template file holds it, has `### ` headings, the four groups are matched to them in the groups' order, each to the first heading left whose words fit it, if one does, so a heading takes one group at most: the points of a matched group go under its heading, in the sample's order, and those of a group no heading fits under the group's own heading, after them, the groups in their order. A heading of the sample with no point under it reads `none`, and a group no heading fits that has no point is left out. A sample with no `### ` heading takes the four groups.
- The points are written as above whatever the template shows, and the closing answer keeps its four groups.
