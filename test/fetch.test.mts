import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { delimiter, join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { EXE_NAMES, NEEDS_STAND_IN, SOLO_CONFIG, acme, checkout, disposable, leftByAWrite, makeTree, run, solo, staleLock, workTree } from './helpers.mts'
import type { Env, Json, TreeFiles } from './helpers.mts'

const tree = disposable()

const GH_STUB = `#!/bin/sh
here="\${0%/*}"
printf '%s\\n' "$@" > "$here/args"
pwd -P > "$here/folder"
if [ -n "$GH_STUB_FAIL" ]; then
  printf '%s\\n' "$GH_STUB_FAIL" >&2
  exit 1
fi
case "$1 $2" in
  "pr view") cat "$here/pr.json" ;;
  "issue view") cat "$here/issue.json" ;;
  *) echo "stub gh: unexpected call" >&2; exit 2 ;;
esac
`

const PR = {
  number: 88,
  title: 'Limit the gateway',
  state: 'OPEN',
  author: { login: 'dev-one' },
  baseRefName: 'main',
  headRefName: 'feat/limit',
  url: 'https://code.acme.example/acme/api/pull/88',
  body: 'Adds a token bucket in front of every route.\n\n## Testing\n\nRan the suite.',
  files: [
    { path: 'src/limiter.js', additions: 120, deletions: 0 },
    { path: 'src/gateway.js', additions: 14, deletions: 3 },
    { path: 'test/limiter.test.js', additions: 80, deletions: 0 },
    { path: 'README.md', additions: 2, deletions: 1 },
  ],
  comments: [
    { author: { login: 'dev-two' }, body: 'What happens on deploy?', createdAt: '2026-01-12T09:30:00Z' },
    { author: { login: 'dev-one' }, body: 'The bucket resets.\n\nThat is a trap worth writing down.', createdAt: '2026-01-12T10:00:00Z' },
    { author: { login: 'dev-three' }, body: 'Orders needs twenty a minute.', createdAt: '2026-01-13T08:15:00Z' },
  ],
  reviews: [
    { author: { login: 'dev-two' }, state: 'CHANGES_REQUESTED', body: 'Keep the count across deploys.', submittedAt: '2026-01-13T11:00:00Z' },
    { author: { login: 'dev-three' }, state: 'APPROVED', body: '', submittedAt: '2026-01-14T16:45:00Z' },
  ],
}

const PR_FULL_TEXT = `# PR #88: Limit the gateway

- URL: https://code.acme.example/acme/api/pull/88
- State: OPEN
- Author: dev-one
- Branches: feat/limit -> main
- Fetched: 2026-01-15

## Body

Adds a token bucket in front of every route.

## Testing

Ran the suite.

## Comments (3)

### dev-two, 2026-01-12T09:30:00Z

What happens on deploy?

### dev-one, 2026-01-12T10:00:00Z

The bucket resets.

That is a trap worth writing down.

### dev-three, 2026-01-13T08:15:00Z

Orders needs twenty a minute.

## Reviews (2)

### dev-two, CHANGES_REQUESTED, 2026-01-13T11:00:00Z

Keep the count across deploys.

### dev-three, APPROVED, 2026-01-14T16:45:00Z

(no text)

## Changed files (4)

- src/limiter.js (+120 -0)
- src/gateway.js (+14 -3)
- test/limiter.test.js (+80 -0)
- README.md (+2 -1)
`

const ISSUE = {
  number: 41,
  title: 'Gateway drops calls',
  state: 'CLOSED',
  author: { login: 'dev-three' },
  url: 'https://code.acme.example/acme/api/issues/41',
  body: 'One call in ten never reaches api.',
  comments: [{ author: { login: 'dev-one' }, body: 'Seen on orders only.', createdAt: '2026-01-11T14:00:00Z' }],
  labels: [{ name: 'bug' }, { name: 'gateway' }],
}

const ISSUE_FULL_TEXT = `# Issue #41: Gateway drops calls

- URL: https://code.acme.example/acme/api/issues/41
- State: CLOSED
- Author: dev-three
- Labels: bug, gateway
- Fetched: 2026-01-15

## Body

One call in ten never reaches api.

## Comments (1)

### dev-one, 2026-01-11T14:00:00Z

Seen on orders only.
`

const BARE_PR = { ...PR, number: 90, title: 'Tidy', body: '', files: [{ path: 'README.md', additions: 1, deletions: 1 }], comments: [], reviews: [] }

function stubGh(pr = PR, issue = ISSUE) {
  const dir = tree(makeTree({ gh: GH_STUB, 'pr.json': pr, 'issue.json': issue }))
  chmodSync(join(dir, 'gh'), 0o755)
  return dir
}

const fetch = (root: string, gh: string, args: string[], env: Env = {}) => run(['fetch', ...args], { cwd: root, env: { TZ: 'UTC', PATH: [gh, '/usr/bin', '/bin'].join(delimiter), ...env } })
const read = (root: string, rel: string) => readFileSync(join(root, rel), 'utf8')
const ghArgs = (gh: string) => readFileSync(join(gh, 'args'), 'utf8').trimEnd().split('\n')
const sources = (root: string, item = 'PROJ-12') => readdirSync(join(root, 'work', item, 'sources'))

test('a fetched pull request is saved in full and answered with a digest', NEEDS_STAND_IN, () => {
  const root = tree(acme())

  const result = fetch(root, stubGh(), ['pr', '88', '--item', 'PROJ-12'])

  assert.equal(result.code, 0)
  assert.equal(
    result.stdout,
    'PR #88: Limit the gateway [OPEN] feat/limit -> main, 4 files, 3 comments\nsaved: work/PROJ-12/sources/02-2026-01-15-pr-88-full-text.md (771 B)\n',
  )
  assert.equal(read(root, 'work/PROJ-12/sources/02-2026-01-15-pr-88-full-text.md'), PR_FULL_TEXT)
})

test('the pull request is asked for with every field the full text needs', NEEDS_STAND_IN, () => {
  const root = tree(acme())
  const gh = stubGh()

  fetch(root, gh, ['pr', '88', '--item', 'PROJ-12'])

  assert.deepEqual(ghArgs(gh), ['pr', 'view', '88', '--json', 'number,title,state,author,baseRefName,headRefName,url,body,files,comments,reviews'])
})

test('a named repository is passed on to gh', NEEDS_STAND_IN, () => {
  const root = tree(acme())
  const gh = stubGh()

  fetch(root, gh, ['issue', '41', '--item', 'PROJ-12', '--repo', 'acme/api'])

  assert.deepEqual(ghArgs(gh), ['issue', 'view', '41', '--json', 'number,title,state,author,url,body,comments,labels', '--repo', 'acme/api'])
})

const PR_FIELDS = 'number,title,state,author,baseRefName,headRefName,url,body,files,comments,reviews'
const [WEB, API, TILL] = ['web', 'api', 'till'].map(name => ({ name }))
const WEB_KNOWN = { name: 'web', remote: 'git@github.com:acme-shop/storefront.git' }
const HERE = '.'

function serving(repos: string[] | undefined, registered: Json[] = [WEB, API, TILL], entry: { [key: string]: Json } = {}) {
  const served = { preset: 'github', ...(repos ? { repos } : {}), ...entry }
  const files = { 'till/README.md': '# till\n', 'web/src/index.js': 'export {}\n', 'work/PROJ-13/STATE.md': '---\nitem: PROJ-13\ntitle: Drop no call\nstatus: active\nticket: "#41"\n---\n# PROJ-13: Drop no call\n' }
  return tree(acme(files, { repos: registered, connections: { code: { holds: 'pull-requests', ...served }, issues: { holds: 'tickets', ...served } } }))
}

function asked(root: string, from: string, ...args: string[]) {
  const gh = stubGh()
  const result = fetch(join(root, from), gh, [...args, '--check'])
  assert.deepEqual([result.code, result.stderr], [0, ''], args.join(' '))
  const words = ghArgs(gh)
  return { read: words[2], repo: words[words.indexOf('--repo') + 1 || words.length], in: relative(root, readFileSync(join(gh, 'folder'), 'utf8').trimEnd()).split(sep).join('/') }
}

test('a bare number is read from the one repo its connection names, wherever the command is run: by the remote recorded for that repo, and with none recorded in its folder', NEEDS_STAND_IN, () => {
  const [known, unknown] = [serving(['web'], [WEB_KNOWN, API]), serving(['web'])]

  for (const spelling of ['88', '#88', 'GH-88', 'gh-88']) {
    for (const from of [HERE, 'api']) {
      assert.deepEqual(asked(known, from, 'pr', spelling), { read: spelling, repo: 'acme-shop/storefront', in: from === HERE ? '' : from }, spelling)
      assert.deepEqual(asked(unknown, from, 'pr', spelling), { read: spelling, repo: undefined, in: 'web' }, spelling)
    }
  }
})

test('where two connections of repos of their own could hold a bare ticket, it is read through the one that serves the repo the command is run in or names with --repo, then through one that names no repos, and is else refused with nothing started', NEEDS_STAND_IN, () => {
  const github = (repos?: string[]) => ({ holds: 'tickets', preset: 'github', ...(repos ? { repos } : {}) })
  const holding = (connections: { [name: string]: Json }) => tree(acme({ 'till/README.md': '# till\n', 'work/PROJ-13/STATE.md': '---\nitem: PROJ-13\ntitle: Drop no call\nstatus: active\nticket: "#41"\n---\n# PROJ-13: Drop no call\n' }, { repos: [WEB_KNOWN, { name: 'api', remote: 'git@github.com:acme-shop/api.git' }, TILL], connections }))
  const [two, three] = [holding({ shop: github(['web']), back: github(['api']) }), holding({ shop: github(['web']), any: github(), back: github(['api']) })]
  const through = (root: string, from: string, ...args: string[]) => {
    const gh = stubGh()
    const result = fetch(join(root, from), gh, ['ticket', ...args, '--check'])
    assert.equal(result.stderr, '', [from, ...args].join(' '))
    const words = ghArgs(gh)
    return [result.stdout.split(' ')[2], words[words.indexOf('--repo') + 1 || words.length]]
  }
  const gh = stubGh()
  const refusal = 'more than one connection holds tickets that #41 could be: shop, back; run this in the folder of the repo meant, or name one with --connection\n'

  for (const root of [two, three]) {
    assert.deepEqual(through(root, 'api', '#41'), ['back', 'acme-shop/api'])
    assert.deepEqual(through(root, 'web', '#41'), ['shop', 'acme-shop/storefront'])
    assert.deepEqual(through(root, 'web', '#41', '--repo', 'api'), ['back', 'acme-shop/api'])
    assert.deepEqual(through(root, 'web', '#41', '--repo', 'elsewhere/API'), ['back', 'elsewhere/API'])
    assert.deepEqual(through(root, 'api', '#41', '--connection', 'shop'), ['shop', 'acme-shop/storefront'])
  }
  assert.deepEqual(through(three, HERE, '#41'), ['any', undefined])
  assert.deepEqual(through(two, 'api', '#41', '--repo', 'elsewhere/other'), ['shop', 'elsewhere/other'])
  for (const from of [HERE, 'till']) {
    assert.deepEqual(fetch(join(two, from), gh, ['ticket', '#41', '--item', 'PROJ-12']), { code: 1, stdout: '', stderr: `context-central fetch: ${refusal}` }, from)
    assert.equal(fetch(join(two, from), gh, ['ticket', '--item', 'PROJ-13']).stderr, `context-central fetch: ${refusal}`, from)
  }
  assert.deepEqual([existsSync(join(gh, 'args')), existsSync(join(two, 'work/PROJ-13/sources'))], [false, false])
})

test('a number that no connection claims is read through the one that serves the repo at hand where every connection that holds the kind could hold it, and is else refused as before', NEEDS_STAND_IN, () => {
  for (const [typed, holds] of [['pr', 'pull-requests'], ['ticket', 'tickets']]) {
    const github = (repos?: string[]) => ({ holds, preset: 'github', ...(repos ? { repos } : {}) })
    const holding = (connections: { [name: string]: Json }) => tree(acme({ 'till/README.md': '# till\n' }, { repos: [WEB_KNOWN, { name: 'api', remote: 'git@github.com:acme-shop/api.git' }, TILL], connections }))
    const [two, three] = [holding({ shop: github(['web']), back: github(['api']) }), holding({ shop: github(['web']), any: github(), back: github(['api']) })]
    const beside = holding({ shop: github(['web']), back: github(['api']), boards: { holds, preset: 'azure-devops', org: 'acme', project: 'Shop' } })
    const through = (root: string, from: string, ...args: string[]) => {
      const gh = stubGh()
      const { stdout, stderr } = fetch(join(root, from), gh, [typed, ...args, '--check'])
      if (stderr) return stderr
      const words = ghArgs(gh)
      return [stdout.split(' ')[2], words[words.indexOf('--repo') + 1 || words.length]]
    }
    const refusal = (...names: string[]) => `context-central fetch: more than one connection holds ${holds}: ${names.join(', ')}; name one with --connection\n`

    for (const spelling of typed === 'pr' ? ['88', '#88', 'GH-88'] : ['88']) {
      for (const root of [two, three]) {
        assert.deepEqual(through(root, 'api', spelling), ['back', 'acme-shop/api'])
        assert.deepEqual(through(root, 'web/src', spelling), ['shop', 'acme-shop/storefront'])
        assert.deepEqual(through(root, 'web', spelling, '--repo', 'api'), ['back', 'acme-shop/api'])
      }
      assert.deepEqual(through(three, 'till', spelling), ['any', undefined])
      for (const from of [HERE, 'till']) assert.equal(through(two, from, spelling), refusal('shop', 'back'))
      assert.equal(through(beside, 'api', spelling), refusal('shop', 'back', 'boards'))
    }
    assert.equal(through(two, 'api', 'feat/limit'), refusal('shop', 'back'))
  }
})

test('a number that one of two connections claims by a pattern of its own is read through that one, wherever the command is run and whichever repo the other serves', NEEDS_STAND_IN, () => {
  for (const [typed, holds, spelling, pattern] of [['pr', 'pull-requests', '#88', '#\\d+'], ['ticket', 'tickets', '88', '\\d+']]) {
    const connections = { shop: { holds, preset: 'github', repos: ['web'], references: [pattern] }, back: { holds, preset: 'github', repos: ['api'] } }
    const root = tree(acme({}, { repos: [WEB_KNOWN, API], connections }))
    for (const from of [HERE, 'web', 'api']) {
      assert.equal(asked(root, from, typed, spelling).repo, 'acme-shop/storefront', `${typed} ${from}`)
      assert.equal(run(['connections', `--${typed}`, spelling], { cwd: join(root, from) }).stdout.split(' ')[0], 'shop')
    }
  }
})

test('a map made before connections reads a bare number as it did, whatever its code host holds under repos', NEEDS_STAND_IN, () => {
  for (const repos of [['acme/web'], ['web'], ['web', 'api'], { web: 1 }, 'web', null]) {
    const root = tree(acme({}, { repos: [WEB_KNOWN, API], codeHost: { type: 'github', repos } }))
    assert.deepEqual(asked(root, HERE, 'pr', '88'), { read: '88', repo: undefined, in: '' }, JSON.stringify(repos))
  }
})

test('a map made before connections reads a bare ticket through the tracker it records, wherever the command is run, and one that names its repository through that tracker only where it lists the repo or no repos are set', () => {
  for (const [repos, holds] of [[['web'], true], [null, true], [[], false], [['acme/web'], false], [[1], false], [{ web: 1 }, false], ['web', false]] as const) {
    const root = tree(acme({}, { repos: [WEB_KNOWN, API], tracker: { type: 'github', keyPatterns: [], repos: repos as Json, account: 'dana-dev' } }))
    for (const from of [HERE, 'api']) assert.match(run(['connections', '--ticket', '#41'], { cwd: join(root, from) }).stdout, /as dana-dev/, `${from} ${JSON.stringify(repos)}`)
    for (const whole of ['acme/web#41', 'https://github.com/acme/web/issues/41']) {
      const { code, stdout } = run(['connections', '--ticket', whole], { cwd: root })
      assert.deepEqual([code, stdout.includes('as dana-dev')], [0, holds], `${whole} ${JSON.stringify(repos)}`)
    }
  }
})

test('a ticket is read from the repo its connection names as a pull request is, and so is the ticket of an item that is asked for by the item alone', NEEDS_STAND_IN, () => {
  const [known, unknown] = [serving(['web'], [WEB_KNOWN, API]), serving(['web'])]
  const gh = stubGh()

  for (const spelling of ['41', '#41', 'GH-41']) assert.deepEqual(asked(known, HERE, 'ticket', spelling), { read: '41', repo: 'acme-shop/storefront', in: '' }, spelling)
  assert.equal(fetch(unknown, gh, ['ticket', '--item', 'PROJ-13']).code, 0)
  assert.deepEqual([ghArgs(gh)[2], readFileSync(join(gh, 'folder'), 'utf8')], ['41', `${join(unknown, 'web')}\n`])
  assert.deepEqual(sources(unknown, 'PROJ-13'), ['01-2026-01-15-ticket-41-full-text.md'])
})

test('where the connection names several repos a bare number is read from the one the command is run in, and from anywhere else it is refused, with nothing started and nothing saved', NEEDS_STAND_IN, () => {
  const root = serving(['web', 'api'], [WEB_KNOWN, API, TILL])
  const refusal = (reference: string) => `context-central fetch: connection code serves more than one repo (web, api), and ${reference} does not say which; run this in the folder of the one meant, name it with --repo, or give the reference as its link or <owner>/<repo>#<number>\n`
  const gh = stubGh()

  assert.deepEqual(asked(root, 'api', 'pr', '88'), { read: '88', repo: undefined, in: 'api' })
  assert.deepEqual(asked(root, 'web/src', 'pr', '88'), { read: '88', repo: 'acme-shop/storefront', in: 'web/src' })
  for (const from of [HERE, 'till']) assert.deepEqual(fetch(join(root, from), gh, ['pr', '#88', '--item', 'PROJ-12']), { code: 1, stdout: '', stderr: refusal('#88') }, from)
  assert.equal(fetch(root, gh, ['ticket', '--item', 'PROJ-13']).stderr, refusal('#41').replace('connection code', 'connection issues'))
  assert.equal(existsSync(join(gh, 'args')), false)
  assert.deepEqual([sources(root), existsSync(join(root, 'work/PROJ-13/sources'))], [['01-2026-01-09-PROJ-12-full-text.md'], false])
})

test('where the connection names no repo, or none at all in its list, the folder of the command decides, as it does for a reference that is no bare number', NEEDS_STAND_IN, () => {
  for (const root of [serving(undefined), serving([])]) assert.deepEqual(asked(root, 'till', 'pr', '88'), { read: '88', repo: undefined, in: 'till' })
  const several = serving(['web', 'api'])
  const link = 'https://github.com/acme/web/pull/88'

  assert.deepEqual(asked(several, HERE, 'pr', link), { read: link, repo: undefined, in: '' })
  assert.deepEqual(asked(several, HERE, 'pr', 'feat/limit'), { read: 'feat/limit', repo: undefined, in: '' })
  assert.deepEqual(asked(several, HERE, 'pr', 'acme/web#88'), { read: '88', repo: 'acme/web', in: '' })
})

test('--repo takes the name of a registered repo and wins over the repo a reference names, the ones the connection serves and the folder, and any other word is handed on as typed', NEEDS_STAND_IN, () => {
  const root = serving(['web', 'api'], [WEB_KNOWN, API, TILL], { org: 'acme' })

  for (const [typed, read] of [['88', '88'], ['acme/api#88', '88'], ['elsewhere/api#88', '88'], ['feat/limit', 'feat/limit']]) {
    assert.deepEqual(asked(root, 'api', 'pr', typed, '--repo', 'web'), { read, repo: 'acme-shop/storefront', in: 'api' }, typed)
    assert.deepEqual(asked(root, 'api', 'pr', typed, '--repo', 'till'), { read, repo: undefined, in: 'till' }, typed)
    assert.deepEqual(asked(root, HERE, 'pr', typed, '--repo', 'acme/shop'), { read, repo: 'acme/shop', in: '' }, typed)
  }
  assert.deepEqual(asked(root, HERE, 'pr', '88', '--repo', 'shop'), { read: '88', repo: 'shop', in: '' })
})

test('a remote that the connection cannot read is as none: on another host, on the host of its own that the connection names, or no text', NEEDS_STAND_IN, () => {
  const inItsFolder = { read: '88', repo: undefined, in: 'web' }

  for (const remote of ['https://code.acme.example/acme/web.git', [WEB_KNOWN.remote], 7, '']) assert.deepEqual(asked(serving(['web'], [{ name: 'web', remote }]), HERE, 'pr', '88'), inItsFolder, String(remote))
  assert.deepEqual(asked(serving(['web'], [WEB_KNOWN], { host: 'code.acme.example' }), HERE, 'pr', '88'), inItsFolder)
  assert.deepEqual(asked(serving(['web'], [WEB_KNOWN], { host: 'github.com' }), HERE, 'pr', '88').repo, 'github.com/acme-shop/storefront')
})

test('a repo with no remote to read and no folder on this machine is refused before anything is started, and one with a remote needs no folder', NEEDS_STAND_IN, () => {
  const gone = { name: 'gone', path: 'nowhere/gone' }
  const root = serving(['gone'], [gone])
  const gh = stubGh()
  const refused = { code: 1, stdout: '', stderr: `context-central fetch: repo gone has no remote that connection code can read and no folder at ${join(root, 'nowhere/gone')}; give the reference as its link or <owner>/<repo>#<number>\n` }

  assert.deepEqual(fetch(root, gh, ['pr', '88', '--item', 'PROJ-12']), refused)
  assert.deepEqual(fetch(root, gh, ['pr', 'acme/web#88', '--repo', 'gone', '--item', 'PROJ-12']), refused)
  assert.equal(existsSync(join(gh, 'args')), false)
  assert.equal(asked(serving(['gone'], [{ ...gone, remote: WEB_KNOWN.remote }]), HERE, 'pr', '88').repo, 'acme-shop/storefront')
})

test('in a linked work tree the folder a bare number is read in is the work tree', NEEDS_STAND_IN, () => {
  const connections = { code: { holds: 'pull-requests', preset: 'github', repos: ['solo'] } }
  const one = solo({ '.context-central/estate.json': { ...SOLO_CONFIG, connections } })
  tree(one.base)
  const linked = workTree(one, join(one.base, 'linked'))

  assert.deepEqual(asked(linked, 'src', 'pr', '88'), { read: '88', repo: undefined, in: '' })
})

test('from a linked work tree of a repo, beside the map or in it, a bare number is read as from the repo itself, by a connection of several repos and by the one of two that serves it', NEEDS_STAND_IN, () => {
  const serves = (holds: string, ...repos: string[]) => ({ holds, preset: 'github', repos })
  const connections = { code: serves('pull-requests', 'web', 'api'), shop: serves('tickets', 'web'), back: serves('tickets', 'api') }
  const settings = { contextCentral: 1, name: 'acme', repos: [WEB_KNOWN, { name: 'api', remote: 'git@github.com:acme-shop/api.git' }], connections }
  const one = checkout({ 'README.md': '# api\n' }, 'acme/api', { 'acme/estate.json': settings, 'acme/CLAUDE.md': '# Acme\n', 'acme/web/README.md': '# web\n' })
  tree(one.base)

  for (const [path, branch] of [['api-beside', 'work/one'], ['acme/api-inside', 'work/two']]) {
    const linked = workTree(one, join(one.base, path), branch)
    for (const [typed, reference, name] of [['pr', '88', 'code'], ['ticket', '#41', 'back']]) {
      const gh = stubGh()
      const read = fetch(linked, gh, [typed, reference, '--check'])
      assert.equal(read.stdout.split(' ')[2], name, `${path} ${read.stderr}`)
      assert.equal(ghArgs(gh).at(ghArgs(gh).indexOf('--repo') + 1), 'acme-shop/api')
    }
    assert.equal(run(['connections', '--ticket', '#41'], { cwd: linked }).stdout.split(' ')[0], 'back')
  }
})

test('a fetched issue is saved in full and answered with a digest', NEEDS_STAND_IN, () => {
  const root = tree(acme())

  const result = fetch(root, stubGh(), ['issue', '41', '--item', 'PROJ-12'])

  assert.equal(result.code, 0)
  assert.equal(
    result.stdout,
    'Issue #41: Gateway drops calls [CLOSED] 1 comment\nsaved: work/PROJ-12/sources/02-2026-01-15-issue-41-full-text.md (286 B)\n',
  )
  assert.equal(read(root, 'work/PROJ-12/sources/02-2026-01-15-issue-41-full-text.md'), ISSUE_FULL_TEXT)
})

test('a pull request with nothing said on it still saves cleanly', NEEDS_STAND_IN, () => {
  const root = tree(acme())

  const result = fetch(root, stubGh(BARE_PR), ['pr', '90', '--item', 'PROJ-12'])

  assert.match(result.stdout, /^PR #90: Tidy \[OPEN\] feat\/limit -> main, 1 file, 0 comments\n/)
  assert.match(
    read(root, 'work/PROJ-12/sources/02-2026-01-15-pr-90-full-text.md'),
    /## Body\n\n\(empty\)\n\n## Comments \(0\)\n\nNone\.\n\n## Reviews \(0\)\n\nNone\.\n\n## Changed files \(1\)\n\n- README\.md \(\+1 -1\)\n$/,
  )
})

test('the first source of an item is numbered 01', NEEDS_STAND_IN, () => {
  const root = tree(acme({ 'work/PROJ-9/STATE.md': '# PROJ-9: Split the portal\n' }))

  const result = fetch(root, stubGh(), ['pr', '88', '--item', 'PROJ-9'])

  assert.match(result.stdout, /saved: work\/PROJ-9\/sources\/01-2026-01-15-pr-88-full-text\.md/)
  assert.deepEqual(sources(root, 'PROJ-9'), ['01-2026-01-15-pr-88-full-text.md'])
})

test('a source is numbered one past the highest in the folder', NEEDS_STAND_IN, () => {
  const root = tree(acme({ 'work/PROJ-12/sources/09-2026-01-12-thread-full-text.md': '# A thread\n' }))

  const result = fetch(root, stubGh(), ['issue', '41', '--item', 'PROJ-12'])

  assert.match(result.stdout, /saved: work\/PROJ-12\/sources\/10-2026-01-15-issue-41-full-text\.md/)
})

test('fetching for an item that does not exist is refused before gh is asked', () => {
  const root = tree(acme())
  const gh = stubGh()

  const result = fetch(root, gh, ['pr', '88', '--item', 'PROJ-404'])

  assert.equal(result.code, 1)
  assert.equal(result.stderr, 'context-central fetch: no work item "PROJ-404"\n')
  assert.equal(existsSync(join(gh, 'args')), false)
})

test('a failing gh is reported by the first line it wrote, and nothing is saved', NEEDS_STAND_IN, () => {
  const root = tree(acme())
  const failure = 'GraphQL: Could not resolve to a PullRequest with the number of 99.\nTry again later.'

  const result = fetch(root, stubGh(), ['pr', '99', '--item', 'PROJ-12'], { GH_STUB_FAIL: failure })

  assert.equal(result.code, 1)
  assert.equal(result.stderr, 'context-central fetch: gh failed: GraphQL: Could not resolve to a PullRequest with the number of 99.\n')
  assert.deepEqual(sources(root), ['01-2026-01-09-PROJ-12-full-text.md'])
})

test('a gh that wrote a carriage return is reported by what it wrote before the first one, whether a line feed, a second carriage return or more words came after it', NEEDS_STAND_IN, () => {
  const root = tree(acme())
  const gh = stubGh()

  for (const after of ['\r\nTry again later.\r', '\r\r\nTry again later.\r\r', '\rTry again later.\r']) {
    const result = fetch(root, gh, ['pr', '99', '--item', 'PROJ-12'], { GH_STUB_FAIL: `GraphQL: Could not resolve to a PullRequest with the number of 99.${after}` })

    assert.deepEqual(result, { code: 1, stdout: '', stderr: 'context-central fetch: gh failed: GraphQL: Could not resolve to a PullRequest with the number of 99.\n' }, JSON.stringify(after))
  }
})

test('a gh that a signal ends is reported by the signal where it wrote nothing, and nothing is saved', NEEDS_STAND_IN, () => {
  const root = tree(acme())
  const gh = tree(makeTree({ gh: '#!/bin/sh\nkill -TERM $$\n' }))
  chmodSync(join(gh, 'gh'), 0o755)

  const result = fetch(root, gh, ['pr', '88', '--item', 'PROJ-12'])

  assert.deepEqual(result, { code: 1, stdout: '', stderr: 'context-central fetch: gh failed: ended by SIGTERM\n' })
  assert.deepEqual(sources(root), ['01-2026-01-09-PROJ-12-full-text.md'])
})

test('a gh that fails and wrote nothing is reported by its exit', NEEDS_STAND_IN, () => {
  const root = tree(acme())
  const gh = tree(makeTree({ gh: '#!/bin/sh\nexit 4\n' }))
  chmodSync(join(gh, 'gh'), 0o755)

  const result = fetch(root, gh, ['pr', '88', '--item', 'PROJ-12'])

  assert.deepEqual(result, { code: 1, stdout: '', stderr: 'context-central fetch: gh failed: exit 4\n' })
})

test('a machine without gh is told so', () => {
  const root = tree(acme())
  const emptyPath = tree(makeTree({}))

  const result = run(['fetch', 'pr', '88', '--item', 'PROJ-12'], { cwd: root, env: { PATH: emptyPath } })

  assert.equal(result.code, 1)
  assert.equal(result.stderr, 'context-central fetch: connection github is not read by fetch here: gh is not on PATH; install the GitHub CLI and sign in with "gh auth login".\n')
})

test('gh is started by its bare name where the file is gh.exe', EXE_NAMES, () => {
  const root = tree(acme())
  const dir = tree(makeTree({}))
  copyFileSync(process.execPath, join(dir, 'gh.exe'))

  const result = run(['fetch', 'pr', '88', '--item', 'PROJ-12'], { cwd: root, env: { PATH: dir } })

  assert.equal(result.code, 1)
  assert.match(result.stderr, /^context-central fetch: gh failed: /)
})

test('where gh.exe ends its lines with a carriage return, the first line it wrote is reported without one', EXE_NAMES, () => {
  const root = tree(acme())
  const dir = tree(makeTree({}))
  copyFileSync(process.execPath, join(dir, 'gh.exe'))

  const result = run(['fetch', 'pr', '88', '--item', 'PROJ-12'], { cwd: root, env: { PATH: dir } })

  assert.match(result.stderr, /^context-central fetch: gh failed: [^\r\n]+\n$/)
})

test('a fetch needs a kind, a reference and an item', () => {
  const root = tree(acme())
  const gh = stubGh()

  for (const args of [['pr', '88'], ['pr', '--item', 'PROJ-12'], ['thread', '88', '--item', 'PROJ-12'], ['--item', 'PROJ-12']]) {
    assert.equal(fetch(root, gh, args).code, 2, args.join(' '))
  }
  assert.equal(existsSync(join(gh, 'args')), false)
})

test('a file in sources named by its date does not count as a number', NEEDS_STAND_IN, () => {
  const root = tree(
    acme({
      'work/PROJ-12/sources/07-2026-01-12-thread-full-text.md': '# A thread\n',
      'work/PROJ-12/sources/2026-01-13-loose-notes.md': '# Loose notes\n',
    }),
  )

  const result = fetch(root, stubGh(), ['pr', '88', '--item', 'PROJ-12'])

  assert.match(result.stdout, /saved: work\/PROJ-12\/sources\/08-2026-01-15-pr-88-full-text\.md/)
})

test('headings, code fences and indentation in what people wrote are saved as written', NEEDS_STAND_IN, () => {
  const root = tree(acme())
  const body = '    npm test\n\n# Why\n\n```sh\n## not a heading\n```\n'
  const comment = { author: { login: 'dev-two' }, body: '  - an indented point\n  - another', createdAt: '2026-01-12T09:30:00Z' }

  fetch(root, stubGh({ ...BARE_PR, body, comments: [comment] }), ['pr', '90', '--item', 'PROJ-12'])

  const saved = read(root, 'work/PROJ-12/sources/02-2026-01-15-pr-90-full-text.md')
  assert.ok(saved.includes('## Body\n\n    npm test\n\n# Why\n\n```sh\n## not a heading\n```\n\n## Comments (1)\n'))
  assert.ok(saved.includes('### dev-two, 2026-01-12T09:30:00Z\n\n  - an indented point\n  - another\n\n## Reviews (0)\n'))
})

test('a flag fetch does not know is wrong usage, said in one line', () => {
  const root = tree(acme())
  const gh = stubGh()

  const result = fetch(root, gh, ['pr', '88', '--item', 'PROJ-12', '--web'])

  assert.equal(result.code, 2)
  assert.match(result.stderr, /^context-central fetch: Unknown option '--web'.*\n$/)
  assert.equal(existsSync(join(gh, 'args')), false)
})

test('an item kept as a single note gets a sources folder beside it', NEEDS_STAND_IN, () => {
  const root = tree(acme({ 'work/PROJ-7.md': '# PROJ-7: Retire the old portal\n' }))

  const result = fetch(root, stubGh(), ['issue', '41', '--item', 'PROJ-7'])

  assert.match(result.stdout, /saved: work\/PROJ-7\/sources\/01-2026-01-15-issue-41-full-text\.md/)
  assert.deepEqual(sources(root, 'PROJ-7'), ['01-2026-01-15-issue-41-full-text.md'])
})

test('a fetch is refused in plain words when a file stands where the sources folder would go', NEEDS_STAND_IN, () => {
  const root = tree(acme({ 'work/PROJ-13/STATE.md': '# PROJ-13\n', 'work/PROJ-13/sources': 'a file\n' }))

  const result = fetch(root, stubGh(), ['pr', '88', '--item', 'PROJ-13'])

  assert.deepEqual(result, { code: 1, stdout: '', stderr: 'context-central fetch: work/PROJ-13/sources is a file, not a folder, so nothing can be written under it\n' })
})

const SHEET = '---\nresearch: gateway-limits\n---\n# How the gateway limits a shop\n'
const withResearch = (files: TreeFiles = {}, settings: { [key: string]: Json } = {}) => tree(acme({ 'research/gateway-limits/index.md': SHEET, ...files }, settings))
const opened = (root: string, label: string) => run(['research', 'open', 'gateway-limits'], { cwd: root, env: { TZ: 'UTC' } }).stdout.split('\n').find(line => line.startsWith(`${label}:`))

test('a pull request fetched for a research with no item is saved in full in the sources of the research, and research open then gives the next number', NEEDS_STAND_IN, () => {
  const root = withResearch()

  const result = fetch(root, stubGh(), ['pr', '88', '--research', 'gateway-limits'])

  assert.deepEqual(result, { code: 0, stdout: 'PR #88: Limit the gateway [OPEN] feat/limit -> main, 4 files, 3 comments\nsaved: research/gateway-limits/sources/01-2026-01-15-pr-88-full-text.md (771 B)\n', stderr: '' })
  assert.equal(read(root, 'research/gateway-limits/sources/01-2026-01-15-pr-88-full-text.md'), PR_FULL_TEXT)
  assert.equal(opened(root, 'sources'), 'sources: 1 saved; the next is 02')
  assert.deepEqual(sources(root), ['01-2026-01-09-PROJ-12-full-text.md'])
})

test('a second fetch for a research takes the next number, and a ticket is saved as a pull request is', NEEDS_STAND_IN, () => {
  const root = withResearch({ 'research/gateway-limits/sources/04-2026-01-14-chat-retries-full-text.md': '# Retries\n' })

  const result = fetch(root, stubGh(), ['issue', '41', '--research', 'Gateway-Limits'])

  assert.deepEqual(result, { code: 0, stdout: 'Issue #41: Gateway drops calls [CLOSED] 1 comment\nsaved: research/gateway-limits/sources/05-2026-01-15-issue-41-full-text.md (286 B)\n', stderr: '' })
  assert.equal(read(root, 'research/gateway-limits/sources/05-2026-01-15-issue-41-full-text.md'), ISSUE_FULL_TEXT)
  assert.equal(opened(root, 'sources'), 'sources: 2 saved; the next is 06')
})

test("a fetch for a research saves under the folder the estate names for its researches", NEEDS_STAND_IN, () => {
  const root = tree(acme({ 'findings/gateway-limits/index.md': SHEET }, { researchDir: 'findings' }))

  const result = fetch(root, stubGh(), ['pr', '88', '--research', 'gateway-limits'])

  assert.equal(result.stdout.split('\n')[1], 'saved: findings/gateway-limits/sources/01-2026-01-15-pr-88-full-text.md (771 B)')
  assert.equal(read(root, 'findings/gateway-limits/sources/01-2026-01-15-pr-88-full-text.md'), PR_FULL_TEXT)
})

test('the hundredth source is numbered 100, for a research and for an item', NEEDS_STAND_IN, () => {
  const root = withResearch({ 'research/gateway-limits/sources/99-2026-01-14-chat-full-text.md': '# Chat\n', 'work/PROJ-12/sources/99-2026-01-12-thread-full-text.md': '# A thread\n' })

  assert.equal(fetch(root, stubGh(), ['pr', '88', '--research', 'gateway-limits']).stdout.split('\n')[1], 'saved: research/gateway-limits/sources/100-2026-01-15-pr-88-full-text.md (771 B)')
  assert.equal(fetch(root, stubGh(), ['pr', '88', '--item', 'PROJ-12']).stdout.split('\n')[1], 'saved: work/PROJ-12/sources/100-2026-01-15-pr-88-full-text.md (771 B)')
  assert.equal(fetch(root, stubGh(), ['issue', '41', '--item', 'PROJ-12']).stdout.split('\n')[1], 'saved: work/PROJ-12/sources/101-2026-01-15-issue-41-full-text.md (286 B)')
})

test('a folder whose sources reach 999 takes no more, for a research and for an item, and nothing is saved', NEEDS_STAND_IN, () => {
  const root = withResearch({ 'research/gateway-limits/sources/999-2026-01-14-chat-full-text.md': '# Chat\n', 'work/PROJ-12/sources/999-2026-01-12-thread-full-text.md': '# A thread\n' })

  assert.deepEqual(fetch(root, stubGh(), ['pr', '88', '--research', 'gateway-limits']), { code: 1, stdout: '', stderr: 'context-central fetch: research/gateway-limits/sources holds 999 numbered sources, and no number is left\n' })
  assert.deepEqual(fetch(root, stubGh(), ['pr', '88', '--item', 'PROJ-12']), { code: 1, stdout: '', stderr: 'context-central fetch: work/PROJ-12/sources holds 999 numbered sources, and no number is left\n' })
  assert.deepEqual(readdirSync(join(root, 'research/gateway-limits/sources')), ['999-2026-01-14-chat-full-text.md'])
  assert.deepEqual(sources(root), ['01-2026-01-09-PROJ-12-full-text.md', '999-2026-01-12-thread-full-text.md'])
  assert.deepEqual(leftByAWrite(root), [])
})

test('fetching for a research that is not there is refused before gh is asked, with the researches the map holds', () => {
  const root = withResearch()
  const gh = stubGh()

  const result = fetch(root, gh, ['pr', '88', '--research', 'retries'])

  assert.deepEqual(result, { code: 1, stdout: '', stderr: 'context-central fetch: no research "retries" in this map. Its researches: gateway-limits.\n' })
  assert.equal(existsSync(join(gh, 'args')), false)
  assert.equal(existsSync(join(root, 'research/retries')), false)
})

test('fetching for a research that has a work item is refused before gh is asked, since its ticket or pull request is saved with the item', () => {
  const root = withResearch({ 'research/gateway-limits/index.md': SHEET.replace('---\n#', 'item: PROJ-12\n---\n#') })
  const gh = stubGh()

  const result = fetch(root, gh, ['pr', '88', '--research', 'gateway-limits'])

  assert.deepEqual(result, { code: 1, stdout: '', stderr: 'context-central fetch: research gateway-limits belongs to work item PROJ-12: its ticket or pull request is saved with --item PROJ-12\n' })
  assert.equal(existsSync(join(gh, 'args')), false)
  assert.equal(existsSync(join(root, 'research/gateway-limits/sources')), false)
})

test("fetching for a research is refused where research's folder is not the plugin's to use", () => {
  const root = tree(acme({ 'scratch/research/gateway-limits/index.md': SHEET }, { researchDir: 'scratch/research' }))
  const gh = stubGh()

  const result = fetch(root, gh, ['pr', '88', '--research', 'gateway-limits'])

  assert.deepEqual(result, { code: 1, stdout: '', stderr: 'context-central fetch: scratch/research is under a leftAlone entry, so it holds no research: name another folder with "researchDir" in estate.json\n' })
  assert.equal(existsSync(join(gh, 'args')), false)
})

test('a fetch takes one of an item, a research and a check, and for a research it needs a reference', () => {
  const root = withResearch()
  const gh = stubGh()
  const usage = 'context-central fetch: expected: fetch ticket|pr <reference> --item <item> [--connection <name>] [--repo <repo>], or fetch page <address> --item <item>, or --research <name> in place of --item to save into a research that has no item, or --check to try the read and save nothing\n'

  for (const args of [['pr', '88', '--item', 'PROJ-12', '--research', 'gateway-limits'], ['pr', '88', '--research', 'gateway-limits', '--check'], ['pr', '88', '--item', 'PROJ-12', '--check'], ['ticket', '--research', 'gateway-limits'], ['pr', '88']]) {
    assert.deepEqual(fetch(root, gh, args), { code: 2, stdout: '', stderr: usage }, args.join(' '))
  }
  assert.equal(existsSync(join(gh, 'args')), false)
})

const GH_WITH_ACCOUNTS = `#!/bin/sh
here="\${0%/*}"
case "$1 $2" in
  "auth status") cat "$here/status"; exit 0 ;;
  "auth token")
    printf '%s\\n' "$@" > "$here/asked"
    if [ -f "$here/held" ]; then echo word-for-the-pinned-account; exit 0; fi
    exit 1 ;;
esac
printf '%s\\n' "$@" > "$here/args"
for name in GH_TOKEN GH_ENTERPRISE_TOKEN; do
  eval "value=\\$$name"
  if [ -n "$value" ]; then echo "a token was passed in $name" >> "$here/token"; fi
done
cat "$here/pr.json"
`
const ONE_HOST = ['github.com', '  ✓ Logged in to github.com account dev-one (keyring)', '  - Active account: true', ''].join('\n')
const TWO_HOSTS = [
  'github.com',
  '  ✓ Logged in to github.com account alice (keyring)',
  '  - Active account: true',
  'code.acme.example',
  '  ✓ Logged in to code.acme.example account bob (keyring)',
  '  - Active account: true',
  '  ✓ Logged in to code.acme.example account alice (keyring)',
  '  - Active account: false',
  '',
].join('\n')
const pinnedTo = (account: string, entry: { [key: string]: string } = {}) => ({ connections: { code: { holds: 'pull-requests', preset: 'github', account, ...entry } } })
const told = (gh: string, file: string) => (existsSync(join(gh, file)) ? readFileSync(join(gh, file), 'utf8').trimEnd().split('\n') : null)

function ghWithAccounts(status: string, held: boolean) {
  const dir = tree(makeTree({ gh: GH_WITH_ACCOUNTS, 'pr.json': PR, status, ...(held ? { held: '' } : {}) }))
  chmodSync(join(dir, 'gh'), 0o755)
  return dir
}

test("the pinned account's token is asked of gh by name, and the pull request is read with it", NEEDS_STAND_IN, () => {
  const root = tree(acme({}, pinnedTo('acme-bot')))
  const gh = ghWithAccounts(ONE_HOST, true)

  const result = fetch(root, gh, ['pr', '88', '--check'])

  assert.equal(result.code, 0)
  assert.deepEqual(told(gh, 'asked'), ['auth', 'token', '--user', 'acme-bot'])
  assert.deepEqual(told(gh, 'token'), ['a token was passed in GH_TOKEN'])
})

test('a host the connection names is named to gh, and one that is not on GitHub\'s own domains takes the token under the enterprise variable', NEEDS_STAND_IN, () => {
  for (const [host, passed] of [['acme.ghe.com', 'a token was passed in GH_TOKEN'], ['code.acme.example', 'a token was passed in GH_ENTERPRISE_TOKEN']]) {
    const gh = ghWithAccounts(ONE_HOST, true)

    fetch(tree(acme({}, pinnedTo('acme-bot', { host }))), gh, ['pr', '88', '--check'])

    assert.deepEqual(told(gh, 'asked'), ['auth', 'token', '--user', 'acme-bot', '--hostname', host], host)
    assert.deepEqual(told(gh, 'token'), [passed], host)
  }
})

test('an account that is active on another host only is not the one gh runs as on the connection\'s host', NEEDS_STAND_IN, () => {
  const root = tree(acme({}, pinnedTo('alice', { host: 'code.acme.example' })))
  const gh = ghWithAccounts(TWO_HOSTS, false)

  const result = fetch(root, gh, ['pr', '88', '--check'])

  assert.deepEqual(result, {
    code: 1,
    stdout: '',
    stderr:
      'context-central fetch: connection code is pinned to alice, and gh does not run as it here; sign alice in with gh auth login --hostname code.acme.example; that makes it the active account, and gh auth switch --hostname code.acme.example --user bob puts bob back\n',
  })
  assert.equal(told(gh, 'args'), null)
})

test('with no token from gh, the read goes ahead where the pinned account is the active one on the connection\'s host', NEEDS_STAND_IN, () => {
  const root = tree(acme({}, pinnedTo('bob', { host: 'code.acme.example' })))
  const gh = ghWithAccounts(TWO_HOSTS, false)

  const result = fetch(root, gh, ['pr', '88', '--check'])

  assert.equal(result.code, 0)
  assert.equal(told(gh, 'token'), null)
})

test('nothing is read or saved for an item whose folder notNodes lists', NEEDS_STAND_IN, () => {
  const root = tree(acme({ 'work/arch.md': '# arch: The archive\n', 'work/arch/kept.md': '# Kept\n' }, { notNodes: ['work/arch'] }))
  const gh = stubGh()

  const result = fetch(root, gh, ['pr', '88', '--item', 'arch'])

  assert.deepEqual(result, { code: 1, stdout: '', stderr: 'context-central fetch: work/arch is under a notNodes entry, so nothing is saved there for arch\n' })
  assert.equal(existsSync(join(gh, 'args')), false)
  assert.deepEqual(readdirSync(join(root, 'work/arch')), ['kept.md'])
})

test('fetch takes the map lock to save what it read: one thirty seconds old is taken over, and nothing but the source is left', NEEDS_STAND_IN, () => {
  const root = tree(acme())
  staleLock(root)

  const result = fetch(root, stubGh(), ['pr', '88', '--item', 'PROJ-12'])

  assert.equal(result.stderr, '')
  assert.equal(result.code, 0)
  assert.deepEqual(sources(root), ['01-2026-01-09-PROJ-12-full-text.md', '02-2026-01-15-pr-88-full-text.md'])
  assert.deepEqual(leftByAWrite(root), [])
})
