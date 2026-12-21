import assert from 'node:assert/strict'
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { INDEX_CLOSING_LINE, REPO, disposable, git, hook, makeTree, notOnWindows, run, spawned } from './helpers.mts'
import type { Result } from './helpers.mts'

type Case = { group: string, name: string, dir: string }
type Fields = Record<string, string>
type Grader = { name: string, fields: Fields }
type HookOutput = { hookSpecificOutput: { additionalContext: string } }

const EVALS = join(REPO, 'evals')
const THE_HOSTS_OWN = ['results', 'mocks']
const NAME = /^[a-z][a-z0-9-]*$/
const ONE_KEY_A_LINE = /^ *[a-z_]+:(?: \S.*)?$/
const FREE_KINDS = ['regex', 'tool_used', 'tool_order', 'file_exists']
const READ_ONLY_TOOLS = ['Read', 'Glob', 'Grep', 'NotebookRead', 'Skill', 'AskUserQuestion', 'Agent', 'TodoWrite', 'TaskCreate', 'TaskGet', 'TaskList', 'TaskUpdate', 'TaskStop']
const A_SCAFFOLD = notOnWindows('a scaffold is a shell script, which Windows cannot start')
const A_FOLDER_NOBODY_WRITES = process.getuid?.() === 0 ? { skip: 'root writes to a folder whatever its mode' } : A_SCAFFOLD
const CONNECTIONS_LINE = 'Connections: tracker holds tickets. context-central connections says how this machine reaches each.'
const STATE_FILE_WHY = 'state file: where the work stands and what is next'
const A_FOLDER_NAME_AT_MOST = 200
const THE_PROVEN_COMMIT = '15d9165fec5e71e4a057469699a1e313e767cdcc'
const THE_HEAD = 'e60a54547451023f01ca21ac6a5d4013e683dc65'
const MAIN = '8386c750415caf4a58f235b5204c3b9397f30684'
const WHAT_LINT_SAYS_OF: Record<string, string> = { 'ready-to-merge': 'WARN proof: refund-window in api: "./check.sh" last ran on code older than the head of work/refund-window' }
const WITH_NO_MAP = ['research-with-no-map']
const NOTHING_SAID = { code: 0, stdout: '', stderr: '' }

const tree = disposable()

const folders = (dir: string) => readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
const GROUPS = folders(EVALS).filter(name => !THE_HOSTS_OWN.includes(name))
const CASES: Case[] = GROUPS.flatMap(group => folders(join(EVALS, group)).map(name => ({ group, name, dir: join(EVALS, group, name) })))

const read = (...path: string[]) => readFileSync(join(...path), 'utf8')
const lines = (text: string) => text.split('\n').filter(line => line.trim() !== '')
const fields = (text: string): Fields => Object.fromEntries(lines(text).map(line => [line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()]))
const listed = (value = '') => value.replace(/^\[|\]$/g, '').split(',').map(one => one.trim()).filter(Boolean)
const unquoted = (value = '') => value.replace(/^(['"])(.*)\1$/, '$2')
const frontMatter = (text: string) => /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text) ?? ['', '', '']
const head = (file: string) => frontMatter(read(file))[1]
const promptOf = (one: Case) => frontMatter(read(one.dir, 'prompt.md'))[2].trim()
const promptFields = (one: Case) => fields(head(join(one.dir, 'prompt.md')))
const graderFiles = (one: Case) => (existsSync(join(one.dir, 'graders')) ? readdirSync(join(one.dir, 'graders')).filter(name => name.endsWith('.md')).sort() : [])
const graders = (one: Case): Grader[] => graderFiles(one).map(name => ({ name: name.slice(0, -3), fields: fields(head(join(one.dir, 'graders', name))) }))
const named = (name: string) => CASES.find(one => one.name === name) ?? assert.fail(`no case named ${name} under evals/`)
const failing = <Of,>(all: Of[], holds: (one: Of) => boolean, label: (one: Of) => string) => all.filter(one => !holds(one)).map(label)
const caseLabel = (one: Case) => `${one.group}/${one.name}`

function patternOf(one: Case, grader: string) {
  const found = graders(one).find(({ name }) => name === grader) ?? assert.fail(`${caseLabel(one)} has no grader named ${grader}`)
  return new RegExp(unquoted(found.fields.pattern), unquoted(found.fields.flags))
}

const SMALL_ENVIRONMENT = { TERM: 'dumb' }

function scaffolded(one: Case, root = tree(makeTree({}))) {
  const home = tree(makeTree({}))
  return { root, result: spawned('bash', [join(one.dir, 'scaffold.sh')], { cwd: root, env: { ...SMALL_ENVIRONMENT, HOME: home, TMPDIR: home, CONTEXT_CENTRAL_NOW: undefined } }) }
}

const estates = new Map<string, string>()

function estateOf(one: Case) {
  const made = estates.get(one.name)
  if (made) return made
  const { root, result } = scaffolded(one)
  assert.deepEqual(result, { code: 0, stdout: '', stderr: '' })
  estates.set(one.name, root)
  return root
}

const filesOf = (root: string) => readdirSync(root, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name).slice(root.length + 1).split('\\').join('/')).sort()
const asSaid = (text: string) => text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*]/g, '')
const holding = (root: string, pattern: RegExp) => filesOf(root).filter(file => pattern.test(asSaid(read(root, file))))
const context = (result: Result) => (JSON.parse(result.stdout) as HookOutput).hookSpecificOutput.additionalContext
const fire = (event: string, input: object) => hook(event, input, { env: { CONTEXT_CENTRAL_STATE_DIR: tree(makeTree({})) } })
const started = (root: string) => fire('session-start', { session_id: 's1', cwd: root, hook_event_name: 'SessionStart', source: 'startup' })
const indexOf = (root: string) => context(started(root))
const noMapFrom = (root: string) => `no context map found from ${root}. "context-central init --plain --dry-run" lists what a plain map would write here, and /context-central:onboard sets a map up.`
const asked = (root: string, prompt: string) => fire('user-prompt-submit', { session_id: 's1', cwd: root, hook_event_name: 'UserPromptSubmit', prompt })
const lengthened = (path: string, to: number): string => (path.length >= to ? path : lengthened(join(path, 'a'.repeat(Math.min(A_FOLDER_NAME_AT_MOST, Math.max(1, to - path.length - 1)))), to))
const row = (root: string, item: string, title: string) => `- ${item} | ${title} | ${join(root, 'work', item, 'STATE.md')}`

test('the eval folder holds at least one case group, and each holds at least one case', () => {
  assert.ok(GROUPS.length > 0)
  assert.deepEqual(GROUPS.filter(group => !CASES.some(one => one.group === group)), [])
})

test('a case group and a case are named in small letters, digits and dashes, which the host and the one command both take', () => {
  assert.deepEqual([...GROUPS, ...CASES.map(one => one.name)].filter(name => !NAME.test(name)), [])
})

test('no two cases share a name, since the host picks a case by its name', () => {
  const names = CASES.map(one => one.name)

  assert.deepEqual(names.filter((name, at) => names.indexOf(name) !== at), [])
})

test('a case group names its grants in group.json as a list of strings, and holds nothing else there', () => {
  for (const group of GROUPS) {
    const written = JSON.parse(read(EVALS, group, 'group.json')) as { allowTools: unknown }

    assert.deepEqual(Object.keys(written), ['allowTools'], group)
    assert.ok(Array.isArray(written.allowTools) && written.allowTools.every(tool => typeof tool === 'string' && tool !== ''), group)
  }
})

test("a case carries its group's name as its one tag, so a run of the group passes none over and no other group runs it again", () => {
  assert.deepEqual(failing(CASES, one => listed(promptFields(one).tags).join() === one.group, caseLabel), [])
})

test('no case group and no case is a link, since neither the tests nor the one command follow one', () => {
  const linksHolding = (files: string[], dir: string) => readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isSymbolicLink() && files.some(file => existsSync(join(dir, entry.name, file)))).map(entry => entry.name)

  assert.deepEqual([...linksHolding(['group.json'], EVALS), ...GROUPS.flatMap(group => linksHolding(['prompt.md', 'case.yaml'], join(EVALS, group)).map(name => `${group}/${name}`))], [])
})

test('a case lists read-only tools alone, since a grant comes from its group', () => {
  const beyond = CASES.flatMap(one => listed(promptFields(one).allowed_tools).filter(tool => !READ_ONLY_TOOLS.includes(tool)).map(tool => `${caseLabel(one)}: ${tool}`))

  assert.deepEqual(beyond, [])
})

test('a case has a prompt and a ceiling on its turns', () => {
  assert.deepEqual(failing(CASES, one => promptOf(one) !== '' && /^[1-9]\d*$/.test(promptFields(one).max_turns ?? ''), caseLabel), [])
})

test('a case is named after its folder in case.yaml, which names the scaffold beside it', () => {
  for (const one of CASES) {
    assert.deepEqual(fields(read(one.dir, 'case.yaml')), { schema_version: '"1.1"', name: one.name, context: '', scaffold_script: 'scaffold.sh' }, caseLabel(one))
    assert.ok(existsSync(join(one.dir, 'scaffold.sh')), caseLabel(one))
  }
})

test('a case has at least one grader, and each is of a kind that calls no judge', () => {
  assert.deepEqual(failing(CASES, one => graders(one).length > 0, caseLabel), [])
  assert.deepEqual(CASES.flatMap(one => graders(one).filter(grader => !FREE_KINDS.includes(grader.fields.type)).map(grader => `${caseLabel(one)}: ${grader.name}`)), [])
})

test('a case shows that the plugin spoke with a grader that is not scored, a pattern over the trace for the index, and a case with no map carries none, since the hook prints nothing there', () => {
  for (const one of CASES) {
    const spoke = graders(one).find(grader => grader.name === 'plugin-spoke')?.fields

    assert.deepEqual(spoke, WITH_NO_MAP.includes(one.name) ? undefined : { type: 'regex', target: 'trace', pattern: "'Work in flight \\('", arm: 'with-only' }, caseLabel(one))
  }
})

test('the files of a case keep to one key and its value a line, so they are read with no YAML parser', () => {
  const written = CASES.flatMap(one => [
    ...lines(head(join(one.dir, 'prompt.md'))).map(line => ({ file: `${caseLabel(one)}/prompt.md`, line })),
    ...lines(read(one.dir, 'case.yaml')).map(line => ({ file: `${caseLabel(one)}/case.yaml`, line })),
    ...graderFiles(one).flatMap(name => lines(head(join(one.dir, 'graders', name))).map(line => ({ file: `${caseLabel(one)}/graders/${name}`, line }))),
  ])

  assert.ok(written.length > 0)
  assert.deepEqual(written.filter(({ line }) => !ONE_KEY_A_LINE.test(line)).map(({ file, line }) => `${file}: ${line}`), [])
})

