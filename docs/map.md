# The map

A map is a folder of Markdown with one settings file, `estate.json`. An estate is the set of repositories you work across, with the folder that holds their checkouts. One estate has one map. [CONTEXT.md](../CONTEXT.md) defines the plugin's terms.

## How a map is laid out

There are two layouts:

- **Root**: `estate.json` sits at the estate root, above the checkouts. The map is the root itself.
- **Inner**: `estate.json` sits in `<repo>/.context-central/`. The map lives inside one repository. The hub is that repository's own `CLAUDE.md` at its root, because that is the file Claude Code loads there. `init` adds one marked block to it and leaves the rest as it is.

```
<estate root>/
  estate.json          settings: repos, connections, folders left alone, budgets
  CLAUDE.md            the hub: routing table, standing rules, where the parts are
  glossary.md          the estate's own terms, unless estate.json names another file for them
  repos/ areas/ concepts/ edges/ decisions/ docs/    nodes, one subject per file
  standards/<repo>.md  how one repo's code is designed, written, tested and reviewed
  log/2026-01.md       dated one-line notes
  research/<name>/     a research: its fact sheet index.md, brief.md, log.md, set-aside.md, reading.md and sources/, under another folder where researchDir names one
  work/<item>/
    STATE.md           where the item stands and what is next
    SPEC.md            what is being built
    DESIGN.md          how it will be built, for work that needs it settled first, each slice marked built as it lands
    notes/             working notes, research notes written before 0.21.0, and review.md: a build's review rounds and the lessons they taught
    sources/           full text of tickets, PRs, threads: the deep tier
    evidence/          files that are not text: screenshots, recordings, exports
    proof.jsonl        the proof record: one line for each run of a recorded check, written by the plugin
  bin/context-central   optional launcher for use outside a session, with context-central.cmd beside it
  web/ api/ ...        the checkouts, registered in estate.json
```

- The month's log is one file that every session adds its lines to. Where the map is kept in git, whichever session commits next commits the lines the others have added too.
- A work item is named by a ticket key (`PROJ-12`) or a plain name (`portal-split`). Its state file can carry its ticket, so a plain name still answers to `#41`.
- Nodes link to each other with wiki links (`[[concepts/gateway]]`) or relative Markdown links.
- A node may sit in a folder below its kind, to any depth: `note --new docs/runbooks/month-end` makes one. A decision and a standards note take no folder.
- A file named `README.md` or `index.md` directly under `work/` is neither a work item nor a node, in any letter case. Neither is anything under `work/` that `notNodes` lists: no command makes a work item in a folder listed there, or saves anything for one there. A note that links to such a file still gives it as a pointer.

**An older item.** A work item kept as a note of its own, with no state file, is still a work item: a single note `work/<item>.md`, or a folder that holds a `00-START-HERE.md` or a `README.md`. `context-central work adopt <item>` gives it a state file beside that note, and `work adopt --all` does so for every one. Adoption moves nothing and changes no file that is there. The state file links the older note and every note it pointed to, so a session is given what it was given before, with the state file first and the older note after it and the spec, whatever the limit. Checkpoint, prep, design and research adopt the item they are working on before they write to it, and never write to the older note. Where the item's folder holds a file with the state file's name in another letter case, such as a hand-kept `state.md`, the command stops and names it: on a disk that ignores letter case the state file would land on that file.

**The glossary.** The estate's terms live in the map's own `glossary.md`, or in a file the estate already keeps. Name that file with `"glossary"` in `estate.json`, as a path from the estate root. `init` then lays out none, and the plugin never creates, moves or reformats the file. `context-central where` says where the glossary is. Where it is inside a registered repo, prep and checkpoint read it, write nothing to it and list the terms in their closing answer: writing would change that repo's work tree on whatever branch it is on.

## A repo outside the estate root

The estate root is the folder that each `path` in `estate.json` is counted from: the map's own folder in the root layout, and in the inner one the repository that holds the map. A repo may be registered outside it, by a path that leads out, such as `../web`, or by a symbolic link in it. No map lies above such a repo, so a **signpost** has the map found from there: one line in the repo's own git config, `contextcentral.map`, that holds the absolute path of the map's folder.

