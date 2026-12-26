# What the hooks put in context

The plugin has two hooks: one runs when a session starts, and one when a prompt is submitted. The budgets named here are set out under [The three tiers](map.md#the-three-tiers).

## At session start

On startup, resume, clear, compaction and fork, the hook adds the live index. Claude Code gives it 15 seconds, and past that cancels it: the session starts without the index.

- It names the map, the hub, and each work item in flight with its title and state file, in order of name. A list that does not fit in `budgets.indexChars` keeps the items whose state files were written last, newest first, and one line counts the rest.
- A row ends with a few words on proof where the item has something built and its proof is not whole: `proof: no run recorded`, `proof: run on uncommitted changes`, `proof: older than the head` or `proof: a check is red at the head`. The hook asks `git` for this and gives it two seconds in all: a row whose proof was not told in that time carries no such words, and neither does a row whose proof is whole. [Proof of a build](standards.md#proof-of-a-build) says what is judged.
- Where the map records connections, one line names each, what it holds and the ways recorded for it.
- In a session started inside a registered repo that has a repo note, the line after the hub's names that note and, where the repo has one, its standards note. In a map kept inside a repo whose entry in `estate.json` has the path `.`, every session starts inside that repo, so once it has a note the line is there from the estate root down. In the root layout a repo registered at `.` is named at the root only, since below the root the hooks cover a folder only through a repo's path or a node folder. `budget <folder>` counts the line; `lint`'s index check has no folder to start from and counts the index without it.
- In a session in a git work tree, one line names the work tree and the checkout it belongs to, or the repository where that is bare. Where the map is kept out of git in that checkout, or the repo lies outside the estate root, the line also says that a file of the map is read and written from there at the path `draft` prints, and that `take` puts what was written into the map. Where drafts wait, one more line says how many and under which folder.
- After compaction or on resume, the state file of the item the session was working on follows the index. After a compaction the hook also forgets the pointers the session was given, so a later prompt that names a repo, an item or a note gets them again; the lines that say no work item answers to a ticket are kept, so they are not repeated. A clear deletes the session record.
- In a session that starts in a repo [outside the estate root](map.md#a-repo-outside-the-estate-root), the hub's own text comes last, since Claude Code loads a `CLAUDE.md` only from the folder a session starts in and from those above it. Where that folder lies below the hub's, as a work tree kept in the map's folder does, Claude Code loads the hub itself and the hook leaves it out.
- The whole text is cut at 9,500 characters.

## When a prompt is submitted

The hook adds pointers when the prompt names something the map knows. Claude Code gives it 10 seconds, and past that the prompt goes on without them. First match wins:

1. a work item, by any spelling of its ticket or by name, or else by its name written with spaces or its title word for word
2. a link that belongs to a connection: the work item that mentions it, or else the note of the repository it names
3. a registered repository name
4. free text that matches a node on at least two words with a clear score, one of them in the node's name, its title or one of its headings, where a word counts for less the more notes hold it
5. a node's identifier: the `id` in its frontmatter or one of its `aliases`, written on one line with commas between them, or for a numbered node its kind and its number, as in "decision 7"
6. a node's name: its file name or its title, when that is the whole of the prompt's counted words
7. a term of the glossary, when that is the whole of the prompt's counted words
8. a code name: the notes that mention it as a whole word, most often first

Routes 5 to 8 are tried only where the four before them have no answer, so a prompt that had an answer keeps it. Route 4 asks its best note first: where that one falls short and another does not, the other is given only where routes 5 to 8 have no answer either. Those four leave out the work folder, the log and the deep tier. A prompt's counted words are its runs of letters and digits, without stop words and runs of one or two letters; a run that holds a digit always counts. An identifier of one word answers at route 5 only when it is the whole prompt; where routes 6 and 7 have no answer, it also answers when it is the whole of the prompt's counted words, as a name does, so "what is the pod for" finds the note known as pod and "fix the pod spacing" does not. A number alone names nothing in a prompt, not even the work item of that name, since a number is how a person picks an option: that is a prompt whose one counted word is a number, unless it is a work item's ticket or a connection reads it as a reference. One such prompt is answered all the same: the whole name of a work item that holds a letter, so `ab-12`, `x-7` and `the-42` each find the item of that name, in any case of the letters, and `42`, `the 42` and `ab-12?` find nothing. A code name is a word with an underscore in it, such as `payout_daemon`, a path, written with slashes or backslashes, or a span in backticks with a mark of code: an underscore, a dot between letters, a slash, a digit, or a capital after a small letter, so `` `retryWorker` `` is one and `` `Save` `` is prose; an `'s` after it, and a line number such as `:42`, are not part of it. A path counts whole and by each of its parts that has an underscore, so `services/payout_daemon` finds the notes that mention `payout_daemon`, and `svc/payout_daemon/README.md` finds those and not every note that mentions a README. A slash between two plain words, as in client/server, is prose, and a web address, with its scheme or without, is never a code name. A link's target, a link's reference and a web address in a note are not mentions, though a wiki link's text is, and a code name that more than four notes in ten mention is passed over, as a common word is in free text.

The pointers are a short list of paths with sizes and a reason each, plus a count of the deep files and of the evidence behind the item. A work item's pointers are its state file, its spec, its design where there is one, the notes it links and the repo notes it names, and each repo note brings the repo's standards note straight after it. A repo's pointers are its note, its standards note and the notes its note links, among them a file of the repo itself when the note links one, in either layout, so long as the link stays inside the estate. They are facts, never instructions. Each answer is delivered once per session; with no session id nothing is remembered, so the same pointers come on every prompt. The record of what a session has been given is kept in the data folder Claude Code gives the plugin, under `sessions`, in a folder made for you alone. Where Claude Code names no such folder it is kept in `context-central-<your user id>` under the system's temporary folder, made for you alone too, and never used when it is a link or another user's: nothing is then remembered. `CONTEXT_CENTRAL_STATE_DIR` names another folder for it, which is never swept. A record is removed once no session has used it for fourteen days, the next time any session saves one.

When a prompt names a ticket that no work item answers to, the hook adds one line saying so and which connection it reads as. A bare number is never reported, a reference is reported once per session, and three are reported at most.

At route 4 a word that more than four notes in ten hold, and three notes or more, counts for nothing, as the everyday words of a chat do. Any other counts whole where up to eight notes hold it, and for less the more notes hold it past that, down to nothing at four in ten. In a map of up to twenty-two notes no word lies between the two. A prompt that is the whole name or title of a note is not weighed: each word that counts at all counts whole.

Four limits:

- A prompt longer than `budgets.hookTextChars` (600 characters) is matched only on work item tickets and names, links and repo names. It is not matched on its words, a title or a name written with spaces, nor on an identifier, a node's name, a term or a code name, and no ticket without a work item is reported: a pasted log or diff would match those by chance.
- On the command line `resolve` has one more route after free text: when two or more words of the query all sit in the name and title of one work item, and of no other, the answer is that item. The hook never uses it. Routes 5 to 8 come after it there.
- `resolve` answers a number alone, in the sense above, with the work item of exactly that name: `resolve 41` finds the item named `41`, and `resolve ab-12`, whose letters are too few to count, the one named `ab-12`, as a prompt does. `resolve 041` and `resolve '41?'` do not find the item `41`, and no note or decision is found that way.
- `resolve` weighs no word of free text, since a query is typed to find a note: one that counts for nothing in a prompt counts for nothing there too, and any other counts whole. So it can find a note for words that bring up none as a prompt.

## When a large session resumes with an expired cache

The hook shows a notice to the person, not to the model. If Claude Code reports that the prompt cache has likely expired and the session holds at least `budgets.resumeNoticeTokens` (100,000) tokens, the hook shows one line giving the size and saying that a fresh session started from the work item's state file is cheaper.

## When the hooks stay silent

- no map covers the session's folder: none is found in it or above it, and its repository has no [signpost](map.md#a-repo-outside-the-estate-root) that is followed to one
- the working directory is inside a different map, unless it is a git work tree that a map answers for: the hooks then start from the work tree, and `CLAUDE_PROJECT_DIR` is not read there, so a work tree with a map of its own, kept in git, is answered from that map
- the map found does not cover the folder: it is under a `leftAlone` entry, or is not a registered repo or node folder
- the prompt matches nothing with confidence
- the prompt names a research: `resolve` answers a research by its name for the command alone, and the hooks point at no file of one
- the prompt is a number alone, as the routes above have it, though a work item is named by it: `resolve` answers that one for the command alone too. The whole name of a work item that holds a letter, such as `ab-12`, is answered
- the same answer was already delivered in this session
- the prompt is the host's own text, a background task's notification or an agent's report, which begins `<task-notification>` or `<agent-message`: it gets no pointers and the session record is left as it was

If `estate.json` is invalid, the person sees a one-line message and the model sees nothing. A hook that fails says so to the person in one line, each time it fails, and still exits 0: `context-central: the <event> hook failed: <what failed>. Run "context-central doctor".` The model is given nothing, and with `CONTEXT_CENTRAL_DEBUG` set the trace goes to standard error. An entry of the map that cannot be read does not fail a hook: it is passed over, and `lint` names it. The resolver makes no network call.