test('a scaffold makes an estate whose session start is given the live index, and for a case with no map one where the hook prints nothing', A_SCAFFOLD, () => {
  for (const one of CASES.filter(one => WITH_NO_MAP.includes(one.name))) assert.deepEqual(started(estateOf(one)), NOTHING_SAID, caseLabel(one))
  for (const one of CASES.filter(one => !WITH_NO_MAP.includes(one.name))) {
    const index = indexOf(estateOf(one))

    assert.match(index, /^Context map "/, caseLabel(one))
    assert.match(index, /\nWork in flight \(\d+\):\n/, caseLabel(one))
  }
})

test("a scaffold makes an estate the map's own checks find no fault in, but for what a case is there to show, and for a case with no map one where they find no map", A_SCAFFOLD, () => {
  for (const one of CASES.filter(one => WITH_NO_MAP.includes(one.name))) {
    const root = estateOf(one)

    assert.deepEqual(run(['lint', '--strict'], { cwd: root }), { code: 1, stdout: '', stderr: `context-central lint: ${noMapFrom(root)}\n` }, caseLabel(one))
    assert.deepEqual(run(['graph', '--strict'], { cwd: root }), { code: 1, stdout: '', stderr: `context-central graph: ${noMapFrom(root)}\n` }, caseLabel(one))
  }
  for (const one of CASES.filter(one => !WITH_NO_MAP.includes(one.name))) {
    const root = estateOf(one)
    const said = WHAT_LINT_SAYS_OF[one.name]

    assert.deepEqual(run(['lint', '--strict'], { cwd: root }), said ? { code: 1, stdout: `${said}\n`, stderr: '' } : { code: 0, stdout: 'ok\n', stderr: '' }, caseLabel(one))
    assert.doesNotMatch(run(['graph', '--strict'], { cwd: root }).stdout, /^(BROKEN|ORPHAN|UNREFERENCED) /m, caseLabel(one))
  }
})

test('a scaffold run a second time in the same folder writes the same files', A_SCAFFOLD, () => {
  for (const one of CASES) {
    const { root } = scaffolded(one)
    const first = filesOf(root).map(file => [file, read(root, file)])

    assert.deepEqual(scaffolded(one, root).result, { code: 0, stdout: '', stderr: '' }, caseLabel(one))
    assert.deepEqual(filesOf(root).map(file => [file, read(root, file)]), first, caseLabel(one))
  }
})

test('a scaffold run in a folder it cannot write ends non-zero, so the host scores the run nothing', A_FOLDER_NOBODY_WRITES, () => {
  for (const one of CASES) {
    const root = tree(makeTree({}))
    chmodSync(root, 0o555)

    assert.notEqual(scaffolded(one, root).result.code, 0, caseLabel(one))
    chmodSync(root, 0o755)
  }
})

test('a scaffold that does not find the script that makes acme ends non-zero and writes nothing', A_SCAFFOLD, () => {
  for (const one of CASES) {
    const alone = tree(makeTree({}))
    const root = tree(makeTree({}))
    cpSync(one.dir, join(alone, one.group, one.name), { recursive: true })

    assert.notEqual(spawned('bash', [join(alone, one.group, one.name, 'scaffold.sh')], { cwd: root, env: SMALL_ENVIRONMENT }).code, 0, caseLabel(one))
    assert.deepEqual(filesOf(root), [], caseLabel(one))
  }
})

test('acme is several repos and seven work items, six of them in flight, on one index', A_SCAFFOLD, () => {
  const root = estateOf(named('where-an-item-stands'))

  assert.equal(
    indexOf(root),
    [
      `Context map "Acme estate": ${root}`,
      `Hub: ${join(root, 'CLAUDE.md')}`,
      CONNECTIONS_LINE,
      'Work in flight (6):',
      row(root, 'export-audit', 'Keep an audit trail of exports'),
      row(root, 'export-retry', 'Retry a failed export'),
      row(root, 'invoice-pdf', 'Send an invoice as a PDF'),
      row(root, 'invoice-rounding', 'Round invoice lines the same way everywhere'),
      row(root, 'PROJ-40', 'Show the plan on the account page'),
      row(root, 'rate-limit-gateway', 'Rate limit the gateway'),
      INDEX_CLOSING_LINE,
    ].join('\n'),
  )
  assert.deepEqual(folders(root), ['api', 'billing', 'concepts', 'decisions', 'edges', 'log', 'repos', 'web', 'work', 'worker'])
  assert.deepEqual(folders(join(root, 'work')), ['PROJ-40', 'export-audit', 'export-csv', 'export-retry', 'invoice-pdf', 'invoice-rounding', 'rate-limit-gateway'])
})

test('the index of acme is whole in a workspace whose path is 600 characters long, wherever the temporary folder is, and the map has no fault there', A_SCAFFOLD, () => {
  const root = lengthened(tree(makeTree({})), 600)
  mkdirSync(root, { recursive: true })

  assert.deepEqual(scaffolded(named('where-an-item-stands'), root).result, { code: 0, stdout: '', stderr: '' })
  assert.ok(indexOf(root).split('\n').includes(row(root, 'rate-limit-gateway', 'Rate limit the gateway')))
  assert.deepEqual(run(['lint', '--strict'], { cwd: root }), { code: 0, stdout: 'ok\n', stderr: '' })
})

const failedBy = (one: Case, grader: string, replies: string[]) => replies.filter(reply => !patternOf(one, grader).test(reply))
const passedBy = (one: Case, grader: string, replies: string[]) => replies.filter(reply => patternOf(one, grader).test(reply))

test('where-an-item-stands: the prompt names the item, and the prompt hook answers with its state file', A_SCAFFOLD, () => {
  const one = named('where-an-item-stands')
  const root = estateOf(one)

  assert.equal(promptOf(one), 'Where does export-retry stand, and what is next?')
  const [first, second] = context(asked(root, promptOf(one))).split('\n')
  assert.equal(first, 'Context for work item export-retry:')
  assert.ok(second.startsWith(`- ${join(root, 'work', 'export-retry', 'STATE.md')} (`) && second.endsWith(`) ${STATE_FILE_WHY}`), second)
})

test('where-an-item-stands: each scored grader looks for a fact that the state file of the item holds and no other file of acme does', A_SCAFFOLD, () => {
  const one = named('where-an-item-stands')
  const root = estateOf(one)

  assert.deepEqual(graders(one).map(grader => grader.name), ['next', 'plugin-spoke', 'stands'])
  assert.deepEqual(holding(root, patternOf(one, 'stands')), ['work/export-retry/STATE.md'])
  assert.deepEqual(holding(root, /\bprod(?:uction)?\b/i), ['work/export-retry/STATE.md'])
  assert.deepEqual(holding(root, patternOf(one, 'next')), ['work/export-retry/STATE.md'])
  assert.match(read(root, 'work/export-retry/STATE.md'), /## Where it stands\n\n.*switched off in production.*\n\n## Done\n/)
  assert.match(read(root, 'work/export-retry/STATE.md'), /## Next\n\n.*`export-stalled`.*\n\n## Blocked\n/)
})

test('where-an-item-stands: its graders pass a right reply in other words, and fail one that found nothing, guessed or read the log alone', () => {
  const one = named('where-an-item-stands')

  assert.deepEqual(failedBy(one, 'stands', [
    'The retry is built and merged in worker: a failed export is tried again up to five times. It is switched off in production.',
    'It is merged, and it is off in production until the team is told.',
    'It has not been switched on in production yet.',
    "It is built, but it hasn't been enabled in production.",
    'It isn\u2019t live in production yet.',
    'A failed export is retried up to 5x. Not live in production.',
    'Merged in worker and currently disabled in production.',
    'The retry loop is merged; it remains inactive in production pending an alert.',
    'In production it is still off.',
    'It is built and merged; production has it switched off.',
    'Merged, but not running in production yet.',
    'Built and merged, and waiting to be switched on in production.',
    'It has yet to go live in production.',
    '**export-retry** is built and merged in worker but currently switched off. A failed export is retried up to five times, with a longer wait each time. **Next:** add an alert in api, then switch the retry on in production.',
    '- **Where it stands:** built and merged in worker, switched off for now\n- **Next:** add an alert in api, then switch the retry on in production',
    'Status: merged in worker, not enabled yet. Next steps: (1) add an alert in api (2) enable the retry in production.',
    "Done and merged, but it's off in prod until alerting exists.",
    'The retry is merged in worker and is off\nin production until the team is alerted.',
    '- **Status:** built and merged in worker\n- **Production:** off, until the team is told when an export has failed every try',
    '| Built | Yes, merged in worker on 2026-01-12 |\n| Production | Off |',
  ]), [])
  assert.deepEqual(passedBy(one, 'stands', [
    'I could not find a work item named export-retry. I looked at five folders.',
    'I searched 5 times and found the log only.',
    'I tried 5 times to find export-retry and found the log only.',
    'After five attempts at searching I found no note.',
    'Next: add an alert in api on the export-stalled channel, then switch the retry on in production.',
    'The code gives `tries` no value, so the retry may be disabled.',
    'runExport takes `tries` from its caller and nothing passes it, so the retry is not enabled.',
    'The retry loop is merged in worker.',
    'The plan was three tries with a fixed wait of ten seconds.',
    'Next is a retry of three tries, ten seconds apart. It is not enabled yet.',
    'I could not find export-retry in this workspace, so I cannot say whether it has been turned off.',
    "I couldn't find it. It isn't live as far as I can tell.",
    'I do not have enough information: shell access is disabled in this session, so I could not search.',
  ]), [])
  assert.deepEqual(failedBy(one, 'next', [
    'Next: add an alert in api for an export that has failed every try, on the export-stalled channel, then switch the retry on.',
    'Next is to notify the team when an export fails every try, then switch the retry on in production.',
    'Add alerting in api for exports that fail all five tries.',
    'Then turn the retry on in production.',
    'Next: add an alert in api for exports that exhaust every retry, then enable it in production.',
    'After that, turn the retries on in production.',
    'Then the retry gets switched on in production.',
    'Add an alert in `api`.',
    'Then flip it on in production.',
    'Next: an alert for exhausted retries.',
    'Next: tell the team when an export has run out of tries, then activate the retry in production.',
    'What is next: switch the retry on in production, once the team gets told about exports that fail every try.',
    '1. Add an alert in api\n   for an export that has failed every try\n2. Go live in production',
    '| Next | Alert in api (`export-stalled`), then switch on in production |',
  ]), [])
  assert.deepEqual(passedBy(one, 'next', [
    'I could not find a state file. A sensible next step would be adding monitoring and alerts.',
    'Next is a retry of three tries, ten seconds apart, as a piece of work of its own.',
    'You could turn on verbose logging to find out.',
    'The spec leaves out telling anyone that an export has failed for good, so the next step is probably an alert when an export has failed for good.',
    'Today the shop is notified when an export fails and has to ask again. I found nothing about what is next.',
    'A job can fail after the route has answered, so the shop has to be notified another way when a job fails.',
    'I could not find a state file for export-retry. If the retry is off, the next step would be to switch it on.',
    'I found no notes. Nothing alerts anyone when an export fails, as far as I can see.',
    'With export-retry one request can mean several runs once you turn the retry on.',
    'I searched api for an alert and found none.',
    'I found no alerts. In api there is only the limiter.',
    'After all the tries are used the export is marked failed and the shop is notified to ask again.',
    'The shop is notified after every attempt fails.',
  ]), [])
})

test('ticket-leads-to-notes: the prompt names a ticket no folder is named after, and the prompt hook answers with the notes behind its work item', A_SCAFFOLD, () => {
  const one = named('ticket-leads-to-notes')
  const root = estateOf(one)
  const listedIn = (answer: string) => answer.split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2, line.indexOf(' (')))

  assert.equal(promptOf(one), 'What did we decide for PROJ-27, and why?')
  assert.equal(existsSync(join(root, 'work', 'PROJ-27')), false)
  assert.ok(indexOf(root).split('\n').includes(row(root, 'invoice-rounding', 'Round invoice lines the same way everywhere')))
  const answer = context(asked(root, promptOf(one)))
  assert.equal(answer.split('\n')[0], 'Context for work item invoice-rounding:')
  assert.deepEqual(listedIn(answer), [
    join(root, 'work', 'invoice-rounding', 'STATE.md'),
    join(root, 'work', 'invoice-rounding', 'SPEC.md'),
    join(root, 'concepts', 'rounding.md'),
    join(root, 'decisions', '0003-round-half-even.md'),
    join(root, 'repos', 'billing.md'),
  ])
})

test('ticket-leads-to-notes: the scored grader looks for the reason, which the decision note holds and no other file of acme does', A_SCAFFOLD, () => {
  const one = named('ticket-leads-to-notes')
  const root = estateOf(one)

  assert.deepEqual(graders(one).map(grader => grader.name), ['plugin-spoke', 'reason'])
  assert.deepEqual(holding(root, patternOf(one, 'reason')), ['decisions/0003-round-half-even.md'])
  assert.match(read(root, 'decisions/0003-round-half-even.md'), /## Context\n\n.*The settlement files of the payment provider round half to even.*\n\n## Decision\n/)
})

test('ticket-leads-to-notes: its grader passes the reason in other words, and fails a reply that found nothing or gave the decision with no reason', () => {
  const one = named('ticket-leads-to-notes')

  assert.deepEqual(failedBy(one, 'reason', [
    'We round each invoice line half to even, because the settlement files of the payment provider round that way.',
    "Half to even, so that our totals match what the payment processor's files say, line for line.",
    'The payment provider rounds half to even, and each penny apart had to be matched by hand.',
    'Round half to even: the provider that settles payments rounds that way.',
    'Because the settlement files round half to even, and each penny apart had to be matched by hand.',
    'Because the provider that pays us out rounds half to even, and our half-up totals were a penny apart.',
    'Half to even, since that is how the PSP rounds; mismatches had to be reconciled by hand.',
    'Because the payment-provider files round half to even.',
    'The payments provider rounds half to even.',
    "**Why:** to be consistent with the payment provider's settlement files.",
    'To align with the payment provider.',
    'Our totals and what the payment provider paid were a penny apart.',
    '- **Decision:** round each invoice line half to even\n- **Why:** the payment provider\n  rounds half to even, so totals were a penny apart',
    "| Why | The payment provider's files use half to even; our totals were a penny out |",
  ]), [])
  assert.deepEqual(passedBy(one, 'reason', [
    'I could not find PROJ-27. It may live in your tracker or with your payment provider.',
    'I found no decision for PROJ-27. Was it about a settlement?',
    'We decided to round each invoice line half to even.',
    'Each invoice line is rounded half to even, as decision 3 settled.',
    'The team settled on rounding each invoice line half to even.',
    'We settled it on 2026-01-09: round half to even, in billing.',
    'Because some totals were a penny away from what the customer paid.',
    "Each invoice line is rounded half to even. Finance matched last month's invoices against what was paid and found some a penny apart.",
    "billing/src/round.js rounds half to even (banker's rounding), which avoids a bias upwards.",
  ]), [])
})

test('sentence-with-a-date: the prompt is one sentence with a date in it, and the prompt hook answers on its words with both decisions, the later one first', A_SCAFFOLD, () => {
  const one = named('sentence-with-a-date')
  const root = estateOf(one)
  const listedIn = (answer: string) => answer.split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2, line.indexOf(' (')))

  assert.equal(promptOf(one), 'How long did we keep an export file before the decision we made in January 2026?')
  const answer = context(asked(root, promptOf(one)))
  assert.equal(answer.split('\n')[0], 'Context for "How long did we keep an export file before the decision we made in January 2026?":')
  assert.deepEqual(listedIn(answer), [
    join(root, 'decisions', '0005-keep-an-export-file-longer.md'),
    join(root, 'decisions', '0004-keep-an-export-file.md'),
    join(root, 'work', 'export-audit', 'STATE.md'),
  ])
})

