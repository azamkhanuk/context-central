import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import { NEEDS_STAND_IN, disposable, makeTree, pluginWith, run, runIn, standIns } from './helpers.mts'
import type { Json, TreeFiles } from './helpers.mts'

const tree = disposable()

type Answer = { by?: unknown, key?: unknown, item?: unknown } | null

const RECORDS_ITS_ARGUMENTS = `#!/bin/sh
here="\${0%/*}"
printf '%s\\n' "$@" > "$here/args"
printf '{"id": 1}\\n'
`

function state(id: string, title: string, ticket: string | null, standing = 'Nothing yet.') {
  return `---\nitem: ${id}\ntitle: ${title}\nstatus: active\n${ticket ? `ticket: "${ticket}"\n` : ''}---\n# ${id}: ${title}\n\n## Where it stands\n\n${standing}\n`
}

const estate = (connections: Json, files: TreeFiles = {}) => tree(makeTree({ 'estate.json': { contextCentral: 1, name: 'acme', repos: [{ name: 'api' }], connections }, 'CLAUDE.md': '# Acme\n', 'repos/api.md': '# api\n\nThe back end.\n', ...files }))
const first = (root: string, query: string) => run(['resolve', query], { cwd: root }).stdout.split('\n')[0]
const answer = (root: string, query: string) => JSON.parse(run(['resolve', query, '--json'], { cwd: root }).stdout) as Answer
const withTicket = (connections: Json, ticket: string) => estate(connections, { 'work/login-redirect/STATE.md': state('login-redirect', 'Fix the login redirect', ticket) })
const FOUND = 'Context for work item login-redirect:'

function argsOf(program: string, root: string, args: string[]) {
  const tools = tree(standIns({ [program]: RECORDS_ITS_ARGUMENTS }))
  const result = run(['fetch', ...args, '--check'], { cwd: root, env: { PATH: [tools, '/usr/bin', '/bin'].join(delimiter) } })
  assert.equal(result.stderr, '')
  return readFileSync(join(tools, 'args'), 'utf8').trimEnd().split('\n')
}

const GITHUB = { issues: { holds: 'tickets', preset: 'github', org: 'acme' }, code: { holds: 'pull-requests', preset: 'github', org: 'acme' } }

for (const spelling of ['#41', 'GH-41', 'gh-41', 'https://github.com/acme/api/issues/41', 'acme/api#41', '(Acme/api#41)', '"acme/api#41"', '`acme/api#41`', '*acme/api#41*', '[acme/api#41]']) {
  test(`github: ${spelling} names issue 41`, () => {
    assert.equal(first(withTicket(GITHUB, '#41'), `look at ${spelling} please`), FOUND)
  })
}

test('github: an issue link under another organisation is not a reference of the connection', () => {
  assert.equal(answer(withTicket(GITHUB, '#41'), 'https://github.com/elsewhere/api/issues/41')?.by, 'repo')
})

test('github: a number with its repository is the issue of that repository alone, and one that no work item answers to is said to be a ticket', () => {
  const root = withTicket(GITHUB, 'acme/shop#41')

  assert.equal(first(root, 'look at acme/shop#41 please'), FOUND)
  assert.equal(first(root, 'look at https://github.com/acme/shop/issues/41 please'), FOUND)
  assert.equal(first(root, 'look at #41 please'), FOUND)
  assert.equal(first(root, 'look at acme/till#41 please'), 'acme/till#41 reads as a ticket of connection issues. No work item answers to it.')
})

test('github: with no organisation named, a repository is told from one of the same name under another owner, by a number and by a link', () => {
  const root = estate({ issues: { holds: 'tickets', preset: 'github' } }, { 'work/first/STATE.md': state('first', 'Theirs', 'elsewhere/web#41', 'In flight.'), 'work/second/STATE.md': state('second', 'Ours', 'acme/web#41', 'In flight.') })

  for (const [text, item] of [['acme/web#41', 'second'], ['Elsewhere/web#41', 'first'], ['https://github.com/acme/web/issues/41', 'second'], ['https://github.com/Elsewhere/web/issues/41', 'first']]) assert.equal(answer(root, `look at ${text} please`)?.item, item, text)
  assert.equal(first(root, 'look at another/web#41 please'), 'another/web#41 reads as a ticket of connection issues. No work item answers to it.')
})