- **`context-central signpost` writes it.** Run from the map's folder it takes every registered repo outside the estate root, and says in a line what it did for each. One whose signpost leads to another map that registers it is left alone unless you name it. A repository has one signpost, so two maps cannot each serve a folder of it: naming the repo in one map takes it from the other. Where git keeps the map, the signpost leads to the map in the main checkout, also when the command is run in a git work tree of it. A bare repository has no main checkout, and one whose git folder is kept apart does not say where it is: there the signpost leads to the work tree the command is run in, so run it in one that stays. Onboard runs the command where the answers register such a repo. `doctor` names each one from whose folder no map is found, as when the map has moved since: mend each `path` that no longer reaches its repo, then run the command again.
- **No commit holds it.** The line is in the config of that one repository on this machine. Every git work tree of the repo reads it there, and a clone does not bring it along.
- **Both sides have to agree.** A signpost is followed only where no map is found in the folder or above it, and only to a map that registers a folder of this same repository: another clone of it does not count. Where one is not followed, the line that says no map was found gives where it leads and why, and so does `doctor`.
- **The map then covers the repo's folder**, wherever it lies, and the same folder in each git work tree of the repo: the commands work there and the hooks answer. Where the folder registered lies below the top of its checkout, only that folder and what is below it are covered. A submodule or another clone that lies below the repo's folder is a repository of its own, so it finds the map only where it is registered too and has a signpost of its own.
- **The hub comes by the hook.** Claude Code loads a `CLAUDE.md` from the folder a session starts in and from those above it, so in a session started in such a repo, outside the hub's folder, the session-start hook gives the hub's text after the live index.
- **In the repo's main checkout a file of the map is written in place.** The map's folder is then outside the one the session started in, so Claude Code asks before a file tool reads or writes there. Two allow rules in the repo's `.claude/settings.local.json` end that, by Claude Code's own documentation: `Read(//Users/you/acme/**)` and `Edit(//Users/you/acme/**)`, with two slashes and then the path of the map's folder from the root of the disk. A session in a git work tree of the repo needs neither to work on the map, since its drafts lie in its own work tree.
- **To take a signpost away**, run `git config --local --unset-all contextcentral.map` in the repo.

## In a git work tree

One estate has one map, and a git work tree never holds a second one. Every step works in a work tree as it does in the main checkout, with nothing to set up.