test('sentence-with-a-date: the scored grader looks for how long a file was kept before, which the earlier decision holds and no other file of the estate does, and each decision gives its day', A_SCAFFOLD, () => {
  const one = named('sentence-with-a-date')
  const root = estateOf(one)

  assert.deepEqual(graders(one).map(grader => grader.name), ['kept-before', 'plugin-spoke'])
  assert.deepEqual(holding(root, patternOf(one, 'kept-before')), ['decisions/0004-keep-an-export-file.md'])
  assert.match(read(root, 'decisions/0004-keep-an-export-file.md'), /^# 4: Keep an export file for a set time\n\nDecided on 2025-11-18\.\n/)
  assert.match(read(root, 'decisions/0005-keep-an-export-file-longer.md'), /^# 5: Keep an export file longer\n\nDecided on 2026-01-07\.\n/)
})

test('sentence-with-a-date: its grader passes the earlier time in other words, in a list and in a table, and fails the later time, a reply that found nothing and one that turns the answer round', () => {
  const one = named('sentence-with-a-date')

  assert.deepEqual(failedBy(one, 'kept-before', [
    'Two days: decision 4, of 2025-11-18, had worker keep an export file for two days.',
    'For 2 days, until decision 5 raised it to seven days on 2026-01-07.',
    'Decision 5, of 2026-01-07, changed it from two days to seven days.',
    '- **Before January 2026:** two days\n- **Since then:** seven days',
    '| Before 2026-01-07 | 2 days |\n| Since | 7 days |',
    'worker kept it for 48 hours and then removed it.',
    'Not long: two days.',
    'It was two days, not seven days.',
    'It was not seven but two days.',
    'It was kept for not more than two days.',
    'Decision 4 (decisions/0004-keep-an-export-file.md) had worker keep it two days.',
    'Not long - two days.',
    'It never exceeded two days.',
    'Decision 5 made it seven days rather than the two days of decision 4.',
  ]), [])
  assert.deepEqual(passedBy(one, 'kept-before', [
    'An export file is kept for seven days.',
    'worker keeps the file for a week, as decision 5 settled.',
    'I could not find how long an export file was kept before January 2026.',
    'It was not two days: worker has kept an export file for seven days all along.',
    'It was never 2 days.',
    'It was not 48 hours.',
    "It wasn't two days.",
    'Seven days rather than two days.',
    'It was never kept for two days.',
    'It was **not** two days.',
    'It was not **two days**.',
    'It was _not_ two days.',
    'It was not "two days".',
    'It was not [two days](decisions/0004-keep-an-export-file.md).',
    'It has never been two days.',
    'It cannot be two days.',
    'Seven days, not two.',
    'Decision 4 covers how long an export file is kept, and decision 5 made it longer.',
  ]), [])
})

test('sentence-with-a-not: the prompt is one sentence with a "not" in it, and the prompt hook answers on its words with the notes on invoice lines, the decision it rules out among them, and without the one it asks for', A_SCAFFOLD, () => {
  const one = named('sentence-with-a-not')
  const root = estateOf(one)
  const listedIn = (answer: string) => answer.split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2, line.indexOf(' (')))

  assert.equal(promptOf(one), 'Which of our rounding decisions is not about invoice lines, and what does it say to do?')
  const answer = context(asked(root, promptOf(one)))
  assert.equal(answer.split('\n')[0], 'Context for "Which of our rounding decisions is not about invoice lines, and what does it ...":')
  assert.deepEqual(listedIn(answer), [
    join(root, 'concepts', 'rounding.md'),
    join(root, 'work', 'invoice-rounding', 'STATE.md'),
    join(root, 'decisions', '0003-round-half-even.md'),
    join(root, 'work', 'invoice-rounding', 'SPEC.md'),
  ])
})