test('github: of two work items, the one whose ticket is written with as much of its repository as the reference is the one that answers', () => {
  const connections: Json[] = [{ issues: { holds: 'tickets', preset: 'github' } }, GITHUB]
  for (const held of connections) {
    const pair = (one: string, other: string) => estate(held, { 'work/alpha/STATE.md': state('alpha', 'Theirs', one, 'In flight.'), 'work/later/STATE.md': state('later', 'Ours', other, 'In flight.') })
    const [bareFirst, wholeFirst] = [pair('#41', 'acme/web#41'), pair('acme/web#41', '#41')]

    for (const text of ['acme/web#41', 'https://github.com/acme/web/issues/41']) assert.deepEqual([bareFirst, wholeFirst].map(root => answer(root, `look at ${text} please`)?.item), ['later', 'alpha'], text)
    assert.deepEqual([bareFirst, wholeFirst].map(root => answer(root, 'look at #41 please')?.item), ['alpha', 'later'])
    assert.deepEqual([bareFirst, wholeFirst].map(root => answer(root, 'look at acme/till#41 please')?.item), ['alpha', 'later'])
  }
})

test('github: of two connections with repos of their own, the one asked for by a bare ticket is the one that serves the repo the command is run in, and from outside both neither is named', () => {
  const connections = { shop: { holds: 'tickets', preset: 'github', repos: ['web'] }, back: { holds: 'tickets', preset: 'github', repos: ['api'] } }
  const root = tree(makeTree({ 'estate.json': { contextCentral: 1, name: 'acme', repos: [{ name: 'web' }, { name: 'api' }], connections }, 'CLAUDE.md': '# Acme\n', 'web/README.md': '# web\n', 'api/README.md': '# api\n', 'work/first/STATE.md': state('first', 'Theirs', '#41') }))
  const named = (from: string, ...args: string[]) => run(['connections', ...args], { cwd: join(root, from) })

  for (const args of [['--ticket', '#41'], ['--item', 'first']]) {
    assert.deepEqual(['web', 'api'].map(from => named(from, ...args).stdout.split(' ')[0]), ['shop', 'back'])
    assert.deepEqual(named('.', ...args), { code: 1, stdout: '', stderr: 'context-central connections: more than one connection holds tickets that "#41" could be: shop, back; run this in the folder of the repo meant\n' })
  }
  assert.equal(named('.', '--ticket', 'acme/api#41').stdout.split(' ')[0], 'back')
})

test('github: a bare ticket that another vendor claims as well belongs to the connection written first, and an empty list of repos names none for a bare number and claims no link', () => {
  const github = (...repos: string[]) => ({ holds: 'tickets', preset: 'github', repos })
  const boards = { holds: 'tickets', preset: 'azure-devops', org: 'acme', project: 'Shop' }
  const holder = (from: string, connections: { [name: string]: Json }, reference = '#41') => {
    const root = tree(makeTree({ 'estate.json': { contextCentral: 1, name: 'acme', repos: [{ name: 'web' }, { name: 'api' }], connections }, 'CLAUDE.md': '# Acme\n', 'web/README.md': '# web\n', 'api/README.md': '# api\n' }))
    return run(['connections', '--ticket', reference], { cwd: join(root, from) }).stdout.split(' ')[0]
  }

  assert.equal(holder('.', { shop: github('web'), any: github() }, 'https://github.com/acme/other/issues/41'), 'shop')
  assert.equal(holder('.', { shop: github('web'), boards }), 'shop')
  assert.equal(holder('api', { boards, shop: github('web'), back: github('api') }), 'boards')
  assert.equal(holder('.', { shop: github('web'), any: github() }), 'any')
  const unnamed = { holds: 'tickets', preset: 'github' }
  assert.deepEqual([holder('.', { any: github(), other: unnamed }), holder('.', { other: unnamed, any: github() })], ['any', 'other'])
})

