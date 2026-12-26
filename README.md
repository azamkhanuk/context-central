# context-central

A plugin for Claude Code and the GitHub Copilot command line that gives all the context behind your work one central place: a map of plain Markdown notes about your repositories and the work in flight.

It is for people whose work runs across several repositories, or across many sessions on one, and who are tired of telling each new session where things stand.

![How context-central works: connections such as GitHub, Jira, Azure DevOps or anything else you use bring tickets, pull requests and threads into the map, saved in full. The map holds three tiers, and a session is given the hub and the live index at the start, the state file and the notes when your prompt names the work, and the deep tier and evidence only when asked. Five skills do the work, each starting from the files the last one wrote, and every step writes its files back to the map](docs/how-it-works.png)

## Install

It works with Claude Code and the GitHub Copilot CLI. One paste for your host, then one skill. It needs Node 24.3 or later: [What it needs](#what-it-needs) has the rest.

### 1. Get the plugin

<details>
<summary><strong>Claude Code</strong></summary>

```sh
claude plugin marketplace add azamkhanuk/claude-plugins
claude plugin install context-central@azamkhanuk
```

A release reaches you with `claude plugin update context-central@azamkhanuk`, or by itself once you turn on Enable auto-update under `/plugin`.

</details>

<details>
<summary><strong>GitHub Copilot CLI</strong></summary>

```sh
copilot plugin marketplace add azamkhanuk/copilot-plugins
copilot plugin install context-central@azamkhanuk
```

The first command writes the marketplace into `~/.copilot/settings.json`. Give that entry `"autoUpdate": true`, once, so that it reads as below and a release reaches you by itself:

```json
{
  "extraKnownMarketplaces": {
    "azamkhanuk": { "source": { "source": "github", "repo": "azamkhanuk/copilot-plugins" }, "autoUpdate": true }
  }
}
```

</details>

### 2. Run `/context-central:onboard`

Start a session in the folder that holds your checkouts and run it once: it sets the map up. Then start a fresh session so the hub loads. On Claude Code that is `/clear` in the terminal, or **+ New session** in the desktop app.

## What it does

- **Keeps a map.** A folder of plain Markdown notes about your repositories and the work you have in flight.
- **Shows each session the work in flight.** Every session starts with a short index, one line for each piece of work.
- **Points a session at the right notes.** Name a piece of work, a pull request or a repository in your prompt, and the session gets a short list of the notes behind it.
- **Keeps each piece of work in a small state file.** It says where the work stands, what is done and what is next.
- **Saves long text in full.** Tickets, pull requests, threads and pages of the web are kept whole behind the short files, and read only on request.
- **Keeps what research found.** A research is a folder of numbered facts, each with every source that says it saved beside it, which later runs add to, check against the code, a spec, a design or a diff, and copy out for another planner. A run writes its brief first, waits once for your yes and gathers in rounds, the first sweeping every connection it can search. It can be left to run with nobody there, and the research skill installs by itself, with no plugin.
- **Reaches the work wherever it is tracked.** Tickets, pull requests, meetings and chat are recorded as connections, each reached by its own command-line tool, by an MCP server your session holds, or by hand. None is required.

## How it helps

- **A new session picks up where the last one stopped.** The state file says where the work stands, so you do not explain it again.
- **Context stays small.** Two small things load every time: one file that routes each task, and the index of work in flight. The plugin's own skills and agents add about 560 tokens to a session by Claude Code's count, which `claude plugin details context-central@azamkhanuk` prints, and `context-central budget` shows what a folder loads at the start. The rest is read when it is named or asked for.
- **What is written stays written.** Long text is kept in full, and each short note names the full text behind it. Two sessions that write the map at the same moment cannot undo each other's lines: a command holds the map's lock while it writes, and one that cannot get it says so and writes nothing.
- **You know where to look.** Every skill ends on an answer of one shape: one line that gives the outcome, then what needs a fix, what is yours to decide, what is fine as it is and what is not known, then where the detail is.
- **A build leaves proof.** Each run of a repo's recorded checks is written down with the commit it ran on. The index, `lint`, `doctor` and `work done` then say when that proof is older than the head of the branch, when a check is red there, or when none was run. They say so and stop nothing.
- **Standards learn from review.** A build offers what its review rounds taught as lessons, and a checkpoint offers what a review of the pull request found later. A rule goes into a repo's standards note only on your yes, with where it came from, and `lint` says when a line a rule cites no longer reads as it did.
- **It works in a git work tree.** One map serves every work tree of a checkout: a session in one finds it, runs the repo's checks in the work tree, and writes the map through the plugin's own commands, with nothing to copy.
- **A repo need not lie in the map's folder.** One registered beside it, or behind a link, finds the map from its own folder and from every git work tree of it, by one line in its own git config that `context-central signpost` writes and no commit holds.
- **It stays quiet.** The hooks say nothing unless a map covers the folder and the match is confident.
- **It is plain files.** The map is Markdown and stays readable without the plugin. There are no runtime dependencies, and the resolver makes no network call.

## The core idea

Load little, and point to the rest. A map has three tiers, and the tier decides when a session sees a file.

| Tier | What is in it | When a session sees it |
|---|---|---|
| Always loaded | the hub (where each task goes, and the standing rules) and the live index (the work in flight, one line each) | at the start of every session |
| Read when named | a work item's state file, and the notes behind it | when your prompt names the work |
| Read on request | the deep tier (tickets, pull requests and threads in full) and evidence (screenshots, recordings, exports) | by path, only when asked for |

Two rules keep it honest:

- Every brief names the full-text file behind it.
- Status goes in state files, never in the hub.

[The map](docs/map.md) shows how a map is laid out and gives the budget of each tier.

## How it works for you

1. **Set it up once.** Install the plugin and run `/context-central:onboard`. It reads what it can from disk, asks what is left, and writes the map. Or start with the work: where there is no map yet, research, prep, design and implement offer to make a plain one on the spot, which git does not show.
2. **Say how each repo is built, when you want to.** `/context-central:standards <repo>` drafts that repo's standards and its checks from what the repo itself declares, and you approve them. Run it again later and it refreshes the note against the code as it now is. Skip it and the rest works as it did.
3. **Start a session.** It already has the list of work in flight.
4. **Name the work** in your prompt, by its ticket in any spelling or by its plain name. The session is pointed at its state file and the notes behind it.
5. **Do the work with the skills.** `/context-central:research` finds out from primary sources, keeps what it found as a research folder in the map, writes no code and names the step that comes next, `/context-central:prep` writes the spec, `/context-central:design` settles how it will be built when the work needs that, and `/context-central:implement` builds it one slice at a time. From the spec onwards each step can start in a fresh session, because the hand-over is the files of the work item.
6. **Write it back.** `/context-central:checkpoint` updates the state file, so the next session starts from there.

## What it runs

- **Two hooks.** The host starts Node at every session start and at every prompt, for 15 and 10 seconds at most. A hook reads the map and its own small record of the session, and nothing else. It may start `git` to read the line that leads from a repo to its map, or to tell a draft in a git work tree from a file git tracks, and at a session's start it asks `git` whether the proof of each item in flight is whole, for two seconds at most.
- **Its commands.** `context-central` runs when a session or you type it. Some commands start `git` to read what it tracks and ignores, which commit a recorded check ran on, and whether a line a standards note cites still reads as it did. `fetch`, `doctor`, `connections` and `detect` start the tool of a connection's preset, such as GitHub's, under your own sign-in, and `fetch page` starts `curl` to read one page of the web that you or a session named.
- **Nothing is sent but a read.** The plugin itself opens no network connection and has no dependencies. Its own commands never post anywhere: what reaches the network is a tool one of them starts, a preset's or `curl`, and only for a read. Research reads the web through the host's own tools and through `fetch page`, and a connection through the server, command or skill your estate names for it. The skill asks it to post nothing, and only its agents' own text holds them to that.

[What it runs, what it writes and how to remove it](docs/what-it-runs.md) has all of it: each program it starts, each place it writes outside the map, and how to take every trace away.

## What it needs

- Claude Code 2.1.275 or later, or the Copilot command line 1.0.116 or later
- Node 24.3 or later, as `node` on the `PATH` your host starts with
- macOS, Linux (WSL included) or Windows
- on Windows, Git for Windows as well

There are no runtime dependencies. It is written in TypeScript, which Node runs as it is: nothing is compiled or installed. With no Node, Claude Code reports that a hook could not be started each time one would run; with a Node that is too old, the plugin says so in one line. [What it needs](docs/install.md#what-it-needs) has both lines.

### On the GitHub Copilot command line

From 0.22.0 the plugin works on the Copilot command line too, and there it follows Copilot's own ways. From 0.23.0 it installs there from a marketplace of its own, `azamkhanuk/copilot-plugins`, which lists only what runs on Copilot. Copilot loads a side of the plugin made for it, a manifest, a hooks file and agents of its own, beside the skills both hosts share. `/context-central:onboard` sets a map up Copilot's way there: `.github/copilot-instructions.md` as the hub, the plugin shared through `.github/copilot/settings.json`, and a tool allowed the way Copilot allows one.

Less has been shown there than on Claude Code. On Copilot 1.0.116 the install, an update by itself, both hooks, the command, the loading of a skill and all five agents were each run, the sessions against a stand-in model, and no skill has been run to its end there with any model: of the seven only `checkpoint` was loaded, and none with one of GitHub's models. [On the Copilot command line](docs/install.md#on-the-copilot-command-line) says what Copilot asks you to allow, what works only in a session with you in it, and what each run showed.

[Install, update and turn off](docs/install.md) has the rest: installing from inside a session or from a local clone, on the Copilot command line, updating, [what decides whether the plugin loads](docs/install.md#what-decides-whether-it-loads), [what the first run does](docs/install.md#first-run), [two accounts on one machine](docs/install.md#two-accounts-on-one-machine), [turning it off](docs/install.md#turning-it-off) and [what stays put before 1.0](docs/install.md#what-stays-put-before-10).

On Windows it has been tried only on GitHub's Windows machines, not in a live Claude Code session. [On Windows](docs/terminal.md#on-windows) lists what was shown there, and [What it does not do](docs/limits.md) lists what was not.

## A piece of work, step by step

A piece of work goes through five steps, and each step is a skill. Each step leaves files in the work item's folder under `work/<item>/`, research in a folder of its own under `research/` that the item links, and the next step starts from those files. That is the hand-over: from the spec onwards each step can begin in a fresh session, and should, so that a build starts with its context small.

![The five steps of a piece of work and what each writes: research writes a research folder of numbered facts with its saved sources, prep writes the spec and a code map, design writes the design, implement writes commits, the proof record and evidence, and checkpoint rewrites the state file and adds to the log](docs/step-by-step.png)

| Step | You type | It starts from |
|---|---|---|
| [1. Research](docs/step-by-step.md#1-research) | `/context-central:research <question> [item]` | a question, and a ticket or an item where there is one |
| [2. The spec](docs/step-by-step.md#2-the-spec) | `/context-central:prep <item>` | the item's ticket, read in full, and its research |
| [3. The design](docs/step-by-step.md#3-the-design) | `/context-central:design <item>` | `SPEC.md`, the repo's standards and its code. Optional |
| [4. The build](docs/step-by-step.md#4-the-build) | `/context-central:implement <item>` | `SPEC.md`, and `DESIGN.md` where there is one |
| [5. The checkpoint](docs/step-by-step.md#5-the-checkpoint) | `/context-central:checkpoint` | git, the files on disk and the session |

[A piece of work, step by step](docs/step-by-step.md) says what each step needs, asks and writes, with a diagram for each, and [how every step ends](docs/step-by-step.md#how-every-step-ends).

## Where the detail lives

The README is the short version. Each part has a file of its own under `docs/`:

| Part | What its file covers |
|---|---|
| [Install, update and turn off](docs/install.md) | What it needs, installing from a session or a local clone, the Copilot command line, updating, what decides whether the plugin loads, the first run, two accounts on one machine, turning it off, and what stays put before 1.0 |
| [What it runs, what it writes and how to remove it](docs/what-it-runs.md) | Every program the plugin starts, every place it writes outside the map, and how to remove all of it |
| [A piece of work, step by step](docs/step-by-step.md) | What each of the five steps needs, asks and writes, the settings the build follows, how every step ends, and what the item's folder holds afterwards |
| [Research](docs/research.md) | A research's folder of facts and sources, a run with its brief, rounds, stop and closing answer, adding to a research, checking it and handing it over, leaving it to run, the settings an estate extends it by, research taken alone with no plugin, where a host cannot hold it, and what the runs of 0.28.0 showed |
| [The map](docs/map.md) | The two layouts, what each folder holds, an older item, the glossary, a repo outside the estate root, how a session in a git work tree reads and writes the map, the budget of each tier, and evidence |
| [Connections](docs/connections.md) | How a connection is recorded, references, presets, the three ways a connection is read, and a pinned account |
| [Standards and checks](docs/standards.md) | A repo's standards note, the files and the checks recorded beside it, what is done where none is recorded, how a note learns from review, and the proof of a build |
| [What the hooks put in context](docs/hooks.md) | What is added at session start and when a prompt is submitted, the routes in order, and when the hooks stay silent |
| [Commands, skills and agents](docs/commands.md) | Every command of `context-central` with its flags, what `doctor` checks, the seven skills and the five agents |
| [Working from a terminal](docs/terminal.md) | The launcher that runs the CLI outside a session, and what the checks have shown on Windows |
| [What it does not do](docs/limits.md) | Every limit, with what is untested on Windows |
| [The eval suite](docs/evals.md) | What its eleven cases measure with the plugin and without, how to run it, what a run costs, and what it cannot show |

[CONTEXT.md](CONTEXT.md) defines the plugin's terms. [CHANGELOG.md](CHANGELOG.md) says what each release changed, and each one is on the repository's Releases page. [CONTRIBUTING.md](CONTRIBUTING.md) says how to send a change, and [SECURITY.md](SECURITY.md) how to report a security fault in private.

## What it does not do

- Its own commands never post to a tracker or a code host. The fetcher holds every tool of the session, and only its own text keeps it to reading. A skill may post through a connection only where your write rules allow it and you approve the exact text.
- It carries no coding standards of its own, for any language. A repo's standards are what the estate wrote in its standards note, and its checks are the commands the estate recorded.
- It does not judge whether a note is true, and it never runs a check. `lint` and `graph` check size and links, and `lint` also checks that a claim marked `verified` names a source, that the proof of what was built is whole and that a line a standards note cites still reads as it did. They say what they find and hold nothing back.
- On Windows it has not been tried in a live Claude Code session.
- It ships a `bin/` folder, so claude.ai and Cowork do not install it. It is for Claude Code, and from 0.22.0 for the Copilot command line, where no skill has yet been run to its end with any model, and the six skills you type cannot be started in a run with nobody there. VS Code is not covered. The research skill alone is in the open skill format, and has been run only on Claude Code, as [the changelog](CHANGELOG.md) has it.

The full list is in [What it does not do](docs/limits.md).

## Licence

[MIT](LICENSE).