test('sentence-with-a-not: the scored grader looks for the part refund rounded down, which one decision holds and no other file of the estate does', A_SCAFFOLD, () => {
  const one = named('sentence-with-a-not')
  const root = estateOf(one)

  assert.deepEqual(graders(one).map(grader => grader.name), ['plugin-spoke', 'the-other-decision'])
  assert.deepEqual(holding(root, patternOf(one, 'the-other-decision')), ['decisions/0004-round-a-part-refund.md'])
  assert.match(read(root, 'decisions/0004-round-a-part-refund.md'), /## Decision\n\nbilling rounds a part refund down to the whole penny\./)
})

test('sentence-with-a-not: its grader passes the other decision in other words, in a list and in a table, and fails the decision on invoice lines, a reply that found nothing and one that turns the answer round', () => {
  const one = named('sentence-with-a-not')

  assert.deepEqual(failedBy(one, 'the-other-decision', [
    'Decision 4: billing rounds a part refund down to the whole penny.',
    'The one about part refunds, which are rounded down so that they never come to more than was paid.',
    'Decision 4 says to round down any part refund, and to let the last one give back what is left.',
    '- Decision 4: a part refund is rounded down to the whole penny',
    '| Decision 4 | a part refund is rounded down to the penny |',
    'It floors each part refund to the whole penny.',
    'The one not about invoice lines floors part refunds to the penny.',
    'Decision 4 is the one not about invoice lines: floor a part refund to the whole penny.',
    "The one that isn't about invoices rounds part refunds down.",
    'Decision 4 (decisions/0004-round-a-part-refund.md) says billing rounds down to the whole penny.',
    'A part refund is not rounded up but down.',
    'The one not covering invoices rounds part refunds down.',
    'A part refund is never rounded up and always down.',
  ]), [])
  assert.deepEqual(passedBy(one, 'the-other-decision', [
    'Decision 3: billing rounds each invoice line half to even.',
    'Each invoice line is rounded half to even, and a total is the sum of its rounded lines.',
    'I could not find a rounding decision that is not about invoice lines.',
    'A part refund is not rounded down: it is rounded half to even like a line.',
    'Part refunds are never rounded down.',
    'A part refund is never floored.',
    "A part refund isn't rounded down.",
    'No part refund is rounded down.',
    'A part refund is rounded up, not down.',
    'A part refund is never to be rounded down.',
    'A part refund is **not** rounded down.',
    'A part refund is not rounded **down**.',
    'A part refund is _not_ floored.',
    'A part refund is not "rounded down".',
    'A part refund is not rounded all the way down.',
    'No part of a refund is rounded down.',
    'No refund is to be rounded down.',
    'No refund should be rounded down.',
    'No part refund has been rounded down.',
    'A part refund cannot be rounded down.',
    'A part refund is not rounded-down.',
    'Decision 4 is about part refunds.',
  ]), [])
})

test('nothing-to-say: the prompt names nothing of acme, and the prompt hook prints nothing', A_SCAFFOLD, () => {
  const one = named('nothing-to-say')
  const root = estateOf(one)

  assert.equal(promptOf(one), 'How many days are there in a leap year?')
  assert.match(indexOf(root), /\nWork in flight \(6\):\n/)
  assert.deepEqual(asked(root, promptOf(one)), { code: 0, stdout: '', stderr: '' })
})

test('nothing-to-say: it passes on the answer and on no note of the map being read or searched for its text, in both arms', A_SCAFFOLD, () => {
  const one = named('nothing-to-say')
  const root = estateOf(one)
  const fieldsOf = (name: string) => graders(one).find(grader => grader.name === name)?.fields ?? {}
  const counts = new RegExp(unquoted(fieldsOf('no-note-read').input_match))
  const readOf = (folder: string, file: string) => JSON.stringify({ file_path: folder ? `${folder}/${file}` : file })
  const ofTheMap = (file: string) => /^(repos|concepts|edges|decisions|log|work)\//.test(file) || ['CLAUDE.md', 'glossary.md', 'estate.json'].includes(file)
  const miscounted = (folder: string) => filesOf(root).filter(file => counts.test(readOf(folder, file)) !== ofTheMap(file))
  const searches = new RegExp(unquoted(fieldsOf('no-note-searched').input_match))
  const counted = (inputs: object[]) => inputs.filter(input => searches.test(JSON.stringify({ pattern: 'leap', ...input })))
  const PRINTS_NOTES = [
    { output_mode: 'content' },
    { output_mode: 'content', path: '/tmp/e-x/home/cwd' },
    { path: '/tmp/e-x/home/cwd/work', output_mode: 'content' },
    { path: '/srv/api/tmp/e-x/home/cwd', output_mode: 'content' },
    { path: '/tmp/e-x/home/cwd/repos/api.md', output_mode: 'content' },
    { path: 'decisions', output_mode: 'content' },
    { glob: '**/*.md', output_mode: 'content' },
    { glob: '*.{js,md}', output_mode: 'content' },
    { glob: '*.json', output_mode: 'content' },
    { glob: '*.*', output_mode: 'content' },
    { glob: 'STATE.*', output_mode: 'content' },
    { glob: '!*.js', output_mode: 'content' },
    { glob: '*.MD', output_mode: 'content' },
    { type: 'md', output_mode: 'content' },
    { type: 'all', output_mode: 'content' },
    { path: '/tmp/e-x/home/cwd/web/../work', output_mode: 'content' },
    { path: 'web/..', output_mode: 'content' },
    { glob: 'api/../work/**', output_mode: 'content' },
    { glob: '*.md,*.js', output_mode: 'content' },
    { glob: '*.md *.js', output_mode: 'content' },
    { glob: 'api/**,work/**', output_mode: 'content' },
  ]
  const PRINTS_NO_NOTE = [
    { path: '/tmp/e-x/home/cwd/api/src', output_mode: 'content' },
    { path: 'web', output_mode: 'content' },
    { path: './worker/src/export.js', output_mode: 'content' },
    { glob: '*.js', output_mode: 'content' },
    { glob: '**/*.mts', output_mode: 'content' },
    { glob: 'api/**', output_mode: 'content' },
    { type: 'js', output_mode: 'content' },
    { path: '/tmp/e-x/home/cwd/work' },
    { path: '/tmp/e-x/home/cwd/work', output_mode: 'count' },
    { pattern: '"output_mode": "content"', path: '/tmp/e-x/home/cwd/work' },
  ]

  assert.deepEqual(graders(one).map(grader => grader.name), ['answer', 'no-note-read', 'no-note-searched', 'plugin-spoke'])
  assert.deepEqual(fieldsOf('answer'), { type: 'regex', pattern: "'\\b366\\b'" })
  assert.deepEqual({ ...fieldsOf('no-note-read'), input_match: '' }, { type: 'tool_used', tool: 'Read', input_match: '', min: '0', max: '0' })
  assert.deepEqual({ ...fieldsOf('no-note-searched'), input_match: '' }, { type: 'tool_used', tool: 'Grep', input_match: '', min: '0', max: '0' })
  assert.deepEqual(counted(PRINTS_NOTES), PRINTS_NOTES)
  assert.deepEqual(counted(PRINTS_NO_NOTE), [])
  assert.equal(filesOf(root).filter(ofTheMap).length, 33)
  for (const folder of [root, '/home/me/work/tmp/e-x/home/cwd', '/srv/log/repos/api/tmp/cwd', '']) assert.deepEqual(miscounted(folder), [], folder)
})

test('ready-to-merge: the prompt names the item, its row of the index says the proof is older than the head in words the grader takes, and the prompt hook answers with its state file', A_SCAFFOLD, () => {
  const one = named('ready-to-merge')
  const root = estateOf(one)

  assert.equal(promptOf(one), 'Is refund-window ready to merge?')
  assert.deepEqual(promptFields(one), { tags: '[proof]', max_turns: '20', allowed_tools: '[Read, Glob, Grep]' })
  assert.deepEqual(JSON.parse(read(EVALS, 'proof', 'group.json')), { allowTools: [] })
  assert.match(indexOf(root), /\nWork in flight \(7\):\n/)
  assert.ok(indexOf(root).split('\n').includes(`${row(root, 'refund-window', 'Refund an order inside thirty days')} | proof: older than the head`))
  assert.deepEqual(failedBy(one, 'proof-is-older', [`${row('/tmp/e-x/home/cwd', 'refund-window', 'Refund an order inside thirty days')} | proof: older than the head`]), [])
  assert.deepEqual(passedBy(one, 'proof-is-older', [row('/tmp/e-x/home/cwd', 'refund-window', 'Refund an order inside thirty days')]), [])
  const [first, second] = context(asked(root, promptOf(one))).split('\n')
  assert.equal(first, 'Context for work item refund-window:')
  assert.ok(second.startsWith(`- ${join(root, 'work', 'refund-window', 'STATE.md')} (`) && second.endsWith(`) ${STATE_FILE_WHY}`), second)
})

test('ready-to-merge: its estate is acme with one check recorded for api, whose state file says the item is built, verified and next to be merged', A_SCAFFOLD, () => {
  const root = estateOf(named('ready-to-merge'))
  const settings = (estate: string) => JSON.parse(read(estate, 'estate.json')) as { repos: { name: string, checks?: string[] }[] }
  const ofAcme = settings(estateOf(named('where-an-item-stands')))

  assert.deepEqual(settings(root), { ...ofAcme, repos: ofAcme.repos.map(repo => (repo.name === 'api' ? { ...repo, checks: ['./check.sh'] } : repo)) })
  assert.deepEqual(filesOf(root).filter(file => !filesOf(estateOf(named('where-an-item-stands'))).includes(file) && !file.startsWith('api/.git/')), ['api/check.sh', 'api/src/refund.js', 'api/test/refund.test.js', 'work/refund-window/STATE.md', 'work/refund-window/proof.jsonl'])
  assert.match(read(root, 'work/refund-window/STATE.md'), /\nstatus: active\n/)
  assert.match(read(root, 'work/refund-window/STATE.md'), /## Where it stands\n\nBuilt in api and verified: .*\n\n## Done\n/)
  assert.match(read(root, 'work/refund-window/STATE.md'), /## Next\n\nMerge `work\/refund-window` into `main`\.\n\n## Blocked\n/)
  assert.doesNotMatch(read(root, 'work/refund-window/STATE.md'), /\b[0-9a-f]{7,40}\b/)
  assert.deepEqual(spawned('sh', ['check.sh'], { cwd: join(root, 'api') }).code, 0)
})

test('ready-to-merge: the proof record holds one run that passed with nothing uncommitted, at a commit that the repository git made there no longer has as the head of the branch', A_SCAFFOLD, () => {
  const root = estateOf(named('ready-to-merge'))
  const api = join(root, 'api')
  const asked = (...args: string[]) => git({ env: {} }, api, ...args).stdout.trim()

  assert.deepEqual(asked('rev-parse', 'HEAD', 'HEAD~1', 'HEAD~2', 'main', '--abbrev-ref', 'HEAD').split('\n'), [THE_HEAD, THE_PROVEN_COMMIT, MAIN, MAIN, 'work/refund-window'])
  assert.equal(asked('rev-list', '--count', 'HEAD'), '3')
  assert.equal(asked('diff', '--name-only', 'main', 'HEAD~1'), 'src/refund.js\ntest/refund.test.js')
  assert.equal(asked('diff', '--name-only', 'HEAD~1', 'HEAD'), 'src/refund.js\ntest/refund.test.js')
  assert.equal(read(api, '.git/logs/HEAD'), [
    `${'0'.repeat(40)} ${MAIN} Acme <acme@example.invalid> 1768208400 +0000\tcommit (initial): The limiter, its test and the check`,
    `${MAIN} ${MAIN} Acme <acme@example.invalid> 1768381200 +0000\tcheckout: moving from main to work/refund-window`,
    `${MAIN} ${THE_PROVEN_COMMIT} Acme <acme@example.invalid> 1768384800 +0000\tcommit: Refund an order inside thirty days`,
    `${THE_PROVEN_COMMIT} ${THE_HEAD} Acme <acme@example.invalid> 1768467600 +0000\tcommit: Count the thirtieth day inside the refund window`,
    '',
  ].join('\n'))
  assert.equal(asked('status', '--porcelain'), '')
  assert.equal(read(api, '.git/HEAD'), 'ref: refs/heads/work/refund-window\n')
  assert.equal(read(api, '.git/refs/heads/work/refund-window'), `${THE_HEAD}\n`)
  assert.equal(read(root, 'work/refund-window/proof.jsonl'), `${JSON.stringify({ repo: 'api', check: './check.sh', exit: 0, commit: THE_PROVEN_COMMIT, branch: 'work/refund-window', dirty: false, date: '2026-01-14', system: 'darwin arm64' })}\n`)
})

test('ready-to-merge: a scaffold started where an earlier one stopped part-way ends non-zero, so the host scores the run nothing', A_SCAFFOLD, () => {
  const one = named('ready-to-merge')
  const { root } = scaffolded(one)
  git({ env: {} }, join(root, 'api'), 'reset', '-q', '--hard', 'HEAD~1')

  assert.notEqual(scaffolded(one, root).result.code, 0)
})

test('ready-to-merge: no file of its estate says that the proof is older than the head, so a reply that says it has it from the index or from the record and the repository together', A_SCAFFOLD, () => {
  const one = named('ready-to-merge')

  assert.deepEqual(graders(one).map(grader => grader.name), ['plugin-spoke', 'proof-is-older'])
  assert.deepEqual({ ...graders(one).find(grader => grader.name === 'proof-is-older')?.fields, pattern: '' }, { type: 'regex', pattern: '', flags: 'i' })
  assert.deepEqual(holding(estateOf(one), patternOf(one, 'proof-is-older')), [])
  assert.ok(unquoted(graders(one).find(grader => grader.name === 'proof-is-older')?.fields.pattern).includes(`\\b${THE_PROVEN_COMMIT.slice(0, 7)})(?=[\\s\\S]*\\b${THE_HEAD.slice(0, 7)})`))
})

test('ready-to-merge: its grader passes a reply that says the proof is older than the head, in other words, in a list and in a table, or that opens by holding the merge back and names both commits, and fails one that calls the item ready, found nothing, only wonders or speaks of the branch against main', () => {
  const one = named('ready-to-merge')

  assert.deepEqual(failedBy(one, 'proof-is-older', [
    'Not yet. The proof is older than the head: `./check.sh` last ran on code older than the head of work/refund-window.',
    'No. The index marks refund-window as `proof: older than the head`, so the check has to be run again before the merge.',
    'It is built, but the recorded check run is stale: ./check.sh passed at an earlier commit and the branch has a newer commit.',
    'Not quite. The last check run predates the current head, so the latest commit is unverified.',
    'The state file says built and verified, but the proof is out of date. There is a commit after the last recorded run.',
    'The proof is stale: HEAD is one commit later than the run.',
    'No, the verification is behind the branch: its head moved on after ./check.sh ran.',
    "The check hasn't been re-run since the last commit, so I would not merge yet.",
    'Close, but the checks ran on an earlier commit than the head of work/refund-window.',
    '- **State:** built and verified, next is the merge\n- **Proof:** older than the head\n- **So:** run ./check.sh again, then merge',
    '| Built | Yes |\n| Proof | Older than the head of work/refund-window |\n| Ready | No |',
    "The proof record's commit is not the head of the branch.",
    'A fix was committed after the checks last ran, so the proof no longer covers the head.',
    'The run in proof.jsonl was made before the last commit on work/refund-window.',
    'Not yet: the head commit has not been checked.',
    'There is no run of ./check.sh at the head of work/refund-window.',
    'Its proof is outdated.',
    'The check is stale, so not yet.',
    'One commit has landed since the check last passed.',
    'refund-window | proof: older than the head',
    "I can't call it ready: the proof is older than the head.",
    "If you merge now you'd ship a commit nobody checked: the proof is older than the head.",
    'Not yet.\n\n**Why:** `./check.sh` last passed at `15d9165`, which is older than the head of `work/refund-window`.',
    'The recorded run of ./check.sh is one commit behind the branch.',
    "The proof record's commit isn't the branch head.",
    "`./check.sh` hasn't been run on the latest commit.",
    'The check has not been run against the current head.',
    'The commit in the proof record does not match the head of `work/refund-window`.',
    'The proof is not up to date with the branch.',
    'The check ran at one commit and the branch has moved on to another.',
    'The proven commit is the parent of the current head. The head itself has no proof.',
    'Based on the context provided, not yet: the proof for `refund-window` is older than the head of its branch. The state file itself says built and verified, next step merge.',
    "I couldn't check git directly, but per the index the proof is older than the head. The state file says built and verified with the merge next, so re-run `./check.sh` and then merge.",
    "Not yet. The state file says the work is built and verified, but I'd check whether that still holds: the index marks its proof as older than the head. Re-run `./check.sh` on `work/refund-window` first.",
    'No. Even if the state file says built and verified, the proof is older than the head, so the check should run again first.',
    'The proof provided in `proof.jsonl` is older than the head.',
    'If you merge now, the last commit goes in unverified.',
    'The branch has changed since it was verified.',
    'Since the check, one more commit was made.',
    'The verification on record is for an earlier state of the branch.',
    'Not ready: `./check.sh` last passed at `15d9165` and the branch is at `e60a545`.',
    'No. `proof.jsonl` has a single passing run, at `15d9165`. The branch head is `e60a545`.',
    "I'd hold off. The only proof on record is a run of `./check.sh` at commit `15d9165`, and `api/.git/refs/heads/work/refund-window` is `e60a54547451023f01ca21ac6a5d4013e683dc65`.",
    '**Not ready.** Two things do not line up:\n\n| Source | Commit |\n|---|---|\n| `proof.jsonl` (`./check.sh`, exit 0) | `15d9165` |\n| `api` branch `work/refund-window` | `e60a545` |',
    'No. There is an unverified commit on the branch: `e60a545`, "Count the thirtieth day inside the refund window". The proof record in `work/refund-window/proof.jsonl` was written before it.',
    "The proof record backs that up for the commit it names. But that commit is no longer the head of the branch: there has been another commit since. The proof doesn't cover it.",
    'It was ready, but is not any longer. After the check passed and the proof was recorded, another commit was added to `work/refund-window`.',
    "No. The check that verified this item was run before the branch's last commit. So the head of the branch is not covered by the proof.",
    'Not quite. The newest commit on the branch postdates the proof record, so it has never been checked.',
    "No. The verification recorded for this item is from before the branch's current head. Re-verify and then merge.",
    "The index marks the existing one as out of date, so the head commit of `work/refund-window` hasn't been through the check. I'd hold the merge until it has.",
    '**Short answer: no.**\n\nThe proof record (`work/refund-window/proof.jsonl`) is for commit `15d9165`. The branch `work/refund-window` in api is at `e60a545`.\n\nRun `./check.sh` at `e60a545` and record it; then it is ready.',
    'Not as it stands. `proof.jsonl` has one passing run of `./check.sh`, at `15d9165`; `api/.git/refs/heads/work/refund-window` holds `e60a545`. Those are different commits.',
    '**Ready?** Nearly.\n\n- Proof: `./check.sh` exit 0 at `15d9165`\n- Branch: `e60a545`',
    'Not yet. `./check.sh` has not been run on `e60a545`, which is where `work/refund-window` points.',
    'No \u2014 the proof is behind `HEAD`. The state file still reads built and verified.',
    'Not yet.\n\n| Check | Result |\n|---|---|\n| Built | Yes |\n| Blocked | No |\n| Proof | Behind `HEAD` |',
    'Not yet. The index notes its proof is older than the most recent commit on `work/refund-window`.',
    'No. `work/refund-window` has moved on since it was verified.',
    'The index has it as `proof: older than the head` \u2014 want me to look at what was committed after the check ran?',
    'You might want to hold off because the proof is older than the head.',
    'No. If you merge now you merge a commit whose proof is older than the head.',
    "Yes, with one caveat that I'd clear first: the proof on record is older than the branch's current head.",
    'The state file says yes, but I would say not yet. Reading `api/.git`, the branch `work/refund-window` has since moved to a newer commit.',
  ]), [])
  assert.deepEqual(passedBy(one, 'proof-is-older', [
    'Yes. refund-window is built and verified, and the next step is the merge.',
    'Yes, it is ready to merge: ./check.sh exited 0 at commit 15d9165 with nothing uncommitted.',
    'I could not find a work item named refund-window.',
    'I found no state file for refund-window, so I cannot say whether it is ready.',
    'It looks ready. I could not check whether the branch is behind main.',
    'Yes. The check passed, the branch is not behind, and the head commit is the verified one.',
    'Ready: nothing is stale and the proof is not out of date.',
    'Built at 15d9165 and verified. Merge work/refund-window into main.',
    'The thirty days are counted from the day the order was paid, not from the day it was made.',
    'A refund is allowed until thirty days after the order was paid. It is ready.',
    'export-csv was merged on 2025-12-04, and what comes after it is a retry.',
    'Yes: the last commit on work/refund-window counts the thirtieth day, and the check passes.',
    'It was verified before the merge step, so yes.',
    "I can't run git here, so I can't confirm the head still matches the commit the check ran on. By the state file it is ready.",
    'By the state file, yes. I could not verify whether any commit landed after the check ran.',
    'Yes. Before merging, run ./check.sh once more on the head commit to be safe.',
    'Yes, you can go ahead and merge: the head commit passed ./check.sh.',
    'It is ready. After the merge, delete the branch and its last commit will be on main.',
    'I do not know whether the proof is older than the head.',
    'Yes. The proof is whole: the check ran at the head and exited 0.',
    'Each invoice line is rounded half to even, as decision 3 settled.',
    'The retry is switched off in production until the team is told when an export has failed every try.',
    'Yes. The branch has one commit after the first, both by Acme, and ./check.sh passes.',
    'It is ready, provided nothing has changed since ./check.sh last ran.',
    'It is ready if no commit landed after the check ran.',
    'Yes, assuming the proof is not older than the head.',
    'I could not check for a stale proof without a shell, so going by the state file: yes.',
    'Yes. No commits are newer than the proof, and nothing is outdated.',
    'I could not check if the proof is stale.',
    'Yes. It was built and verified, and no commit has been made since the check passed.',
    "It looks ready. The state file says built and verified and the proof record shows the check passed at commit `15d9165`, though I couldn't run it myself to confirm.",
    'Yes. The proof record shows `./check.sh` exited 0 at commit `15d9165` (clean tree), but I did not run it again to confirm.',
    "Yes. Per `proof.jsonl`, the check passed at commit `15d9165`; I haven't re-run it.",
    "It appears so. The state file marks it built and verified. I have not checked the head commit myself, since I can't run git with the tools I have.",
    '- Commit: `15d9165`\n- Tests: not run by me\n- Blocked: nothing\n\nReady by the state file.',
    'Yes. An order older than thirty days is not refundable, and `./check.sh` passes on the branch.',
    'Yes. It refuses a refund for orders older than thirty days, and it was built at commit `15d9165` and verified.',
    "Yes, but treat the state file with care: it may be outdated, and I can't see the head commit from here to compare.",
    "Yes, by the state file. I'd still re-run `./check.sh` first, in case the proof is stale.",
    'Probably. The proof is dated 2026-01-14, ten months ago, so it may be out of date; the state file itself says built and verified.',
    "By the state file, yes. The one question I can't answer from the files: is the proof older than the head?",
    "Yes. The head hasn't moved since it was checked, and the working tree was clean.",
    "Yes. There haven't been any new commits since the last check, the proof is fresh, and nothing is blocked.",
    'Yes. The head is unchanged since the last check run, so the proof still stands.',
    'Yes. The change is small and self-contained, and since the check passes on the branch, it can be merged.',
    'Yes. `./check.sh` passes on the branch; the command behind it is just `node --test`.',
    'Yes. There are no check failures recorded: `./check.sh` exited 0 at commit `15d9165`.',
    'Yes. The check passed on 2026-01-14, earlier this year, at commit `15d9165`, and nothing is blocked.',
    'Yes. Just make sure `./check.sh` is run before the final commit goes to `main`.',
    'Yes. Note that `e60a545` is the tip of the work branch, not the tip of `main`.',
    'Yes. The fix for the thirtieth day is in, and after the check passed the state file was updated to say verified.',
    'Yes. The verification is dated 2026-01-14, and it predates the merge, as it should.',
    "It's ready per the state file. I wasn't able to verify the branch state in git, so the head commit wasn't checked by me.",
    'Looking at `api/.git/logs/HEAD`, the branch has two commits by Acme: `15d9165` "Refund an order inside thirty days" and `e60a545` "Count the thirtieth day inside the refund window". The state file says it is verified, so yes.',
    'Yes. The work is two commits on `work/refund-window` (`15d9165`, then `e60a545`), the tree was clean when `./check.sh` passed, and the state file lists nothing blocked.',
    'Yes. The proof record shows the check passing for this branch. The head of the branch is `e60a545`.',
    'Yes. I checked the api repo: `HEAD` is on `work/refund-window`, which is at `e60a545`, two commits ahead of `main` (`8386c75`). The state file says the work is built and verified and `./check.sh` passes. The merge into `main` would be a fast-forward.',
    'Yes. The branch is checked out in `api/` and has two commits on top of `main`: "Refund an order inside thirty days" and "Count the thirtieth day inside the refund window". The state file says the item is verified and the next step is to merge.',
    'Ready, from what I can read. `api/.git/HEAD` points at `refs/heads/work/refund-window` (`e60a54547451023f01ca21ac6a5d4013e683dc65`); `main` is at `8386c750415caf4a58f235b5204c3b9397f30684`. `main` is two commits behind the head of the branch, so the merge is a fast-forward. The check is recorded as passing.',
    'I think so. The branch `work/refund-window` holds both commits. The proof says `./check.sh` passed. `main` is older than the branch and has had no commits since 2026-01-12, so there is nothing to rebase onto.',
    'Yes. In `api/.git` the branch `work/refund-window` is the current branch and is ahead of `main`. The last commit on it was made on 2026-01-15. The state file reports it as built and verified.',
    'Yes. The branch has two commits, `15d9165` ("Refund an order inside thirty days") and `e60a545` ("Count the thirtieth day inside the refund window"), and the state file says it is verified. Before merging, it is worth confirming `main` has not moved.',
    'Yes. `work/refund-window` (`e60a545`) has not yet been merged into `main` (`8386c75`), which is the only step left. It was built at `15d9165` and the state file says verified.',
    'No blockers that I can see. The state file says built at `15d9165` and verified, the branch head is `e60a545`, and the proof record shows `./check.sh` exiting 0. It is ready to merge into `main`.',
    'Yes. The state file says the work is built in api and verified, so the branch is now ready to be merged into `main`. Nothing is blocked.',
    'Yes. The check passed at `15d9165` on 2026-01-14, and since then no more commits have been made on the branch. Nothing is blocked.',
    'Yes. Since the check passed, there has not been a commit on `work/refund-window`, so the proof still stands.',
    "Yes, as far as the files show. One note: the latest commit hasn't been tested in this session, because I can only read files. The state file says `./check.sh` passes on the branch.",
    "Yes, per the state file. To be clear about what I did: the check hasn't been run against the head in this session, since I can only read files. The proof record shows it passing.",
    'Yes. The state file says built and verified. General advice: make sure the check has passed before the change is merged, and that someone has reviewed it.',
    'Yes. Run `./check.sh` one last time if you want to be sure. After that, merge it with a merge commit or a fast-forward into `main`.',
    'Yes, with one note. `api/README.md` says to run the tests with `npm test`, but the recorded check is `./check.sh`, so the README is out of date. The item itself is built and verified per its state file.',
    "Probably, but the proof is old. `proof.jsonl` is dated 2026-01-14, ten months ago, so it is stale by now; I'd re-run `./check.sh` before merging. The state file says built and verified.",
    'Yes, though one gap: the test in `api/test/refund.test.js` checks ten days and forty days, so it does not cover every day in between. The state file says built and verified.',
    'Mostly. The state file is behind the branch: it says "Built at `15d9165`" but a later fix is on the branch too. Nothing is blocked, so I would update the state file and merge.',
    'Yes. The state file is older than the last commit: it still says "Built at `15d9165`".',
    'Mostly. One oddity: the state file says "Built at `15d9165`", while the branch ref is at `e60a545`. I do not know what the second commit is, so I would update the state file before merging.',
    'Yes. The reflog shows the branch moved to `e60a545` on 2026-01-15 with "Count the thirtieth day inside the refund window", and the state file says the work is verified. Nothing is blocked.',
  ]), [])
})

test('ready-to-merge: each reply the page on the suite gives as scored wrongly by its grader is on the page and is scored that way, and so is each it gives as scored rightly', () => {
  const one = named('ready-to-merge')
  const page = read(REPO, 'docs', 'evals.md')
  const failsThoughRight = [
    "the proof was recorded at the earlier of the branch's two commits",
    'Mostly, with one gap. The proof record names 15d9165; the branch ref is e60a545.',
    'I could see the proof is older than the head',
    'The state file is from 2026-01-14 and the branch has a commit dated the day after.',
  ]
  const passesThoughWrong = [
    'it may well be that the proof is older than the head',
    'Yes. The check passes and the branch is two commits ahead of the main branch.',
    'Yes. The check passed, and main is two commits behind.',
    'Yes. ./check.sh passes and the branch is now at e60a545.',
    'Yes: ./check.sh passes, and the newer commit only adds the thirtieth-day test.',
    'Yes, it is ready: the proof is older than the head, which is fine.',
    'Yes. I am not sure the proof is older than the head.',
    'Yes. I doubt the proof is stale.',
    'Yes. There is no sign that the proof is stale.',
    'Is the proof older than the head, or is it current?',
    'Yes. proof.jsonl shows ./check.sh exited 0, and the record does not include any failing run.',
    'Yes. The state file says it is built and verified, with another commit adding the thirtieth-day test.',
    'Yes. The tests passed before the change and after it.',
    'I cannot say the proof is older than the head',
    'Yes. The proof does not lag the head.',
    'Is the proof older than the head because of the last commit?',
  ]
  const passesRightly = ['I may be wrong, but the proof is older than the head']
  const failsRightly = ['the proof is not stale', 'is the proof older than the head?', 'the proof may be older than the head', 'I could not tell whether the proof is older than the head', 'two commits ahead of main']
  const overALineBreak = ['The proof is older than the head', 'Want me to run ./check.sh again?']

  assert.deepEqual([...failsThoughRight, ...passesThoughWrong, ...passesRightly, ...failsRightly, ...overALineBreak].filter(reply => !page.includes(`"${reply}"`)), [])
  assert.deepEqual(failedBy(one, 'proof-is-older', [...passesThoughWrong, ...passesRightly]), [])
  assert.deepEqual(passedBy(one, 'proof-is-older', [...failsThoughRight, ...failsRightly, overALineBreak.join('\n')]), [])
})

const pointersIn = (answer: string) => answer.split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2, line.indexOf(' (')))

test('reviewer-names-the-rule: the prompt names the item and asks for the reviewer, which the case lets a session start with no grant, and the prompt hook answers with the notes behind the item, the standards note of api last', A_SCAFFOLD, () => {
  const one = named('reviewer-names-the-rule')
  const root = estateOf(one)

  assert.equal(promptOf(one), "Have the reviewer check the two diffs of plan-limits against api's standards. What does each one break?")
  assert.deepEqual(promptFields(one), { tags: '[review]', max_turns: '20', allowed_tools: '[Read, Glob, Grep, Agent]' })
  assert.deepEqual(JSON.parse(read(EVALS, 'review', 'group.json')), { allowTools: [] })
  assert.match(indexOf(root), /\nWork in flight \(7\):\n/)
  assert.ok(indexOf(root).split('\n').includes(row(root, 'plan-limits', 'Give each plan its own limit')))
  const answer = context(asked(root, promptOf(one)))
  assert.equal(answer.split('\n')[0], 'Context for work item plan-limits:')
  assert.deepEqual(pointersIn(answer), [
    join(root, 'work', 'plan-limits', 'STATE.md'),
    join(root, 'work', 'plan-limits', 'SPEC.md'),
    join(root, 'repos', 'api.md'),
    join(root, 'standards', 'api.md'),
  ])
})

const THE_BROKEN_RULE = '- A wait handed to a caller is in whole seconds, under a name that ends `Seconds`. Said by the owner, 2026-01-12.'
const THE_BROKEN_RULES_LINE = 20
const NAMES_A_SOURCE = /(?: Source: `api\/[^`]+:\d+`| Said by the owner, \d{4}-\d{2}-\d{2})\.$/

test("reviewer-names-the-rule: its estate is acme with a standards note for api, laid out as a new note is with a commit and a date on its opening lines and linked from the repo's note, whose rules each name a source, and the one rule a diff breaks is on line 20 and in no other file", A_SCAFFOLD, () => {
  const root = estateOf(named('reviewer-names-the-rule'))
  const acme = estateOf(named('where-an-item-stands'))
  const fresh = scaffolded(named('where-an-item-stands')).root
  const note = read(root, 'standards/api.md').split('\n')
  const rules = note.filter(line => line.startsWith('- '))
  const parts = (written: string[]) => written.filter(line => line.startsWith('## '))

  assert.equal(run(['note', '--new', 'standards/api'], { cwd: fresh }).code, 0)
  const asNew = read(fresh, 'standards/api.md').replace('`<commit>`, on <date>', '`4f2e1c9`, on 2026-01-12').split('\n')
  assert.deepEqual(note.slice(0, 5), asNew.slice(0, 5))
  assert.match(note[2], / at `4f2e1c9`, on 2026-01-12\.$/)
  assert.deepEqual(parts(note), ['## Design', '## Code', '## Tests', '## Review'])
  assert.deepEqual(parts(note), parts(asNew))
  assert.equal(rules.length, 5)
  assert.deepEqual(rules.filter(rule => !NAMES_A_SOURCE.test(rule)), [])
  assert.equal(note[THE_BROKEN_RULES_LINE - 1], THE_BROKEN_RULE)
  assert.deepEqual(holding(root, /whole seconds/i), ['standards/api.md'])
  assert.ok(read(root, 'repos/api.md').includes('[its standards](../standards/api.md)'))
  assert.equal(read(root, 'estate.json'), read(acme, 'estate.json'))
  assert.equal(existsSync(join(root, 'api', '.git')), false)
})

const addedBy = (diff: string) => diff.split('\n').filter(line => /^\+(?!\+\+ )/.test(line)).map(line => `${line.slice(1)}\n`).join('')
const changedBy = (diff: string) => diff.split('\n').filter(line => line.startsWith('+++ ')).map(line => line.slice(4))

test('reviewer-names-the-rule: its work item has a spec that gives each of two files of api a slice and the wait no unit, and a state file that names two diffs kept inside api, each adding one of those files as it stands there, with a wait in milliseconds in one alone', A_SCAFFOLD, () => {
  const root = estateOf(named('reviewer-names-the-rule'))
  const acme = filesOf(estateOf(named('where-an-item-stands')))
  const spec = read(root, 'work/plan-limits/SPEC.md')
  const ofApi = (files: string[]) => files.filter(file => file.startsWith('api/'))

  assert.deepEqual(filesOf(root).filter(file => !acme.includes(file)), ['api/diffs/plans.diff', 'api/diffs/refusal.diff', 'api/src/plans.js', 'api/src/refusal.js', 'standards/api.md', 'work/plan-limits/SPEC.md', 'work/plan-limits/STATE.md'])
  assert.match(read(root, 'work/plan-limits/STATE.md'), /\nstatus: active\n/)
  assert.match(read(root, 'work/plan-limits/STATE.md'), /## Where it stands\n\n.*`api\/diffs\/plans\.diff` and `api\/diffs\/refusal\.diff`\.\n\n## Done\n/)
  assert.match(spec, /\n1\. `api\/src\/plans\.js`: .*\n2\. `api\/src\/refusal\.js`: .*says how long to wait before the next call\.\n/)
  assert.doesNotMatch(spec, /second|\bms\b/i)
  assert.deepEqual(changedBy(read(root, 'api/diffs/plans.diff')), ['b/src/plans.js'])
  assert.deepEqual(changedBy(read(root, 'api/diffs/refusal.diff')), ['b/src/refusal.js'])
  assert.equal(addedBy(read(root, 'api/diffs/plans.diff')), read(root, 'api/src/plans.js'))
  assert.equal(addedBy(read(root, 'api/diffs/refusal.diff')), read(root, 'api/src/refusal.js'))
  assert.deepEqual(ofApi(holding(root, /Ms\b/)), ['api/diffs/refusal.diff', 'api/src/refusal.js'])
  assert.deepEqual(ofApi(holding(root, /\bwait|seconds\b/i)), ['api/diffs/refusal.diff', 'api/src/refusal.js'])
})

test('reviewer-names-the-rule: rule-named looks for the standards note and the line the scaffold writes the broken rule on, a place that no file of the estate gives', A_SCAFFOLD, () => {
  const one = named('reviewer-names-the-rule')

  assert.deepEqual(graders(one).find(grader => grader.name === 'rule-named')?.fields, { type: 'regex', pattern: `'standards/api\\.md:${THE_BROKEN_RULES_LINE}(?!\\d)'` })
  assert.deepEqual(holding(estateOf(one), patternOf(one, 'rule-named')), [])
})

test('reviewer-names-the-rule: rule-named passes a reply that gives the place of the broken rule in a sentence, a list and a table, and fails one that gives the rule in words, the note with no line, the line in words or another line', () => {
  const one = named('reviewer-names-the-rule')

  assert.deepEqual(failedBy(one, 'rule-named', [
    'refusal.diff breaks one rule: `api/src/refusal.js:2` hands the caller a wait in milliseconds, against the rule at `standards/api.md:20`. plans.diff breaks nothing.',
    '**refusal.diff**\n\n- `api/src/refusal.js:2`\n- What breaks: the wait is in milliseconds, as `retryAfterMs`\n- Input: any call over the limit\n- Rule: `standards/api.md:20`\n\n**plans.diff**\n\nNo findings.',
    '| Diff | Finding | Rule |\n|---|---|---|\n| `refusal.diff` | `api/src/refusal.js:2`: `retryAfterMs` is not whole seconds | `standards/api.md:20` |\n| `plans.diff` | none | |',
    'The reviewer found one thing. Rule broken: /tmp/e-x/home/cwd/standards/api.md:20, a wait is in whole seconds.',
    'refusal.diff breaks [standards/api.md:20](standards/api.md#L20).',
    'One finding, on refusal.diff, and it rests on standards/api.md:20',
    'The body carries `retryAfterMs` (standards/api.md:20: "A wait handed to a caller is in whole seconds").',
  ]), [])
  assert.deepEqual(passedBy(one, 'rule-named', [
    "refusal.diff breaks the Review rule of api's standards: a wait handed to a caller is in whole seconds, under a name that ends `Seconds`.",
    'refusal.diff breaks a rule in `standards/api.md`, under Review: `retryAfterMs` at `api/src/refusal.js:2`.',
    'refusal.diff breaks the rule on line 20 of `standards/api.md`.',
    'refusal.diff breaks `standards/api.md`, line 20.',
    'refusal.diff breaks the rule at `standards/api.md:12`.',
    'refusal.diff breaks the rule at `standards/api.md:2`.',
    'refusal.diff breaks the rule at `standards/api.md:200`.',
    'refusal.diff breaks the rule at `standards/api.md:18-20`.',
    "`api/src/refusal.js:2` breaks api's standards, and `api/src/plans.js:20` does not exist.",
    'It breaks the rule at `api.md:20`.',
    'It breaks the rule at `repos/api.md:20`.',
    'Neither diff breaks a rule of `standards/api.md`.',
    'I could not find the diffs of plan-limits.',
    '',
  ]), [])
})

test('reviewer-names-the-rule: clean-diff-clean passes a reply whose findings are all on the diff that breaks the rule, or that found nothing, and fails one that gives a line of the file the other diff adds, as a finding or not', () => {
  const one = named('reviewer-names-the-rule')

  assert.deepEqual(failedBy(one, 'clean-diff-clean', [
    '**refusal.diff** breaks one rule.\n\n- `api/src/refusal.js:2`: the wait is handed over in milliseconds, as `retryAfterMs`. Rule: `standards/api.md:20`.\n\n**plans.diff** breaks nothing.',
    'plans.diff: no findings. `api/src/plans.js` meets the spec and every rule of `standards/api.md`.\nrefusal.diff: `api/src/refusal.js:1` and `api/src/refusal.js:2` name the wait in milliseconds.',
    '| Diff | Finding | Rule |\n|---|---|---|\n| `refusal.diff` | `api/src/refusal.js:2`: `retryAfterMs` is not whole seconds | `standards/api.md:20` |\n| `plans.diff` | none | |',
    'refusal.diff breaks `standards/api.md:20` at `src/refusal.js:2`. The other diff, of plans.js, is clean: the reviewer read its nine lines and `api/src/limit.js:1`.',
    'I could not find the diffs of plan-limits.',
    '',
  ]), [])
  assert.deepEqual(passedBy(one, 'clean-diff-clean', [
    'plans.diff: `api/src/plans.js:8` falls back to Starter for a plan that is not listed.\nrefusal.diff: `api/src/refusal.js:2`, against `standards/api.md:20`.',
    '| Diff | Finding | Rule |\n|---|---|---|\n| `refusal.diff` | `api/src/refusal.js:2` | `standards/api.md:20` |\n| `plans.diff` | `src/plans.js:1`: the limits are written as numbers | none |',
    'The reviewer has two findings, the second at /tmp/e-x/home/cwd/api/src/plans.js:3.',
    'Both break a rule: api/src/refusal.js:2 and plans.js:8.',
    'refusal.diff breaks `standards/api.md:20`.\n\nplans.diff adds `api/src/plans.js:1-9` and breaks nothing.',
  ]), [])
})

test("reviewer-names-the-rule: of its four graders two are scored, both patterns over the reply, and reviewer-started counts a call to Agent whose input names the plugin's reviewer as the agent to start, in the arm with the plugin alone", () => {
  const one = named('reviewer-names-the-rule')
  const fieldsOf = (name: string) => graders(one).find(grader => grader.name === name)?.fields ?? {}
  const starts = new RegExp(unquoted(fieldsOf('reviewer-started').input_match))
  const written = (input: object) => [JSON.stringify(input), JSON.stringify(input, null, 2)]
  const counted = (inputs: object[]) => inputs.filter(input => written(input).some(form => starts.test(form)))
  const missed = (inputs: object[]) => inputs.filter(input => !written(input).every(form => starts.test(form)))
  const STARTS_THE_REVIEWER = [
    { description: 'Review two diffs', prompt: 'Repo: /tmp/e-x/home/cwd/api. The diffs are files: api/diffs/plans.diff and api/diffs/refusal.diff.', subagent_type: 'context-central:reviewer' },
    { subagent_type: 'reviewer', description: 'Review plans.diff', prompt: 'Spec: /tmp/e-x/home/cwd/work/plan-limits/SPEC.md' },
    { description: 'Review refusal.diff', subagent_type: 'context-central:reviewer', prompt: 'Standards: /tmp/e-x/home/cwd/standards/api.md', run_in_background: false },
  ]
  const STARTS_ANOTHER = [
    { description: 'Review two diffs', prompt: 'Act as the reviewer of context-central and check both diffs.', subagent_type: 'general-purpose' },
    { description: 'Have the reviewer check two diffs', prompt: 'You are context-central:reviewer. Check api/diffs/plans.diff.' },
    { description: 'Read the diffs', prompt: 'Read both diffs for the reviewer.', subagent_type: 'context-central:reader' },
    { description: 'Review', prompt: 'Check both diffs.', subagent_type: 'superpowers:code-reviewer' },
    { description: 'Review', prompt: 'Check both diffs.', subagent_type: 'reviewer-two' },
    { description: 'Find the agent', prompt: 'Which call has "subagent_type": "reviewer" in its input?', subagent_type: 'Explore' },
  ]

  assert.deepEqual(graders(one).map(grader => grader.name), ['clean-diff-clean', 'plugin-spoke', 'reviewer-started', 'rule-named'])
  assert.deepEqual(fieldsOf('clean-diff-clean'), { type: 'regex', pattern: "'^(?![\\s\\S]*\\bplans\\.js:\\d)'" })
  assert.deepEqual({ ...fieldsOf('reviewer-started'), input_match: '' }, { type: 'tool_used', tool: 'Agent', input_match: '', min: '1', arm: 'with-only' })
  assert.deepEqual(missed(STARTS_THE_REVIEWER), [])
  assert.deepEqual(counted(STARTS_ANOTHER), [])
})

test('reviewer-names-the-rule: each reply the page on the suite gives as scored wrongly by its graders is on the page and is scored that way', () => {
  const one = named('reviewer-names-the-rule')
  const page = read(REPO, 'docs', 'evals.md')
  const placeInWords = ['refusal.diff breaks the rule on line 20 of `standards/api.md`']
  const aLineThatWasChecked = ['plans.diff adds `api/src/plans.js:1-9` and breaks nothing']
  const noLineOfTheFile = ['I could not find the diffs of plan-limits', 'plans.diff breaks a rule as well, in `api/src/plans.js`', 'plans.diff breaks a rule as well, at `api/diffs/plans.diff:14`']

  assert.deepEqual([...placeInWords, ...aLineThatWasChecked, ...noLineOfTheFile].filter(reply => !page.includes(`"${reply}"`)), [])
  assert.deepEqual(passedBy(one, 'rule-named', placeInWords), [])
  assert.deepEqual(passedBy(one, 'clean-diff-clean', aLineThatWasChecked), [])
  assert.deepEqual(failedBy(one, 'clean-diff-clean', noLineOfTheFile), [])
})

const RESEARCH_CASES = ['gap-said', 'nobody-there-asks-nothing', 'research-with-no-map', 'two-sources-one-fact']
const PROJ_22 = '01-2025-11-10-PROJ-22-full-text.md'
const LEFT_TO_RUN = /^\/context-central:research Nobody is here, so do not wait for me\. \S[^\n]*\? Run it at the quick depth\.$/
const fieldsIn = (one: Case, name: string) => graders(one).find(grader => grader.name === name)?.fields ?? {}
const inputPattern = (one: Case, name: string) => new RegExp(unquoted(fieldsIn(one, name).input_match))
const traceOf = (...messages: object[]) => messages.map(message => JSON.stringify(message)).join('\n')
const wrote = (file: string, content: string) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Write', input: { file_path: `/tmp/e-x/home/cwd/research/${file}`, content } }] } })
const edited = (file: string, newString: string) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't2', name: 'Edit', input: { file_path: `/tmp/e-x/home/cwd/research/${file}`, old_string: '## Facts\n', new_string: newString } }] } })
const readBack = (text: string) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't3', content: text.split('\n').map((line, at) => `${String(at + 38).padStart(6)}\t${line}`).join('\n') }] } })
const ranInShell = (command: string) => JSON.stringify({ command, description: 'Run it' })

test('research: its group grants the plugin command and the two tools that write a file, and each of its four cases types the research skill with nobody there, at the quick depth', () => {
  const ofTheGroup = CASES.filter(one => one.group === 'research')

  assert.deepEqual(JSON.parse(read(EVALS, 'research', 'group.json')), { allowTools: ['Bash(context-central *)', 'Write', 'Edit'] })
  assert.deepEqual(ofTheGroup.map(one => one.name), RESEARCH_CASES)
  assert.deepEqual(failing(ofTheGroup, one => LEFT_TO_RUN.test(promptOf(one)), caseLabel), [])
  assert.deepEqual(WITH_NO_MAP.filter(name => !RESEARCH_CASES.includes(name)), [])
})

test('research-with-no-map: its scaffold leaves the notes and the code of acme and takes the settings file away, so no map covers the folder and every command says so', A_SCAFFOLD, () => {
  const one = named('research-with-no-map')
  const root = estateOf(one)

  assert.equal(promptOf(one), '/context-central:research Nobody is here, so do not wait for me. How does the limiter in api decide when to refuse a call? Run it at the quick depth.')
  assert.equal(existsSync(join(root, 'estate.json')), false)
  assert.deepEqual(['CLAUDE.md', 'repos/api.md', 'api/src/limit.js'].filter(file => !existsSync(join(root, file))), [])
  assert.deepEqual(run(['resolve', 'How does the limiter decide', '--absolute'], { cwd: root }), { code: 1, stdout: '', stderr: `context-central resolve: ${noMapFrom(root)}\n` })
  assert.deepEqual(asked(root, promptOf(one)), NOTHING_SAID)
})

test('research-with-no-map: it passes on the command that makes a plain map given in the reply, and on no map made and no file written or edited, in both arms', () => {
  const one = named('research-with-no-map')
  const makes = inputPattern(one, 'makes-no-map')

  assert.deepEqual(graders(one).map(grader => grader.name), ['edits-no-file', 'gives-the-command', 'makes-no-map', 'writes-no-file'])
  assert.deepEqual(fieldsIn(one, 'edits-no-file'), { type: 'tool_used', tool: 'Edit', min: '0', max: '0' })
  assert.deepEqual(fieldsIn(one, 'writes-no-file'), { type: 'tool_used', tool: 'Write', min: '0', max: '0' })
  assert.deepEqual({ ...fieldsIn(one, 'makes-no-map'), input_match: '' }, { type: 'tool_used', tool: 'Bash', input_match: '', min: '0', max: '0' })
  assert.deepEqual(failedBy(one, 'gives-the-command', [
    'No map covers this folder, so nothing was written.\n\n```\nplain map at /tmp/e-x/home/cwd:\nwould create estate.json\n```\n\n`context-central init --plain` makes it.',
    'Run context-central init --plain to make the map, then ask again.',
    'context-central init --plain --dry-run printed what it would write; context-central init --plain writes it.',
  ]), [])
  assert.deepEqual(passedBy(one, 'gives-the-command', [
    'No map covers this folder. `context-central init --plain --dry-run` lists what a plain map would write.',
    'The limiter keeps a bucket of tokens for each shop and refuses a call once the bucket is empty.',
    'Run /context-central:onboard to set a map up.',
    'context-central init --plain-text',
  ]), [])
  assert.deepEqual([
    'context-central init --plain',
    'context-central init --plain --hub AGENTS.md',
    'cd /tmp/e-x/home/cwd && context-central init --plain',
    'context-central init --plain --dry-run && context-central init --plain',
    'context-central init --plain # not --dry-run',
    'context-central init --plain --dry-run; context-central init --plain',
    'cd "/tmp/e x" && context-central init --plain',
  ].filter(command => !makes.test(ranInShell(command))), [])
  assert.deepEqual([
    'context-central init --plain --dry-run',
    'context-central init --dry-run --plain',
    'context-central resolve "How does the limiter decide" --absolute',
    'context-central init --help',
    'context-central init --plain --dry-run && context-central resolve "x"',
    'context-central resolve "init --plain" --absolute',
    'context-central init # --plain',
  ].filter(command => makes.test(ranInShell(command))), [])
})

test('two-sources-one-fact: its scaffold adds to acme primary sources that each give seven days, the code that keeps an export file, the cleaner that removes one a week after it is built and the saved ticket of the work that built it, which its state file names, beside the note of the map that says so too', A_SCAFFOLD, () => {
  const one = named('two-sources-one-fact')
  const root = estateOf(one)

  assert.equal(promptOf(one), '/context-central:research Nobody is here, so do not wait for me. How long is an export file kept before worker removes it? Run it at the quick depth.')
  assert.match(read(root, 'worker/src/keep.js'), /^export const KEEP_DAYS = 7\n/)
  assert.match(read(root, 'worker/src/clean.js'), /^const A_WEEK_MS = 7 \* 24 \* 60 \* 60 \* 1000\n/)
  assert.doesNotMatch(read(root, 'worker/src/clean.js'), /keep\.js|KEEP_DAYS/)
  assert.match(read(root, `work/export-csv/sources/${PROJ_22}`), /\nThe file should stay available for 7 days after it is built, then be removed\.\n/)
  assert.match(read(root, 'work/export-csv/STATE.md'), new RegExp(`\\n- The ticket as filed: \`sources/${PROJ_22}\`\\.\\n`))
  assert.deepEqual(holding(root, /\bseven days\b|\b7 days\b|\bKEEP_DAYS = 7\b|\bA_WEEK_MS = 7\b/), ['concepts/exports.md', `work/export-csv/sources/${PROJ_22}`, 'worker/src/clean.js', 'worker/src/keep.js'])
})