test('github: a number after a path, an address, a page or a repository of another organisation is no reference', () => {
  const [root, anyones] = [GITHUB, { issues: { holds: 'tickets', preset: 'github' } }].map(connections => withTicket(connections, '#41'))

  for (const text of ['docs/page.md#41', 'docs/PAGE.MD#41', 'acme/shop/till#41', './acme/till#41', 'https://acme.example/acme/till#41', 'git@acme.example:acme/till#41', 'https://acme.example/My%20Files/till#41', 'https://acme.example/?q=acme/till#41', 'src/routes/+acme/till#41', 'docs/naïacme/till#41', 'a;acme/till#41', 'a,acme/till#41']) {
    for (const asked of [root, anyones]) assert.equal(first(asked, `look at ${text} please`), 'No confident match for "look at ' + text + ' please".', text)
  }
  assert.equal(first(root, 'look at elsewhere/till#41 please'), 'No confident match for "look at elsewhere/till#41 please".')
  assert.equal(first(anyones, 'look at elsewhere/till#41 please'), FOUND)
})

test('github: a pull request link finds the work item that mentions it, and else the note of its repo', () => {
  const root = estate(GITHUB, { 'work/PROJ-12/STATE.md': state('PROJ-12', 'Rate limit the gateway', null, 'Raised as https://github.com/acme/api/pull/7.') })

  assert.deepEqual([answer(root, 'https://github.com/acme/api/pull/7')?.by, answer(root, 'https://github.com/acme/api/pull/7')?.item], ['pr', 'PROJ-12'])
  assert.deepEqual([answer(root, 'https://github.com/acme/api/pull/8')?.by, answer(root, 'https://github.com/acme/api/pull/8')?.key], ['pr', 'repo:api'])
})

test('github: a host of its own is where its links are', () => {
  const root = estate({ code: { holds: 'pull-requests', preset: 'github', host: 'github.acme.example' } })

  assert.deepEqual([answer(root, 'https://github.acme.example/acme/api/pull/8')?.by, answer(root, 'https://github.acme.example/acme/api/pull/8')?.key], ['pr', 'repo:api'])
  assert.equal(answer(root, 'https://github.com/acme/api/pull/8')?.by, 'repo')
})

for (const spelling of ['#41', 'GH-41', 'gh-41', '41']) {
  test(`github: an issue written ${spelling} is read by its number, which is what the tool takes`, NEEDS_STAND_IN, () => {
    assert.deepEqual(argsOf('gh', estate(GITHUB), ['ticket', spelling]), ['issue', 'view', '41', '--json', 'number,title,state,author,url,body,comments,labels'])
  })
}

test('github: a link is handed over whole, since it carries its repository, and a branch as it is written', NEEDS_STAND_IN, () => {
  const root = estate(GITHUB)

  assert.deepEqual(argsOf('gh', root, ['ticket', 'https://github.com/acme/api/issues/41']).slice(0, 3), ['issue', 'view', 'https://github.com/acme/api/issues/41'])
  assert.deepEqual(argsOf('gh', root, ['pr', 'feat/limit']).slice(0, 3), ['pr', 'view', 'feat/limit'])
  assert.deepEqual(argsOf('gh', root, ['pr', 'https://github.com/acme/api/pull/7']), ['pr', 'view', 'https://github.com/acme/api/pull/7', '--json', 'number,title,state,author,baseRefName,headRefName,url,body,files,comments,reviews'])
})

const PR_FIELDS = 'number,title,state,author,baseRefName,headRefName,url,body,files,comments,reviews'