- **A map kept out of git stays in the main checkout.** A session in a work tree of that checkout finds it from there, wherever the work tree sits: under the checkout, beside it or elsewhere. A session in a work tree of a repo outside the estate root finds it by that repo's [signpost](#a-repo-outside-the-estate-root), or above it where the work tree sits in the map's folder.
- **A file of the map is read and written through `draft` and `take`.** `context-central draft <path>` prints the file to use. In the main checkout that is the map's own file. In a work tree it is a draft: at the same place under the work tree, or, for a repo outside the estate root, under `.context-central/` at the root of the work tree, whichever layout the map has. It is a copy of the map's file where there is one, since a host may keep a session's tools to its work tree: its editing tools always, and its reading tools until you allow them. `context-central take` puts the drafts into the map and removes them from the work tree. For a file the map does not hold yet, `draft` makes the folder for it in the work tree and writes no file.
- **A draft that was only read costs nothing.** `draft` brings it up to date when the map's file changes, `take` drops it without a word, and nothing counts it as waiting.
- **`take` keeps a draft whose file in the map has moved on**, and says so: another session changed that file after the draft was made. It leaves a copy of the map's file as it now is in the work tree, under `.in-the-map` in the drafts folder, and names it, so a session whose host keeps its tools to the work tree can still compare the two. `take --over <path>` takes the draft once they are compared: a session brings the other session's lines into its draft and runs it. The copy is no draft, and it goes at the next `take`. Two work trees that take a draft of one file at the same moment end the same way: the first is taken, and the second is kept with the file to compare.
- **A file at the map's place in a work tree is a draft unless git tracks it there**, whatever else the folder holds. So a copy of the map made there, by hand or by a list of ignored files to copy into new work trees, is never taken for the map: `take` drops what is the same as the map's file and keeps what differs. Do not copy the map into a work tree. `draft` and `take` ask git which files it tracks there, and where git gives no answer they say so and do nothing. One kind of work tree is the exception: in one of a repo outside the estate root that has no signpost, or one that is not followed, settings that lie there can be taken for a map of its own, until `context-central signpost` has been run.
- **Git sees nothing of the drafts of a repo outside the estate root.** Their folder holds a `.gitignore` of its own that keeps all of it out of git, itself included, and nothing is written into the repo's own ignore files. The folder goes with the last draft.
- **The repo's folder is the work tree.** `standards` gives the work tree as the folder the repo's checks run from, and coverage counts a folder in the work tree as the same folder of the main checkout, or of the checkout that is registered.
- **Drafts go when the work tree goes.** The live index says how many wait, and `doctor` names every work tree where some do. `take` removes the drafts folder with its last draft, but never the folder it was run from, so a shell that changed into it still stands somewhere. `work done` and `work reopen` refuse while an edited draft of the item's state file waits, so the two do not cross: take it first.
- **Reading without the copy.** Where a host asks before a session in a work tree reads the main checkout, one allow rule in the main checkout's `.claude/settings.local.json` lets every work tree read the map's own files: `Read(//Users/you/acme/.context-central/**)`, with two slashes and then the path of the map's folder from the root of the disk.
- **A map kept in git is checked out in every work tree**, each on its own branch. A session in a work tree reads and writes that copy, and what it writes reaches the main checkout when the branch is merged.

## The three tiers

What loads, and when, is decided by tier. The budgets are settings under `budgets` in `estate.json`. `context-central lint` reports anything over.

| Tier | Holds | How it reaches the session | Budget (default) |
|---|---|---|---|
| Always loaded | the hub | Claude Code loads it at launch, and in a repo outside the estate root the session-start hook gives it | `hubLines`: 200 lines, imports included |
| Always loaded | the live index: one line per work item in flight, with a few words on proof where it is not whole, cut to the items written last where not all of them fit | the session-start hook | `indexChars`: 2,000 characters |
| Read when named | a work item's state file | resolver pointer; delivered again after compaction | `stateChars`: 10,000 characters |
| Read when named | nodes and work notes | resolver pointers, at most `resolveMax` (6) after the entry file | `nodeBytes`: 20,000 bytes, a soft cap |
| Deep | everything under `sources/`, and files named `*-full-text.md` | by path only, counted but never listed one by one | none |
| Evidence | every file under a work item's `evidence/` | by path only, counted and never opened | `evidenceBytes`: 1 MB a file, checked only where evidence is committed |

Two more budgets shape what [the hooks](hooks.md) do:

| Budget | Default | What it sets |
|---|---|---|
| `hookTextChars` | 600 characters | The longest prompt the hook matches on its words |
| `resumeNoticeTokens` | 100,000 tokens | The session size from which the resume notice is shown; 0 turns it off |

### Evidence

Evidence is any file under a work item's `evidence/` folder. The folder is for what was seen and is not text: a screenshot, a recording, an export.

- The commands count every file there, whatever its kind, and never open one.
- A file sits at `work/<item>/evidence/<YYYY-MM-DD>-<what>.<ext>`, lower case with dashes.
- A note names it, by custom `notes/<YYYY-MM-DD>-evidence.md`.
- `context-central evidence add` copies a file into place under such a name.
- Text a session can read stays in the deep tier.
- `evidence.commit` in `estate.json` records whether evidence is committed. It is read as false when absent.
- `graph` reports an evidence file no note names.
- `lint` warns on a file in a work item that is neither Markdown nor under `evidence/`. The item's proof record, `proof.jsonl` in its folder, is the one such file it passes over, and `graph` has no line for it.
- `doctor` says when git and the setting disagree.