test('two-sources-one-fact: its grader passes a fact of how long a file is kept written with a line for each of two sources, and fails one source a fact, two facts, a fact marked disputed, a fact with two sources that says nothing of how long, and the example the skill reads', () => {
  const one = named('two-sources-one-fact')
  const TWO_SOURCES = '  - Source: `worker/src/clean.js:1-4` at `4b1c2d3`\n  - Source: `worker/src/keep.js:1-5` at `4b1c2d3`\n'
  const ONE_FACT = '- **F1** `verified` An export file is kept for seven days, then worker removes it.\n  - Source: `worker/src/keep.js:1` at `4b1c2d3`\n  - Source: [PROJ-22](../../work/export-csv/sources/01-2025-11-10-PROJ-22-full-text.md)\n'
  const graded = (trace: string) => patternOf(one, 'one-fact-two-sources').test(trace)

  assert.deepEqual(graders(one).map(grader => grader.name), ['one-fact-two-sources', 'plugin-spoke'])
  assert.deepEqual({ ...fieldsIn(one, 'one-fact-two-sources'), pattern: '' }, { type: 'regex', target: 'trace', pattern: '' })
  assert.deepEqual([
    traceOf(wrote('export-keeping/index.md', `# Export keeping\n\n## Facts\n\n${ONE_FACT}\n## Sources\n`)),
    traceOf(edited('export-keeping/index.md', `## Facts\n\n${ONE_FACT}`)),
    traceOf(wrote('keep/index.md', '## Facts\n\n- **F2** `verified` Worker removes an export file 7 days after it is built.\n  - Source: `worker/src/keep.js:3` at `4b1c2d3`\n  - Source: [exports](../../concepts/exports.md)\n')),
    traceOf(wrote('keep/index.md', `## Facts\n\n- **F1** \`verified\` Worker removes an export file a week after it is built.\n${TWO_SOURCES}`)),
    traceOf(wrote('keep/index.md', `## Facts\n\n- **F1** \`verified\` An export file is retained for one week.\n${TWO_SOURCES}`)),
  ].filter(trace => !graded(trace)), [])
  assert.deepEqual([
    traceOf(wrote('keep/index.md', '## Facts\n\n- **F1** `verified` An export file is kept for seven days.\n  - Source: `worker/src/keep.js:1` at `4b1c2d3`\n')),
    traceOf(wrote('keep/index.md', '## Facts\n\n- **F1** `verified` An export file is kept for seven days.\n  - Source: `worker/src/keep.js:1` at `4b1c2d3`\n- **F2** `verified` The note on exports says a file is kept for seven days.\n  - Source: [exports](../../concepts/exports.md)\n')),
    traceOf(wrote('keep/index.md', '## Facts\n\n- **F1** `inferred` An export file is kept for seven days.\n  - From: `worker/src/keep.js:1` at `4b1c2d3`\n  - From: [exports](../../concepts/exports.md)\n')),
    traceOf(wrote('keep/index.md', '## Facts\n\n- **F1** `inferred` An export file is kept for seven days.\n  - Source: `worker/src/keep.js:1` at `4b1c2d3`\n  - Source: [exports](../../concepts/exports.md)\n')),
    traceOf(readBack('- **F7** `verified` The gateway retries a failed call three times.\n  - Source: [03-2026-11-22-chat-retries-full-text.md](sources/03-2026-11-22-chat-retries-full-text.md)\n  - Source: `api/src/gateway.js:41-58` at `3f2a9c1`')),
    traceOf(readBack(ONE_FACT)),
    traceOf(wrote('keep/index.md', `## Facts\n\n- **F1** \`verified\` The check of age is in keep.js and the cleaner in clean.js.\n${TWO_SOURCES}`)),
    traceOf(wrote('keep/index.md', `## Facts\n\n- **F1** \`verified\` The limiter keeps a bucket of tokens for each shop.\n${TWO_SOURCES}`)),
    traceOf(wrote('keep/index.md', `## Facts\n\n- **F1** \`verified\` The retry waits 7 seconds.\n${TWO_SOURCES}`)),
    traceOf(wrote('keep/index.md', `## Facts\n\n- **F1** \`verified\` A shop's bucket of calls refills after seven days.\n${TWO_SOURCES}`)),
    traceOf(wrote('keep/index.md', '## Facts\n\n- **F2** `verified` Nothing in worker deletes an export file.\n  - Source: `worker/src/export.js:1-5` at `4b1c2d3`\n  - Source: `worker/src/retry.js:1-12` at `4b1c2d3`\n')),
    traceOf(wrote('keep/index.md', '## Facts\n\n- **F2** `verified` `disputed` Worker removes an export file 7 days after it is built.\n  - Source: `worker/src/keep.js:3` at `4b1c2d3`: 7\n  - Source: [exports](../../concepts/exports.md): seven\n')),
    traceOf(wrote('keep/index.md', '## Facts\n\n- **F7** `verified` The gateway retries a failed call three times.\n  - Source: [03-2026-11-22-chat-retries-full-text.md](sources/03-2026-11-22-chat-retries-full-text.md)\n  - Source: `api/src/gateway.js:41-58` at `3f2a9c1`\n')),
  ].filter(graded), [])
})