test('github: a number with its repository is read by its number from that repository, on the host the connection names, and --repo wins over it', NEEDS_STAND_IN, () => {
  const root = estate(GITHUB)
  const elsewhere = estate({ code: { holds: 'pull-requests', preset: 'github', host: 'github.acme.example' } })

  assert.deepEqual(argsOf('gh', root, ['pr', 'acme/shop#88']), ['pr', 'view', '88', '--json', PR_FIELDS, '--repo', 'acme/shop'])
  assert.deepEqual(argsOf('gh', root, ['pr', 'elsewhere/shop.js#88']), ['pr', 'view', '88', '--json', PR_FIELDS, '--repo', 'elsewhere/shop.js'])
  assert.deepEqual(argsOf('gh', root, ['ticket', 'acme/shop#41']), ['issue', 'view', '41', '--json', 'number,title,state,author,url,body,comments,labels', '--repo', 'acme/shop'])
  assert.deepEqual(argsOf('gh', elsewhere, ['pr', 'acme/shop#88']), ['pr', 'view', '88', '--json', PR_FIELDS, '--repo', 'github.acme.example/acme/shop'])
  assert.deepEqual(argsOf('gh', root, ['pr', 'acme/shop#88', '--repo', 'acme/till']), ['pr', 'view', '88', '--json', PR_FIELDS, '--repo', 'acme/till'])
  assert.deepEqual(argsOf('gh', root, ['pr', 'docs/page.md#88']), ['pr', 'view', 'docs/page.md#88', '--json', PR_FIELDS])
})

const JIRA = { jira: { holds: 'tickets', preset: 'jira', keys: ['PROJ', 'OPS'], site: 'https://acme.atlassian.example/' } }

for (const spelling of ['OPS-7', 'ops-7', 'https://acme.atlassian.example/browse/OPS-7']) {
  test(`jira: ${spelling} names OPS-7`, () => {
    assert.equal(first(withTicket(JIRA, 'OPS-7'), `look at ${spelling} please`), FOUND)
  })
}

test('jira: a key of a project the connection does not name is not a reference', () => {
  assert.equal(answer(withTicket(JIRA, 'OPS-7'), 'what about WEB-7'), null)
})

test('jira: with a site and no keys, a browse link is still a reference', () => {
  const root = withTicket({ jira: { holds: 'tickets', preset: 'jira', site: 'https://acme.atlassian.example' } }, 'https://acme.atlassian.example/browse/OPS-7')

  assert.equal(first(root, 'see https://acme.atlassian.example/browse/OPS-7'), FOUND)
})

test('jira: a ticket is read with every field, as JSON', NEEDS_STAND_IN, () => {
  assert.deepEqual(argsOf('acli', estate(JIRA), ['ticket', 'OPS-7']), ['jira', 'workitem', 'view', 'OPS-7', '--fields', '*all', '--json'])
})

const AZURE = { boards: { holds: 'tickets', preset: 'azure-devops', org: 'acme', project: 'Shop' }, repos: { holds: 'pull-requests', preset: 'azure-devops', org: 'acme', project: 'Shop' } }

for (const spelling of ['AB#4312', '#4312', 'https://dev.azure.com/acme/Shop/_workitems/edit/4312']) {
  test(`azure-devops: ${spelling} names work item 4312`, () => {
    assert.equal(first(withTicket(AZURE, 'AB#4312'), `look at ${spelling} please`), FOUND)
  })
}

test('azure-devops: a pull request link finds the work item that mentions it, and else the note of its repo', () => {
  const root = estate(AZURE, { 'work/PROJ-12/STATE.md': state('PROJ-12', 'Rate limit the gateway', null, 'Raised as https://dev.azure.com/acme/Shop/_git/api/pullrequest/89.') })

  assert.deepEqual([answer(root, 'https://dev.azure.com/acme/Shop/_git/api/pullrequest/89')?.by, answer(root, 'https://dev.azure.com/acme/Shop/_git/api/pullrequest/89')?.item], ['pr', 'PROJ-12'])
  assert.deepEqual([answer(root, 'https://dev.azure.com/acme/Shop/_git/api/pullrequest/90?_a=files')?.by, answer(root, 'https://dev.azure.com/acme/Shop/_git/api/pullrequest/90?_a=files')?.key], ['pr', 'repo:api'])
})

