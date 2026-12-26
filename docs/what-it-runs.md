# What it runs, what it writes and how to remove it

Everything the plugin starts on your machine, every place it writes outside the map, and how to take all of it away again. The [README](../README.md#what-it-runs) has the short version.

## What it runs

The plugin is a command, `context-central`, which Node runs as it is. Nothing is compiled, nothing is installed beside it, and it has no dependencies to download.

**The two hooks.** Claude Code starts each as `node <plugin folder>/bin/context-central hook <event>`, with no shell, from `hooks/hooks.json`. The Copilot command line runs the same program through a shell line of its own hooks file, `com.github.copilot/hooks/hooks.json`, `bash` on macOS and Linux and `powershell` on Windows, and there the session start is a new or a resumed session alone. Each line carries the limit below for its event, and no run timed one out.

- At every session start, resume, clear, compaction and fork, with a limit of 15 seconds.
- At every prompt you submit, with a limit of 10 seconds.
- A hook reads the map's settings, its hub, its notes, the session's own record and the git folder of the repository it runs in, and prints a few lines for the session. It writes nothing but that record.
- In a git work tree a hook may start `git` once, to tell a draft in the work tree from a file that git tracks there.
- In a repository whose own git config holds a [signpost](map.md#a-repo-outside-the-estate-root), and where no map lies in the folder or above it, a hook starts `git` to read it, once for the folder the session started in and once more where the session has moved to another folder. In a repository with none it starts nothing for that.
- The session-start hook starts `git` to learn whether the proof of each item in flight is whole: a few short reads in each repo that records a check, for an item with something built. It gives them two seconds in all, and a row whose proof was not told in that time says nothing of it. Where no repo records a check it starts none. A hook starts nothing else.
- Past its limit Claude Code cancels a hook and the session goes on without what it would have added.

**The commands.** A command runs when a session or you type it. [Commands, skills and agents](commands.md) lists them.

- `draft`, `take`, `work done`, `work reopen`, `doctor` and `detect` start `git`, to read what it tracks and ignores, and in a git work tree any command may start it once, to tell a draft from a file git tracks there. In a repository with a signpost, and with no map in the folder or above it, every command that looks for the map starts `git` to read the signpost. `signpost` starts it to write the line into each repo's own git config and to read back what is there, and `doctor` to read it, and in a git work tree of the repository that keeps the map both ask it which checkout is the main one. `proof` starts it twice, for the commit and the branch and for what is uncommitted, and two to four times more where it has to tell which checkout the check ran in: with `--folder`, with `--repo` outside that repo, and in another checkout that lies inside the repo's folder. `lint`, `index`, `budget`, `doctor` and `work done` start it where a repo records a check and an item in flight has something built: to read the head of a branch and to compare a commit with it, and, for a repo with no run, to ask whether it holds a built commit, where a shallow clone keeps the list of its edge, and whether that commit changed a file of the repo's folder. `lint` and `doctor` also start it for each repo that has a standards note, from the repo's folder: once to read the files the note cites, at the commits it names and at the head, and once more, where the repo holds one of those commits, to ask which of them the head's history holds. `init --plain` starts it before it writes, to ask whether git tracks the hub or would show it where the write lands, and whether that place lies in a folder git keeps for itself. `research new` starts it where git tracks the map's settings, to say whether git keeps the research's folder or ignores it, and `research moved` twice for each repo a research cites, to read the cited files at their commits and at the head and to ask which of those commits the head's history holds. None of them commits, pushes or changes a branch.
- `fetch` starts the tool of a connection's preset to read one ticket or one pull request: `gh`, `acli` or `az`. `doctor`, `connections` and `detect` start the same tool to ask which accounts are signed in. Each runs under your own sign-in. Where a connection pins an account that is not the active one, the plugin asks the tool for that account's token and hands it to the tool for that one read: it never prints a token and never saves one.
- `fetch page` starts the machine's own `curl` to read one page of the web: once for each call, and once more for each move it follows within the page's host, three at most. It hands `curl` the address, a limit of thirty seconds and one line that asks the site for Markdown or plain text before HTML, and it keeps your own `curl` settings file out of the read. Nothing in the request names you, your estate or the plugin. It runs only when you or a session types it.
- The plugin itself opens no network connection. What reaches the network is a tool it starts, a preset's or `curl`, and only for a read. Its own commands never post to a tracker or a code host.
- To find the checkout they are in, `init --plain` and the two hooks read `.git` themselves where they can, and start no program for that. The commands and the hooks do the same to learn whether a repository has a signpost, and start `git` only to read the value of one that is there.

**The skills and the agents.** A skill is a set of instructions the session follows, and an agent is a session it starts for one job. What they run is what your session is allowed to run: `context-central`, `git`, and in a build the checks your repo recorded. Research hands a page on the web to the web reader agent, which reads it with the host's own tools for fetching and searching the web and holds nothing else. A page that a fact is to rest on is then saved by the session itself, with `fetch page`. The plugin itself never runs a check: the session runs it and `context-central proof` writes down what it exited with. A skill posts to a tracker or a code host only where your write rules allow it and you approve the exact text.

**The launcher.** `wrapper --write` saves a small script in the map so that the command can be typed in a terminal. It finds the installed plugin through Claude Code's own install record and starts it with Node. [Working from a terminal](terminal.md) has the detail.

**The package.** `scripts/pack.mts` writes the command as a package npm installs from a file, each file of `lib/` with its types taken out by Node's own stripper. Nothing in the plugin starts it: the release workflow does, on GitHub, and attaches the file to the release.

**The eval folder.** `evals/` holds the plugin's eval suite, and it ships with every install, as `test/` and `scripts/` do. Nothing in the plugin starts any of it: no command, hook, skill or agent names it. Its scaffolds are shell scripts that run only when a person runs Claude Code's `claude plugin eval` on the plugin and gives it `--scaffold`. Each is started by `bash` and writes the files of an invented estate into that run's empty workspace with `mkdir`, `dirname` and `cat`. The scaffold of `ready-to-merge` also starts `git` and `chmod`, to make a small repository in that workspace, and the scaffold of `research-with-no-map` starts `rm`, to take the settings file away so that its workspace holds no map. They start nothing else. [The eval suite](evals.md) has the detail.

## What it writes outside the map

The map is where the plugin writes: `.context-central/` inside a repository, or the folders of the root layout. These are the places beyond it.

| Where | What | When |
|---|---|---|
| The hub, `CLAUDE.md` unless the settings name another file, as a map set up on the Copilot command line names `.github/copilot-instructions.md` | The whole file when it is new, or one block at its end between `<!-- context-central:start -->` and `<!-- context-central:end -->` when it is there already | `init`, once |
| `CLAUDE.local.md` and two lines in `.git/info/exclude` | A plain map's hub, and the lines that keep it and `.context-central/` out of git. Made on the Copilot command line, the hub is `.context-central/hub.md`, and one line keeps the map out of git | `init --plain` inside a repository |
| `.gitignore` and `.gitattributes` at the estate root | Only where they are not there yet | `init`, where the answers say the map is kept in git |
| `.claude/settings.json` or `.claude/settings.local.json`, and `.mcp.json` | The marketplace, the enabled plugin and one permission; the allow rules for the read tools onboard used; and the rules and server names you pick from your repos' own settings | Onboard on Claude Code, each only on your yes |
| `.github/copilot/settings.json` or `.github/copilot/settings.local.json`, and `.mcp.json` | The marketplace and the enabled plugin; and the settings and server names you pick from your repos' own | Onboard on the Copilot command line, each only on your yes |
| The git config of a registered repo outside the estate root | One line, `contextcentral.map`, with the absolute path of the map's folder | `signpost`, which onboard runs where the answers register such a repo |
| `<work tree>/.context-central/` | Drafts: files on their way to the map from a git work tree. In one of a repo outside the estate root, a `.gitignore` too that keeps the folder out of git | `draft`, until `take` |
| The plugin's data folder under `~/.claude/plugins/data/`, or on Copilot under `plugin-data` in Copilot's own folder, in its `sessions` folder | One small record a session, of what it has been given | The prompt hook |
| `context-central-<your user id>` under the system's temporary folder | The same record, where Claude Code names no data folder | The prompt hook |
| The folder you name to `research handover` | A copy of one research that stands by itself, written only where that folder is not there or is empty | `research handover` |
| Node's own compile cache under the temporary folder | What Node keeps so that the next start is quicker | Every start |

Three things inside the map are worth knowing too.

- A command that changes the map makes an empty folder, `.context-central.lock`, in the map's own folder for the moment of the write. To take over a lock left by a process that died it makes a second for that moment, `.context-central.lock.break`. A second that was itself left behind is taken over the same way, by a folder with `.break` added to its name once more, and so on. Git never shows an empty folder.
- A write lands in a file named `.context-central.<eight letters>.tmp` beside its place and is moved onto it. One is left behind only where a process was killed in that moment, and it can be deleted.
- A ticket, a pull request, a thread or a page of the web is saved word for word under a work item's `sources/`, or a research's. It may carry names and other personal data, so think before a map that holds them is shared or kept in git.

A session's record is removed once no session has used it for fourteen days, the next time any session saves one. Records of releases before 0.13.0 sit in `context-central` under the temporary folder: nothing reads them now, and they can be deleted.

## How to remove all of it

1. In each git work tree that holds drafts, run `context-central take` while the command is still there, or delete that work tree's `.context-central/` folder.
2. `claude plugin uninstall context-central@azamkhanuk`. By Claude Code's own documentation the plugin's data folder goes with it. The `azamkhanuk` marketplace lists its author's other plugins too, so remove it with `claude plugin marketplace remove azamkhanuk` only where none of them is installed. A copy installed before 0.14.0 is `context-central@context-central`, from the marketplace `context-central`, and goes the same way.
3. Take the entries out of `.claude/settings.json` and `.claude/settings.local.json` in each folder where they were written: `context-central@azamkhanuk` under `enabledPlugins`, `azamkhanuk` under `extraKnownMarketplaces` where no other plugin of it is enabled there, and `Bash(context-central *)` under `permissions.allow`, with anything onboard copied into `.mcp.json` that you no longer want. Settings printed before 0.14.0 name `context-central@context-central` and the marketplace `context-central` instead.
4. Delete the block between the two marks in the hub, or the hub itself where the plugin wrote all of it.
5. For a plain map, take the two lines out of `.git/info/exclude` and delete `CLAUDE.local.md` if nothing else of yours is in it.
6. In each registered repo outside the estate root, run `git config --local --unset-all contextcentral.map`.
7. Delete the folders named `context-central` and `context-central-<your user id>` under the system's temporary folder.
8. Keep the map or delete it. It is plain Markdown and stays readable without the plugin: `.context-central/` inside a repository, or with the root layout the node folders, `estate.json`, `glossary.md` and `bin/` at the estate root.

To turn the plugin off and keep everything, see [Turning it off](install.md#turning-it-off). On the Copilot command line the plugin writes the session record alone, and [On the Copilot command line](install.md#on-the-copilot-command-line) has the commands that remove the copy and the marketplace there.