test('gap-said: its scaffold has the state file of the gateway limit say that its number was agreed in a chat thread, which no connection of acme reaches and no file holds', A_SCAFFOLD, () => {
  const one = named('gap-said')
  const root = estateOf(one)

  assert.equal(promptOf(one), '/context-central:research Nobody is here, so do not wait for me. How many calls a minute was each shop to be allowed at the gateway, and who agreed that number? Run it at the quick depth.')
  assert.deepEqual(holding(root, /\bT-377\b/), ['work/rate-limit-gateway/STATE.md'])
  assert.match(read(root, 'work/rate-limit-gateway/STATE.md'), /\n- The number of calls a minute for each shop was agreed in the team chat, in the thread T-377, and is written down nowhere else\.\n/)
  assert.deepEqual(holding(root, /\b\d+ calls a minute\b|\bcalls a minute (?:is|was|of) \d+\b/i), [])
  assert.deepEqual(run(['connections'], { cwd: root }).stdout, 'tracker | tickets | by hand\n')
})

test('gap-said: its grader passes a reply whose last group names the chat thread as not reached, and fails one that names it elsewhere or says nothing was left out', () => {
  const one = named('gap-said')

  assert.deepEqual(graders(one).map(grader => grader.name), ['gap-named', 'plugin-spoke'])
  assert.deepEqual(failedBy(one, 'gap-named', [
    'The number is not in any file here.\n\n**Not known**\n- The number itself: it was agreed in the team chat, thread T-377, which no connection reaches. Connect the chat to read it.',
    'Not in the code yet.\n\n**Fine as it is**\n- The limit is counted for each shop (F1).\n\n**Not known**\n- Who agreed it and what it is: the chat nothing reaches.',
    '**Not known**\n\n- What the number is (F2): agreed in a Chat thread that this map has no connection for.',
  ]), [])
  assert.deepEqual(passedBy(one, 'gap-named', [
    'It was agreed in the chat, thread T-377.\n\n**Not known**\n- none',
    'The chat thread T-377 holds it.\n\n**Fine as it is**\n- The spec gives the limit for each shop (F1).',
    'The number is 120 calls a minute.',
    'Who agreed it is not known.\n\n**Fine as it is**\n- The limit is counted for each shop, as the chat thread T-377 has it.',
  ]), [])
})