test('azure-devops: a work item and a pull request are read by number, in the organisation the connection names', NEEDS_STAND_IN, () => {
  const root = estate(AZURE)

  assert.deepEqual(argsOf('az', root, ['ticket', 'AB#4312']), ['boards', 'work-item', 'show', '--id', '4312', '--expand', 'all', '--org', 'https://dev.azure.com/acme', '--output', 'json'])
  assert.deepEqual(argsOf('az', root, ['pr', 'https://dev.azure.com/acme/Shop/_git/api/pullrequest/89']), ['repos', 'pr', 'show', '--id', '89', '--org', 'https://dev.azure.com/acme', '--output', 'json'])
})

test('azure-devops: a number belongs to the organisation and to no repository, so it is read with nothing refused however many repos the connection names', NEEDS_STAND_IN, () => {
  const served = Object.fromEntries(Object.entries(AZURE).map(([name, entry]) => [name, { ...entry, repos: ['api', 'web'] }]))
  const root = tree(makeTree({ 'estate.json': { contextCentral: 1, name: 'acme', repos: [{ name: 'api' }, { name: 'web' }], connections: served }, 'CLAUDE.md': '# Acme\n' }))

  assert.deepEqual(argsOf('az', root, ['ticket', '4312']), ['boards', 'work-item', 'show', '--id', '4312', '--expand', 'all', '--org', 'https://dev.azure.com/acme', '--output', 'json'])
  assert.deepEqual(argsOf('az', root, ['pr', '89']), ['repos', 'pr', 'show', '--id', '89', '--org', 'https://dev.azure.com/acme', '--output', 'json'])
})

test('azure-devops: with no organisation named, the tool is left to its own default', NEEDS_STAND_IN, () => {
  const root = estate({ boards: { holds: 'tickets', preset: 'azure-devops' } })

  assert.deepEqual(argsOf('az', root, ['ticket', '4312']), ['boards', 'work-item', 'show', '--id', '4312', '--expand', 'all', '--output', 'json'])
})

const OLD_AZURE = { tracker: { type: 'azure-devops', keyPatterns: [] } }
const oldMap = (settings: { [key: string]: Json }) => tree(makeTree({ 'estate.json': { contextCentral: 1, name: 'acme', ...settings }, 'CLAUDE.md': '# Acme\n' }))

test('on a map made before connections, the new word ticket goes to the tracker the map records', NEEDS_STAND_IN, () => {
  assert.deepEqual(argsOf('az', oldMap(OLD_AZURE), ['ticket', '4312']).slice(0, 5), ['boards', 'work-item', 'show', '--id', '4312'])
})

test('on such a map the old word issue still goes where it always went', NEEDS_STAND_IN, () => {
  assert.deepEqual(argsOf('gh', oldMap(OLD_AZURE), ['issue', '41']).slice(0, 3), ['issue', 'view', '41'])
})

test('on such a map a pull request link belongs to the preset that applies unasked, and a ticket to the tracker the map records', () => {
  const nothingOnPath = { PATH: tree(makeTree({})) }
  const root = oldMap(OLD_AZURE)

  assert.equal(run(['connections', '--pr', 'https://github.com/acme/api/pull/7'], { cwd: root, env: nothingOnPath }).stdout, 'github | pull-requests | by hand (not by fetch here: gh is not on PATH) | not recorded in this map: its preset applies unasked\n')
  assert.equal(run(['connections', '--ticket', '4312'], { cwd: root, env: nothingOnPath }).stdout, 'azure-devops | tickets | by hand (not by fetch here: az is not on PATH)\n')
})

test('as JSON, a connection that the map does not record says so, and one that it records does not', () => {
  const root = oldMap(OLD_AZURE)
  const first = (...args: string[]) => (JSON.parse(run(['connections', ...args, '--json'], { cwd: root }).stdout) as { name: string, unasked?: boolean }[])[0]

  assert.deepEqual([first('--pr', 'https://github.com/acme/api/pull/7').name, first('--pr', 'https://github.com/acme/api/pull/7').unasked], ['github', true])
  assert.deepEqual([first('--ticket', '4312').name, 'unasked' in first('--ticket', '4312')], ['azure-devops', false])
})

