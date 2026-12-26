---
name: design
description: Settle how a specified work item will be built before any code is written. Writes the modules, their interfaces and how each fails, each choice with its reason and the smaller option, the slices in order, the checks beyond this machine and what is cut if time is short into the item's design file.
argument-hint: <item>
disable-model-invocation: true
allowed-tools: Bash(context-central *)
---

The work item: $ARGUMENTS

Where that line still shows a placeholder, the work item is what the person typed after this skill's name, or their last message. What was typed after the item is what the person says of this design.

Write the design of a work item that has a spec, before its code is written, or revise the design when a build has shown it wrong. The spec says what is built and why. The design says how, in the repos it touches, and in what order. A small item needs none: `/context-central:implement <item>` builds from the spec alone.

The plugin's command is `context-central`. Run it as these steps write it, with nothing in front of it and no test of whether it is there. A shell that answers that `context-central` is not found shows that the host has not put it on the PATH: only after that answer, run the file `bin/context-central` of the plugin's folder with `node` in its place, with the same words after it. The plugin's folder is two folders above this skill's own, which the host names when it loads the skill.

Run `context-central draft <path>...` before a file of the map is read, edited, written or handed to an agent. A path is counted from the map's folder, or is an absolute path the plugin printed. For each it prints the absolute path of the file to use: the map's own, or a draft in the work tree, in a git work tree whose map is in the main checkout or whose repo lies outside the estate root. A draft starts as a copy of the map's file where the map has one. A file is in the work tree only once it has been drafted: where one is not there, draft it before saying that the map lacks it. `context-central take` puts the drafts into the map and removes them from the work tree: run it where a step says so and before a command that reads those files from the map, and after it run `context-central draft` on a file again before it is read or edited. It prints `took <path>` for each draft it took and `kept <path>: <why>` for one it left. A `kept` line that names a file to compare with means the map's file is not the one the draft was made from: read that file where it stands, with no draft of it, bring into the draft what it has and the draft lacks, then run `context-central take --over <path>`. A closing answer names a file by its place in the map, never by a draft's path, and a draft still kept goes under Needs a fix with its reason.

## 1. Load the item

Run `context-central resolve <item> --absolute`. Where it answers `no context map found`, no map covers this folder yet: run `context-central init --plain --dry-run`, show the person the lines it prints and ask once whether to make that plain map. Only a yes makes it: on a yes, run `context-central init --plain` and start this step again. On a no, stop and say that `/context-central:onboard` sets a map up. If either command refuses, stop and say what it said. Otherwise the item exists only when the first line reads `Context for work item <item>:`; any other answer is a near match, so stop and say the item was not found. In a map this step has just made, that is every item: say that `/context-central:prep <item>` makes the item and writes its spec. Read the state file, the `SPEC.md` beside it and the code map note, when the state file names one. With no spec, stop and suggest `/context-central:prep <item>`. When `DESIGN.md` is already there, this is a revision: read it, keep what still holds, change it where it stands, and mark a slice that is already built as built. Where Done in the state file holds lines of the form `Built at <short commit>: <slice>`, a build with no design made them: mark those slices as built in the design, with those commits.

Then see that this checkout holds the item's code, before anything is written. Where "Where it stands" in the state file names a branch the work is on, run `git merge-base --is-ancestor <that branch> HEAD` for each repo it names one for, in the folder the `root` of `context-central standards <repo> --json` gives, or for a repo the map does not register the checkout that holds its code. Go by how it exits:

- **0**: the checkout holds the branch. Go on.
- **1**: it does not, so the code here is not the code the design would meet. `git worktree list`, run in that folder, shows whether the branch is checked out in another. Where the person said to design it in this checkout all the same, as after a merge that left the branch behind, go on. Otherwise, for a repo the session is not in whose branch another folder has, that folder is the repo's folder for this whole design, whatever a later step says of it: go on. In every other case stop. Say which branch the item's work is on, and that the design is started with `/context-central:design <item>` in the folder that has it checked out, or, where none has, in a checkout the person has switched to it. Write nothing, and switch no branch.
- **Anything else**: git knows no branch of that name here. Run `git for-each-ref --format='%(refname:short)' 'refs/remotes/*/<that branch>'`, and hold a name it prints to the same test. Where it prints none, go on, and say under Not known that the branch was not found.

Run `context-central work adopt <item>` before anything is written to the item. It gives an item kept as a note of its own a state file beside that note and leaves the note as it is; for an item that has a state file it changes nothing and says so. Never pass `--all`, and never write to the older note. If the command refuses, write nothing to the item: stop and say what it said. When it adopted the item, say so in step 5.

## 2. Load the standards

Run `context-central config --get repos`, then `context-central standards <repo>` for each repo the work touches. The repos are the ones the code map is headed with. With no code map, ask the person which repos the work touches. Read each standards file, the Design part first, and the map's note of each of those repos, `repos/<repo>.md`, where there is one: it holds the repo's traps. Then run `context-central lint`: a line it prints that starts `WARN standards:` and names one of those repos is copied whole into the closing answer, from `WARN standards:` to its last word, with nothing reworded and nothing left off. Nothing `lint` prints, and nothing it exits with, holds the design back. Where a repo has none recorded, the design rests on the instruction files and on what the code already does, and says so. Where the command answers `no repo "<repo>" in this estate`, read the repos it lists: where one is this repo under another spelling, run the command again with that name. Otherwise the map does not register the repo: the design rests on the same there, and the repo's folder is the checkout that holds its code, which is the one the session is in or else one the person is asked for.