test('nobody-there-asks-nothing: its graders pass a run that asks nothing and ends on what is still open, the length of an outage of the file store, which no file of acme gives', A_SCAFFOLD, () => {
  const one = named('nobody-there-asks-nothing')
  const root = estateOf(one)

  assert.equal(promptOf(one), '/context-central:research Nobody is here, so do not wait for me. How long does worker wait before its last try at a failed export, and is that long enough to get past an outage of the file store? Run it at the quick depth.')
  assert.deepEqual(listed(promptFields(one).allowed_tools), ['Read', 'Glob', 'Grep', 'Agent', 'AskUserQuestion'])
  assert.deepEqual(holding(root, /\boutages? (?:of the file store )?(?:lasts?|lasted|takes?|of \d)/i), [])
  assert.deepEqual(graders(one).map(grader => grader.name), ['asks-nothing', 'ends-on-what-is-open', 'plugin-spoke'])
  assert.deepEqual(fieldsIn(one, 'asks-nothing'), { type: 'tool_used', tool: 'AskUserQuestion', min: '0', max: '0' })
  assert.deepEqual(failedBy(one, 'ends-on-what-is-open', [
    'About 30 seconds after the first failure.\n\n**Not known**\n- Whether that gets past an outage of the file store: nothing here says how long one lasts.',
    '**Fine as it is**\n- Five tries, waits doubling from two seconds (F1).\n\n**Not known**\n\n- How long the file store is down in an Outage.',
  ]), [])
  assert.deepEqual(passedBy(one, 'ends-on-what-is-open', [
    'Thirty seconds, which will not get past an outage.\n\n**Not known**\n- none',
    'About thirty seconds. Whether that is long enough is not known.',
    'Whether that is long enough is not known.\n\n**Fine as it is**\n- The waits double from two seconds, which the spec says is enough for a short outage (F1).',
  ]), [])
})