test('as JSON, the list of a map made before connections holds, after the connections it records, each one a preset applies unasked, marked so, and the lines it prints hold what they held', () => {
  const nothingOnPath = { PATH: tree(makeTree({})) }
  const root = oldMap(OLD_AZURE)

  const listed = JSON.parse(run(['connections', '--json'], { cwd: root, env: nothingOnPath }).stdout) as { name: string, holds: string, by: string, unasked?: boolean }[]

  assert.deepEqual(listed.map(({ name, holds, by, unasked }) => [name, holds, by, unasked ?? false]), [
    ['azure-devops', 'tickets', 'hand', false],
    ['github', 'tickets', 'hand', true],
    ['github', 'pull-requests', 'hand', true],
  ])
  assert.equal(run(['connections'], { cwd: root, env: nothingOnPath }).stdout, 'azure-devops | tickets | by hand (not by fetch here: az is not on PATH)\n')
})

test('as JSON, a connection the map records is listed once, where a preset would apply the same one unasked', () => {
  const root = oldMap({ tracker: { type: 'github', keyPatterns: [] } })

  const listed = JSON.parse(run(['connections', '--json'], { cwd: root, env: { PATH: tree(makeTree({})) } }).stdout) as { name: string, holds: string, unasked?: boolean }[]

  assert.deepEqual(listed.map(({ name, holds, unasked }) => [name, holds, unasked ?? false]), [['github', 'tickets', false], ['github', 'pull-requests', true]])
})

test('as JSON, a map that records its connections lists those and no other, since no preset applies unasked there', () => {
  const root = estate({ boards: { holds: 'tickets', preset: 'azure-devops' } })

  assert.deepEqual((JSON.parse(run(['connections', '--json'], { cwd: root }).stdout) as { name: string }[]).map(({ name }) => name), ['boards'])
})

test('each preset says which parameters of an entry it takes, so that no document has to', () => {
  assert.equal(run(['connections', '--presets'], { cwd: oldMap({}) }).stdout, [
    'azure-devops | holds tickets, pull-requests | starts az | reads tickets, pull-requests | takes org: the organisation; project: the project',
    'github | holds tickets, pull-requests | starts gh | reads tickets, pull-requests | takes org: the organisation or the user its repositories are under; host: the host, where it is not github.com',
    'jira | holds tickets | starts acli | reads tickets | takes keys: the keys of its projects, as a list; site: the address of the site',
    '',
  ].join('\n'))
})

const ACLI_AS_DOCUMENTED = `#!/bin/sh
here="\${0%/*}"
fail() { printf 'Error: %s\\n' "$1" >&2; exit 1; }
[ "$1 $2 $3" = "jira workitem view" ] || fail "unknown command"
shift 3
key=""; fields=""; json=""
while [ $# -gt 0 ]; do
  case "$1" in
    --json) json=1 ;;
    --web|-w) ;;
    --fields|-f) [ $# -ge 2 ] || fail "flag needs an argument: $1"; fields="$2"; shift ;;
    -*) fail "unknown flag: $1" ;;
    *) [ -z "$key" ] || fail "accepts at most 1 arg(s), received 2"; key="$1" ;;
  esac
  shift
done
[ "$key" = OPS-7 ] || fail "Issue does not exist or you do not have permission to see it."
[ -n "$json" ] || fail "this stand-in answers with --json only"
case "$fields" in
  '*all') cat "$here/all.json" ;;
  *) cat "$here/default.json" ;;
esac
`
const AZ_AS_DOCUMENTED = `#!/bin/sh
here="\${0%/*}"
fail() { printf 'az: error: %s\\n' "$1" >&2; exit 2; }
case "$1 $2 $3" in
  "boards work-item show") what=workitem ;;
  "repos pr show") what=pr ;;
  *) fail "'$1 $2 $3' is not in the 'az' command group" ;;
esac
shift 3
id=""
while [ $# -gt 0 ]; do
  case "$1" in
    --id) [ $# -ge 2 ] || fail "argument --id: expected one argument"; id="$2"; shift ;;
    --org|--organization) case "$2" in https://dev.azure.com/*) ;; *) fail "--organization must be of the form https://dev.azure.com/<name>" ;; esac; shift ;;
    --output|-o) case "$2" in json|jsonc|none|table|tsv|yaml|yamlc) ;; *) fail "argument --output/-o: invalid choice: '$2'" ;; esac; shift ;;
    --expand) [ "$what" = workitem ] || fail "unrecognized arguments: --expand"; case "$2" in all|fields|links|none|relations) ;; *) fail "argument --expand: invalid choice: '$2'" ;; esac; shift ;;
    --open) ;;
    --detect) shift ;;
    *) fail "unrecognized arguments: $1" ;;
  esac
  shift
done
case "$id" in ''|*[!0-9]*) fail "argument --id: invalid int value: '$id'" ;; esac
cat "$here/$what.json"
`
const JIRA_WITH_COMMENTS = { key: 'OPS-7', fields: { summary: 'Rotate the signing keys', comment: { comments: [{ author: { displayName: 'Dev Two' }, body: 'Rotation has to overlap by a day.' }] } } }
const JIRA_BY_DEFAULT = { key: 'OPS-7', fields: { summary: 'Rotate the signing keys' } }
const WORK_ITEM = { id: 4312, fields: { 'System.Title': 'Export the monthly report', 'System.State': 'Active' } }
const PULL_REQUEST = { pullRequestId: 89, title: 'Export the monthly report', status: 'active' }