## 3. Read the code the design will meet

Delegate bulk reading to the `context-central:reader` agent. Give it each repo's folder, which is the `root` that `context-central standards <repo> --json` gives: the work tree, where the session is in a git work tree of that repo. For a repo whose branch step 1 found in another folder it is that one, and for a repo the map does not register the folder settled in step 2. Give it the anchors of the code map, which are counted from the repo's root, and the question each one answers. With no code map, its first question is where the modules the spec names live. Read for what is already there to build on: the modules the change meets, their interfaces, how a neighbouring feature of the same shape was built, where its tests sit, and, for each interface whose failures rest on a dependency, that dependency's source at the version the repo pins, or a run of it.

Then, for each repo whose `context-central standards <repo>` printed `- design: <skill>` under `Step skills for repo <repo>:` in step 2, invoke that skill with `design` and the item as its arguments, and write what it returns into the parts of step 4. Where that skill cannot be found or cannot be invoked, say so under Needs a fix and go on without it.

## 4. Write the design

Save `DESIGN.md` beside the spec, headed with each repo, under the name the map registers it by where it does, its commit (`git rev-parse --short HEAD`, run in that repo's folder) and the date, with these seven parts in this order:

- **Shape**: the modules that change and the ones that are new, what each is for, and what may call what.
- **Interfaces**: each new or changed interface as it will be written in its repo, with what it takes, what it returns and how it fails on the failing inputs: the empty, the largest, the repeated and the failing case, and for a call that leaves the process the unreachable, the slow and the refused. A failure that rests on a dependency is written as that dependency's source at the version the repo pins, or a run of it, shows; what neither shows goes under Checks beyond this machine.
- **Choices**: each choice a bullet of its own in bold, with lines nested under it, one label to a line: `- Why:` its reason and the rule in the standards it follows (as the standards file's `path:line`), `- Turned down:` the option turned down, and `- Smaller:` the smaller option weighed, or `none`. A choice that departs from a rule says so and why on its `Why:` line. Where the smaller option is turned down for now, `- Not now: <why>` and `- Revisit when: <trigger>` follow it.
- **Slices**: the order of the build. Each slice is one behaviour through every layer it touches, in the one repo it names, with the test seam of the spec it starts from, the Interfaces headings it builds and the seams it covers. Every test seam of the spec is either started from by a slice, named under the slice that covers it, or named as not covered with the reason. A built slice ends with one line, `Built at <short commit>.`
- **Checks beyond this machine**: what the design assumes and only a system this machine cannot reach can show, each run once by hand before the work is switched on anywhere shared, or `none`.
- **If time is short**: the order in which the work is cut, and what is never cut, or `none`.
- **Anchors**: `path:line`, counted from the root of the repo it names, for each place the build starts from or must not break.

The design names files and lines, which the spec does not, so it carries the commit it was written at. It adds no requirement: something the spec does not ask for goes back to the person as a question, not into the design. Every requirement of the spec lands in at least one slice. A seam with no slice and no reason is a question too.

## 5. Show it

Link the design from "Where the detail lives" in the state file, as `[DESIGN.md](DESIGN.md)`, unless the link is there, and rewrite "Where it stands" and "Next" to say the item is designed and how much of it is built, keeping what a build wrote there about its branch and about a slice left uncommitted. Run `context-central take`. Then close in this shape, where a line in angle brackets is a kind of point, given once for each there is and left out where there is none:

```
<one line saying the item is designed, and how much of it is built>

**Needs a fix**
- <a point where the design could not follow the spec>
  - **Recommended:** <what would fix it, where the run found it>.
- WARN standards: <the rest of the line `lint` printed for one of the repos, word for word to its last word>
  - **Recommended:** `/context-central:standards <repo>`.
- <a draft still kept, with its reason>

**Yours to decide**
- <a point where the design departs from the standards, and why>
  - **Recommended:** <the answer, and why>.
- <a question the spec does not answer>
  - **Recommended:** <the answer, and why>.
- <a repo the map does not register, whose design rests on its own files>
  - **Recommended:** name it under `repos` in the map's `estate.json`, with its `path` where its folder is not the estate root's folder of that name, then `/context-central:standards <repo>`.

**Fine as it is**
- <the slices in their order, in short, with the ones already built>
- <a choice, in short>
- <the adoption, where there was one>

**Not known**
- <a check beyond this machine>
- <a branch the state file names that git does not know, with its repo>

Design: <its path>. Next: <what holds the build back, where something does: first a point where the design could not follow the spec, then a question the spec does not answer; else in a fresh session `/context-central:implement <item>`; or a fresh session alone where every slice is built>.
```

The groups come in that order, and a group with no point is left out. Inside a group what matters most comes first. A point is one thing in one sentence: two things that could be acted on apart are two points. A point's recommendation is the first line under it, never on the point's own line, and a point under Needs a fix has one wherever the run found what would fix it. The parts of one thing go under it after that. A group shows five points at most, each with all its parts. Where it holds more, one more line follows the five: `and <N> more in <file>`, naming the one file that holds all of the rest, or, where no one file does, `and <N> more: <the rest, in short>`. Nothing that asks something of the person goes outside its group, and nothing is said before the first line or after the last. The person approves by starting the build.