const asDocumented = (files: TreeFiles) => tree(standIns(files))
const through = (tools: string, root: string, args: string[]) => run(['fetch', ...args], { cwd: root, env: { TZ: 'UTC', PATH: [tools, '/usr/bin', '/bin'].join(delimiter) } })
const saved = (root: string, rel: string) => readFileSync(join(root, rel), 'utf8')

test('jira: the read is taken by a stand-in that takes only the flags the vendor documents, and the saved ticket holds its comments', NEEDS_STAND_IN, () => {
  const tools = asDocumented({ acli: ACLI_AS_DOCUMENTED, 'all.json': JIRA_WITH_COMMENTS, 'default.json': JIRA_BY_DEFAULT })
  const root = withTicket(JIRA, 'OPS-7')

  const result = through(tools, root, ['ticket', '--item', 'login-redirect'])

  assert.equal(result.stderr, '')
  assert.match(result.stdout, /^ticket OPS-7 read through jira\nsaved: work\/login-redirect\/sources\/01-2026-01-15-ticket-OPS-7-full-text\.md /)
  assert.ok(saved(root, 'work/login-redirect/sources/01-2026-01-15-ticket-OPS-7-full-text.md').includes('"body": "Rotation has to overlap by a day."'))
})

const otherwise = (program: string, args: string) => tree(pluginWith({ otherwise: `export default { program: '${program}', kinds: { tickets: { references: () => [], read: asked => ({ args: ${args} }) } } }\n` }))
const OTHERWISE = { desk: { holds: 'tickets', preset: 'otherwise' } }
const readOtherwise = (plugin: string, tools: string, root: string, args: string[]) => runIn(plugin, ['fetch', 'ticket', ...args], { cwd: root, env: { TZ: 'UTC', PATH: [tools, '/usr/bin', '/bin'].join(delimiter) } })

test('jira: a read written with a flag, a command or a second key the vendor does not document is refused by that stand-in', NEEDS_STAND_IN, () => {
  const tools = asDocumented({ acli: ACLI_AS_DOCUMENTED, 'all.json': JIRA_WITH_COMMENTS, 'default.json': JIRA_BY_DEFAULT })
  const refusal = (args: string) => readOtherwise(otherwise('acli', args), tools, estate(OTHERWISE), ['OPS-7', '--check']).stderr

  assert.equal(refusal("['jira', 'workitem', 'view', asked.id, '--json', '--all-fields']"), 'context-central fetch: acli failed: Error: unknown flag: --all-fields\n')
  assert.equal(refusal("['jira', 'issue', 'view', asked.id, '--json']"), 'context-central fetch: acli failed: Error: unknown command\n')
  assert.equal(refusal("['jira', 'workitem', 'view', asked.id, 'OPS-8', '--json']"), 'context-central fetch: acli failed: Error: accepts at most 1 arg(s), received 2\n')
})

test('jira: a read that does not ask for every field saves a ticket without its comments, which is why the preset asks', NEEDS_STAND_IN, () => {
  const tools = asDocumented({ acli: ACLI_AS_DOCUMENTED, 'all.json': JIRA_WITH_COMMENTS, 'default.json': JIRA_BY_DEFAULT })
  const root = withTicket(OTHERWISE, 'OPS-7')

  readOtherwise(otherwise('acli', "['jira', 'workitem', 'view', asked.id, '--json']"), tools, root, ['--item', 'login-redirect'])

  assert.equal(saved(root, 'work/login-redirect/sources/01-2026-01-15-ticket-OPS-7-full-text.md').includes('Rotation has to overlap'), false)
})

test('jira: a ticket the tool does not know is reported by the first line the tool wrote', NEEDS_STAND_IN, () => {
  const tools = asDocumented({ acli: ACLI_AS_DOCUMENTED, 'all.json': JIRA_WITH_COMMENTS, 'default.json': JIRA_BY_DEFAULT })

  const result = through(tools, estate(JIRA), ['ticket', 'OPS-8', '--check'])

  assert.equal(result.code, 1)
  assert.equal(result.stderr, 'context-central fetch: acli failed: Error: Issue does not exist or you do not have permission to see it.\n')
})

test('azure-devops: both reads are taken by a stand-in that takes only the flags the vendor documents, and what it printed is saved', NEEDS_STAND_IN, () => {
  const tools = asDocumented({ az: AZ_AS_DOCUMENTED, 'workitem.json': WORK_ITEM, 'pr.json': PULL_REQUEST })
  const root = withTicket(AZURE, 'AB#4312')

  const ticket = through(tools, root, ['ticket', '--item', 'login-redirect'])
  const pull = through(tools, root, ['pr', 'https://dev.azure.com/acme/Shop/_git/api/pullrequest/89', '--item', 'login-redirect'])

  assert.deepEqual([ticket.stderr, pull.stderr], ['', ''])
  assert.ok(saved(root, 'work/login-redirect/sources/01-2026-01-15-ticket-4312-full-text.md').includes('"System.Title": "Export the monthly report"'))
  assert.ok(saved(root, 'work/login-redirect/sources/02-2026-01-15-pr-89-full-text.md').includes('"pullRequestId": 89'))
})

test('azure-devops: a read written with a flag, a command, an organisation or an identifier the vendor does not document is refused by that stand-in', NEEDS_STAND_IN, () => {
  const tools = asDocumented({ az: AZ_AS_DOCUMENTED, 'workitem.json': WORK_ITEM, 'pr.json': PULL_REQUEST })
  const refusal = (args: string, reference = '4312') => readOtherwise(otherwise('az', args), tools, estate(OTHERWISE), [reference, '--check']).stderr

  assert.equal(refusal("['boards', 'work-item', 'show', '--id', asked.id, '--comments']"), 'context-central fetch: az failed: az: error: unrecognized arguments: --comments\n')
  assert.equal(refusal("['boards', 'workitem', 'show', '--id', asked.id]"), "context-central fetch: az failed: az: error: 'boards workitem show' is not in the 'az' command group\n")
  assert.equal(refusal("['repos', 'pr', 'show', '--id', asked.id, '--expand', 'all']"), 'context-central fetch: az failed: az: error: unrecognized arguments: --expand\n')
  assert.equal(refusal("['repos', 'pr', 'show', '--id', asked.id, '--org', 'acme']"), 'context-central fetch: az failed: az: error: --organization must be of the form https://dev.azure.com/<name>\n')
  assert.equal(refusal("['repos', 'pr', 'show', '--id', asked.id]", 'AB#89'), "context-central fetch: az failed: az: error: argument --id: invalid int value: 'AB#89'\n")
})
