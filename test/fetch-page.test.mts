import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import { EXE_NAMES, NEEDS_STAND_IN, acme, disposable, makeTree, notOnWindows, run } from './helpers.mts'
import type { Env, TreeFiles } from './helpers.mts'

const tree = disposable()

const CURL = `#!/bin/sh
here="\${0%/*}"
{ printf '%s\\n' "$@"; printf '%s\\n' '=='; } >> "$here/args"
asked=no
for last; do [ "$last" = "-w" ] && asked=yes; done
key=$(printf '%s' "$last" | tr -c 'A-Za-z0-9' '_')
if [ -f "$here/$key.fail" ]; then
  cat "$here/$key.fail" >&2
  exit "$(cat "$here/$key.exit")"
fi
if [ -f "$here/$key.raw" ]; then
  cat "$here/$key.raw"
  exit 0
fi
if [ ! -f "$here/$key.body" ]; then
  echo "stub curl: no page for $last" >&2
  exit 2
fi
cat "$here/$key.body"
if [ "$asked" = yes ]; then
  printf '\\n%s\\n%s\\n%s\\n' "$(cat "$here/$key.status")" "$(cat "$here/$key.kind")" "$(cat "$here/$key.moved")"
fi
`

type Page = { status?: string, kind?: string, moved?: string, body?: string }

const LIMITS = 'https://docs.acme.example/guide/limits'
const BODY = '# Limits\n\nEach shop gets 60 calls a minute.\n\n## Why\n\nA script made forty calls a second.\n'
const SAVED = `# Page docs.acme.example/guide/limits

- Address: https://docs.acme.example/guide/limits
- Kind: text/markdown; charset=utf-8
- Fetched: 2026-01-15

# Limits

Each shop gets 60 calls a minute.

## Why

A script made forty calls a second.
`
const SHEET = '---\nresearch: gateway-limits\n---\n# How the gateway limits a shop\n'
const USAGE = 'context-central fetch: expected: fetch ticket|pr <reference> --item <item> [--connection <name>] [--repo <repo>], or fetch page <address> --item <item>, or --research <name> in place of --item to save into a research that has no item, or --check to try the read and save nothing\n'

const keyOf = (address: string) => address.replace(/[^A-Za-z0-9]/g, '_')

function web(pages: Record<string, Page> = { [LIMITS]: { body: BODY } }) {
  const files: TreeFiles = { curl: CURL }
  for (const [address, { status = '200', kind = 'text/markdown; charset=utf-8', moved = '', body = '' }] of Object.entries(pages)) {
    Object.assign(files, { [`${keyOf(address)}.status`]: status, [`${keyOf(address)}.kind`]: kind, [`${keyOf(address)}.moved`]: moved, [`${keyOf(address)}.body`]: body })
  }
  const dir = tree(makeTree(files))
  chmodSync(join(dir, 'curl'), 0o755)
  return dir
}

const withResearch = (files: TreeFiles = {}) => tree(acme({ 'research/gateway-limits/index.md': SHEET, ...files }))
const page = (root: string, curl: string, args: string[], env: Env = {}) => run(['fetch', 'page', ...args], { cwd: root, env: { TZ: 'UTC', PATH: [curl, '/usr/bin', '/bin'].join(delimiter), ...env } })
const read = (root: string, rel: string) => readFileSync(join(root, rel), 'utf8')
const starts = (curl: string) => readFileSync(join(curl, 'args'), 'utf8').split('==\n').filter(Boolean).map(start => start.trimEnd().split('\n'))
const sources = (root: string, folder: string) => readdirSync(join(root, folder, 'sources'))
const opened = (root: string, label: string) => run(['research', 'open', 'gateway-limits'], { cwd: root, env: { TZ: 'UTC' } }).stdout.split('\n').find(line => line.startsWith(`${label}:`))

test('a page is saved in full in the sources of a research, under a head of its address, its kind and the day, and answered with what it is and where it went', NEEDS_STAND_IN, () => {
  const root = withResearch()

  const result = page(root, web(), [LIMITS, '--research', 'gateway-limits'])

  assert.deepEqual(result, { code: 0, stdout: 'Page docs.acme.example/guide/limits: text/markdown, 7 lines\nsaved: research/gateway-limits/sources/01-2026-01-15-page-docs.acme.example-guide-limits-full-text.md (238 B)\n', stderr: '' })
  assert.equal(read(root, 'research/gateway-limits/sources/01-2026-01-15-page-docs.acme.example-guide-limits-full-text.md'), SAVED)
  assert.equal(opened(root, 'sources'), 'sources: 1 saved; the next is 02')
})

test('curl is started once, with no settings file of a person, no range read out of brackets, https alone, a limit of thirty seconds, a line that asks for Markdown first, and the address as its last word', NEEDS_STAND_IN, () => {
  const curl = web()

  page(withResearch(), curl, [LIMITS, '--research', 'gateway-limits'])

  assert.deepEqual(starts(curl), [['-q', '-g', '-sS', '--proto', '=https', '--max-time', '30', '-H', 'Accept: text/markdown, text/plain;q=0.9, text/html;q=0.8, */*;q=0.1', '-w', '\\n%{http_code}\\n%{content_type}\\n%{redirect_url}\\n', LIMITS]])
})

test('a page is saved with a work item, numbered one past the highest of its sources', NEEDS_STAND_IN, () => {
  const root = tree(acme())

  const result = page(root, web(), [LIMITS, '--item', 'PROJ-12'])

  assert.equal(result.stdout.split('\n')[1], 'saved: work/PROJ-12/sources/02-2026-01-15-page-docs.acme.example-guide-limits-full-text.md (238 B)')
  assert.equal(read(root, 'work/PROJ-12/sources/02-2026-01-15-page-docs.acme.example-guide-limits-full-text.md'), SAVED)
})

test('with --check a page is read and nothing is saved', NEEDS_STAND_IN, () => {
  const root = withResearch()

  const result = page(root, web(), [LIMITS, '--check'])

  assert.deepEqual(result, { code: 0, stdout: 'ok: page docs.acme.example/guide/limits read (89 B, text/markdown)\n', stderr: '' })
  assert.equal(existsSync(join(root, 'research/gateway-limits/sources')), false)
  assert.deepEqual(sources(root, 'work/PROJ-12'), ['01-2026-01-09-PROJ-12-full-text.md'])
})

test('an address with a letter outside ASCII, a query and a part after a hash is handed to curl in plain letters with the hash part left off, and the file is named in plain letters', NEEDS_STAND_IN, () => {
  const root = withResearch()
  const curl = web({ 'https://xn--bcher-kva.acme.example/%C3%A9?shop=1': { body: BODY } })

  const result = page(root, curl, ['https://bücher.acme.example/é?shop=1#why', '--research', 'gateway-limits'])

  assert.equal(result.stdout.split('\n')[0], 'Page xn--bcher-kva.acme.example/%C3%A9: text/markdown, 7 lines')
  assert.equal(starts(curl)[0].at(-1), 'https://xn--bcher-kva.acme.example/%C3%A9?shop=1')
  assert.deepEqual(sources(root, 'research/gateway-limits'), ['01-2026-01-15-page-xn--bcher-kva.acme.example-C3-A9-full-text.md'])
  assert.match(read(root, 'research/gateway-limits/sources/01-2026-01-15-page-xn--bcher-kva.acme.example-C3-A9-full-text.md'), /^# Page xn--bcher-kva\.acme\.example\/%C3%A9\n\n- Address: https:\/\/xn--bcher-kva\.acme\.example\/%C3%A9\?shop=1\n/)
})

test('a text that came with carriage returns and blank lines at its end is saved with line feeds and one line end, and nothing else in it changes', NEEDS_STAND_IN, () => {
  const root = withResearch()
  const curl = web({ [LIMITS]: { kind: 'text/plain', body: '  Each shop gets 60 calls a minute.\r\n\r\n\tA call over it is refused.\r\n\r\n\r\n' } })

  const result = page(root, curl, [LIMITS, '--research', 'gateway-limits'])

  assert.equal(result.stdout.split('\n')[0], 'Page docs.acme.example/guide/limits: text/plain, 3 lines')
  assert.equal(read(root, 'research/gateway-limits/sources/01-2026-01-15-page-docs.acme.example-guide-limits-full-text.md'), '# Page docs.acme.example/guide/limits\n\n- Address: https://docs.acme.example/guide/limits\n- Kind: text/plain\n- Fetched: 2026-01-15\n\n  Each shop gets 60 calls a minute.\n\n\tA call over it is refused.\n')
})

test('the name of the file is cut at eighty characters of the address, and the address is whole in the head', NEEDS_STAND_IN, () => {
  const root = withResearch()
  const long = `https://docs.acme.example/${'guide/'.repeat(20)}limits`
  const curl = web({ [long]: { body: BODY } })

  page(root, curl, [long, '--research', 'gateway-limits'])

  assert.deepEqual(sources(root, 'research/gateway-limits'), ['01-2026-01-15-page-docs.acme.example-guide-guide-guide-guide-guide-guide-guide-guide-guide-guide-gu-full-text.md'])
  assert.equal(read(root, 'research/gateway-limits/sources/01-2026-01-15-page-docs.acme.example-guide-guide-guide-guide-guide-guide-guide-guide-guide-guide-gu-full-text.md').split('\n')[2], `- Address: ${long}`)
})

test('a name that the cut would leave on a dash loses the dash', NEEDS_STAND_IN, () => {
  const root = withResearch()
  const long = `https://docs10.acme.example/${'guide/'.repeat(20)}limits`

  page(root, web({ [long]: { body: BODY } }), [long, '--research', 'gateway-limits'])

  assert.deepEqual(sources(root, 'research/gateway-limits'), ['01-2026-01-15-page-docs10.acme.example-guide-guide-guide-guide-guide-guide-guide-guide-guide-guide-full-text.md'])
})

test('where the site names no kind and the bytes are text, the page is kept and its kind is written as not said', NEEDS_STAND_IN, () => {
  const root = withResearch()

  const result = page(root, web({ [LIMITS]: { kind: '', body: BODY } }), [LIMITS, '--research', 'gateway-limits'])

  assert.equal(result.stdout.split('\n')[0], 'Page docs.acme.example/guide/limits: not said, 7 lines')
  assert.equal(read(root, 'research/gateway-limits/sources/01-2026-01-15-page-docs.acme.example-guide-limits-full-text.md').split('\n')[3], '- Kind: not said')
})

test('one address read twice is saved twice, each under its own number', NEEDS_STAND_IN, () => {
  const root = withResearch()
  const curl = web()

  page(root, curl, [LIMITS, '--research', 'gateway-limits'])
  page(root, curl, [LIMITS, '--research', 'gateway-limits'])

  assert.deepEqual(sources(root, 'research/gateway-limits'), ['01-2026-01-15-page-docs.acme.example-guide-limits-full-text.md', '02-2026-01-15-page-docs.acme.example-guide-limits-full-text.md'])
})

test('fetch page needs an address and one of an item, a research and a check, and takes no connection and no repo', () => {
  const root = withResearch()
  const curl = web()

  for (const args of [[LIMITS], ['--research', 'gateway-limits'], [LIMITS, 'again', '--check'], [LIMITS, '--item', 'PROJ-12', '--check'], [LIMITS, '--research', 'gateway-limits', '--connection', 'github'], [LIMITS, '--check', '--repo', 'api']]) {
    assert.deepEqual(page(root, curl, args), { code: 2, stdout: '', stderr: USAGE }, args.join(' '))
  }
  assert.equal(existsSync(join(curl, 'args')), false)
})

test('a page for a research that has a work item is refused before curl is started, since it is saved with the item', () => {
  const root = withResearch({ 'research/gateway-limits/index.md': SHEET.replace('---\n#', 'item: PROJ-12\n---\n#') })
  const curl = web()

  const result = page(root, curl, [LIMITS, '--research', 'gateway-limits'])

  assert.deepEqual(result, { code: 1, stdout: '', stderr: 'context-central fetch: research gateway-limits belongs to work item PROJ-12: a page for it is saved with --item PROJ-12\n' })
  assert.equal(existsSync(join(curl, 'args')), false)
})

test('a page for an item or a research that is not there is refused before curl is started', () => {
  const root = withResearch()
  const curl = web()

  assert.equal(page(root, curl, [LIMITS, '--item', 'PROJ-404']).stderr, 'context-central fetch: no work item "PROJ-404"\n')
  assert.equal(page(root, curl, [LIMITS, '--research', 'retries']).stderr, 'context-central fetch: no research "retries" in this map. Its researches: gateway-limits.\n')
  assert.equal(existsSync(join(curl, 'args')), false)
})

const refusedOutright = (address: string) => run(['fetch', 'page', address, '--check'], { cwd: withResearch(), env: { PATH: tree(makeTree({})) } })
const saying = (what: string) => ({ code: 1, stdout: '', stderr: `context-central fetch: ${what}\n` })

test('an address that is not https is refused, whether it names another scheme, no scheme or nothing after it', () => {
  for (const address of ['http://docs.acme.example/guide', 'ftp://docs.acme.example/guide', 'file:///etc/hosts', 'docs.acme.example/guide', 'https://']) {
    assert.deepEqual(refusedOutright(address), saying(`fetch page reads an https address, and "${address}" is not one`), address)
  }
})

test('a refused address is said back cut at eighty characters', () => {
  const result = refusedOutright(`http://docs.acme.example/${'guide/'.repeat(40)}`)

  assert.equal(result.stderr, 'context-central fetch: fetch page reads an https address, and "http://docs.acme.example/guide/guide/guide/guide/guide/guide/guide/guide/guide/g" is not one\n')
})

test('an address with a space or a control character in it is refused as more than one word', () => {
  for (const address of ['https://docs.acme.example/a b', 'https://docs.acme.example/a\tb', 'https://docs.acme.example/a\u0007b']) {
    assert.deepEqual(refusedOutright(address), saying('an address is one word, with no space in it'), JSON.stringify(address))
  }
})

test('an address that carries a user name or a password is refused', () => {
  for (const address of ['https://dev:secret@docs.acme.example/guide', 'https://dev@docs.acme.example/guide']) {
    assert.deepEqual(refusedOutright(address), saying('"docs.acme.example" is given with a user name or a password, which fetch page does not send'), address)
  }
})

test('an address that names this machine is refused, under each name a hosts file gives it, in capitals, with a port, as a host under it and with a closing dot', () => {
  assert.deepEqual(refusedOutright('https://localhost/'), saying('"localhost" is this machine, which fetch page does not read'))
  assert.deepEqual(refusedOutright('https://LOCALHOST:8443/guide'), saying('"localhost" is this machine, which fetch page does not read'))
  assert.deepEqual(refusedOutright('https://api.localhost/guide'), saying('"api.localhost" is this machine, which fetch page does not read'))
  assert.deepEqual(refusedOutright('https://api.localhost./guide'), saying('"api.localhost." is this machine, which fetch page does not read'))
  assert.deepEqual(refusedOutright('https://localhost.localdomain/guide'), saying('"localhost.localdomain" is this machine, which fetch page does not read'))
  assert.deepEqual(refusedOutright('https://localhost6.localdomain6/guide'), saying('"localhost6.localdomain6" is this machine, which fetch page does not read'))
  assert.deepEqual(refusedOutright('https://localhost4.localdomain4/guide'), saying('"localhost4.localdomain4" is this machine, which fetch page does not read'))
})

test('an address whose host is a number is refused, however the number is written', () => {
  assert.deepEqual(refusedOutright('https://127.0.0.1/'), saying('"127.0.0.1" is a number and not a named host'))
  assert.deepEqual(refusedOutright('https://2130706433/'), saying('"127.0.0.1" is a number and not a named host'))
  assert.deepEqual(refusedOutright('https://0x7f.1/'), saying('"127.0.0.1" is a number and not a named host'))
  assert.deepEqual(refusedOutright('https://192.168.1.1/guide'), saying('"192.168.1.1" is a number and not a named host'))
  assert.deepEqual(refusedOutright('https://[::1]/'), saying('"[::1]" is a number and not a named host'))
})

test('an address whose host has no dot in its name is refused, with a dot at its end or at its start or with neither', () => {
  assert.deepEqual(refusedOutright('https://intranet/wiki'), saying('"intranet" has no dot in its name, so it is a host of a network of your own, which fetch page does not read'))
  assert.deepEqual(refusedOutright('https://intranet./wiki'), saying('"intranet." has no dot in its name, so it is a host of a network of your own, which fetch page does not read'))
  assert.deepEqual(refusedOutright('https://.intranet/wiki'), saying('".intranet" has no dot in its name, so it is a host of a network of your own, which fetch page does not read'))
})

test('a refused address starts nothing and saves nothing', NEEDS_STAND_IN, () => {
  const root = withResearch()
  const curl = web()

  for (const address of ['http://docs.acme.example/guide', 'https://docs.acme.example/a b', 'https://dev@docs.acme.example/guide', 'https://localhost/', 'https://127.0.0.1/', 'https://intranet/wiki']) {
    assert.equal(page(root, curl, [address, '--research', 'gateway-limits']).code, 1, address)
  }
  assert.equal(existsSync(join(curl, 'args')), false)
  assert.equal(existsSync(join(root, 'research/gateway-limits/sources')), false)
})

const OVER = 'https://docs.acme.example/guide/limits/overview'
const NAMED = 'research/gateway-limits/sources/01-2026-01-15-page-docs.acme.example-guide-limits-full-text.md'
const forResearch = (curl: string, address = LIMITS) => page(withResearch(), curl, [address, '--research', 'gateway-limits'])
const with1 = (file: string, content: string | Buffer, curl = web()) => (writeFileSync(join(curl, `${keyOf(LIMITS)}.${file}`), content), curl)
const lastWords = (curl: string) => starts(curl).map(start => start.at(-1))

test('a machine without curl is told so, and nothing is saved', () => {
  const root = withResearch()

  const result = run(['fetch', 'page', LIMITS, '--research', 'gateway-limits'], { cwd: root, env: { PATH: tree(makeTree({})) } })

  assert.deepEqual(result, saying('a page is not read here: curl is not on PATH'))
  assert.equal(existsSync(join(root, 'research/gateway-limits/sources')), false)
})

test('a curl that is there only as a .cmd file is said to be one the plugin cannot start', EXE_NAMES, () => {
  const result = run(['fetch', 'page', LIMITS, '--check'], { cwd: withResearch(), env: { PATH: tree(makeTree({ 'curl.cmd': '@echo off\r\n' })) } })

  assert.deepEqual(result, saying('a page is not read here: curl is a .cmd or .bat file, which the plugin cannot start'))
})

test('a file named curl that may not be started is passed over, so a machine with no other is told it has none', notOnWindows('a file is started or not by its mode, which Windows does not keep'), () => {
  const result = run(['fetch', 'page', LIMITS, '--check'], { cwd: withResearch(), env: { PATH: tree(makeTree({ curl: '#!/bin/sh\n' })) } })

  assert.deepEqual(result, saying('a page is not read here: curl is not on PATH'))
})

test('a curl that the system will not start is told with what the system said', NEEDS_STAND_IN, () => {
  const dir = tree(makeTree({ curl: '#!/no/such/program\n' }))
  chmodSync(join(dir, 'curl'), 0o755)

  const result = run(['fetch', 'page', LIMITS, '--check'], { cwd: withResearch(), env: { PATH: dir } })

  assert.deepEqual(result, saying(`curl failed: spawnSync ${join(dir, 'curl')} ENOENT`))
})

test('where the file is curl.exe, the one on the PATH is started by its full path, and one in the folder the command is run from is not started', EXE_NAMES, () => {
  const dir = tree(makeTree({}))
  const root = withResearch()
  copyFileSync(process.execPath, join(dir, 'curl.exe'))
  copyFileSync(process.execPath, join(root, 'curl.exe'))

  const started = run(['fetch', 'page', LIMITS, '--check'], { cwd: root, env: { PATH: dir } })

  assert.equal(started.stderr.toLowerCase(), `context-central fetch: curl failed: ${join(dir, 'curl.exe')}: bad option: -q\n`.toLowerCase())
  assert.deepEqual(run(['fetch', 'page', LIMITS, '--check'], { cwd: root, env: { PATH: tree(makeTree({})) } }), saying('a page is not read here: curl is not on PATH'))
})

test('a curl that a signal ends is told by the signal where it wrote nothing', NEEDS_STAND_IN, () => {
  const dir = tree(makeTree({ curl: '#!/bin/sh\nkill -TERM $$\n' }))
  chmodSync(join(dir, 'curl'), 0o755)

  const result = run(['fetch', 'page', LIMITS, '--check'], { cwd: withResearch(), env: { PATH: dir } })

  assert.deepEqual(result, saying('curl failed: ended by SIGTERM'))
})

test('a curl that fails is told by the first line it wrote, or by its exit where it wrote none, and nothing is saved', NEEDS_STAND_IN, () => {
  const root = withResearch()
  const unknown = with1('exit', '6', with1('fail', 'curl: (6) Could not resolve host: docs.acme.example\nTry again later.\n'))
  const silent = with1('exit', '28', with1('fail', ''))

  assert.deepEqual(page(root, unknown, [LIMITS, '--research', 'gateway-limits']), saying('curl failed: curl: (6) Could not resolve host: docs.acme.example'))
  assert.deepEqual(page(root, silent, [LIMITS, '--research', 'gateway-limits']), saying('curl failed: exit 28'))
  assert.equal(existsSync(join(root, 'research/gateway-limits/sources')), false)
})

test('a curl that wrote a carriage return is told by what it wrote before the first one, whether a line feed, a second carriage return or more words came after it', NEEDS_STAND_IN, () => {
  for (const after of ['\r\ncurl: try --help\r\n', '\r\r\ncurl: try --help\r\r\n', '\rcurl: try --help\n']) {
    assert.deepEqual(forResearch(with1('exit', '9', with1('fail', `curl: bad option: -q${after}`))), saying('curl failed: curl: bad option: -q'), JSON.stringify(after))
  }
})

test('an answer that does not end in the three lines curl was asked for is told as one that could not be read', NEEDS_STAND_IN, () => {
  for (const raw of ['', 'only a page', 'a page\n200\ntext/plain', 'two lines\nand no more\n', 'a page\n200\ntext/plain\n\nand more']) {
    assert.deepEqual(forResearch(with1('raw', raw)), saying('curl failed: its answer could not be read'), JSON.stringify(raw))
  }
})

test('a site that answers with anything but the page is told by its status, and nothing is saved', NEEDS_STAND_IN, () => {
  for (const status of ['404', '403', '500', '204', '301']) {
    assert.deepEqual(forResearch(web({ [LIMITS]: { status, body: 'Not here.\n' } })), saying(`the site answered ${status} for docs.acme.example/guide/limits`), status)
  }
})

test('a move to another host is said with the new address, and is not followed', NEEDS_STAND_IN, () => {
  const root = withResearch()
  const curl = web({ [LIMITS]: { status: '301', moved: 'https://www.acme.example/guide/limits' }, 'https://www.acme.example/guide/limits': { body: BODY } })

  const result = page(root, curl, [LIMITS, '--research', 'gateway-limits'])

  assert.deepEqual(result, saying('the page at docs.acme.example/guide/limits has moved to another host, and nothing is saved: https://www.acme.example/guide/limits'))
  assert.deepEqual(lastWords(curl), [LIMITS])
  assert.equal(existsSync(join(root, 'research/gateway-limits/sources')), false)
})

test('a move within the host is followed, and the page is saved under the address it came from', NEEDS_STAND_IN, () => {
  const root = withResearch()
  const curl = web({ [LIMITS]: { status: '302', moved: OVER }, [OVER]: { body: BODY } })

  const result = page(root, curl, [LIMITS, '--research', 'gateway-limits'])

  assert.equal(result.stdout, 'Page docs.acme.example/guide/limits/overview: text/markdown, 7 lines\nsaved: research/gateway-limits/sources/01-2026-01-15-page-docs.acme.example-guide-limits-overview-full-text.md (256 B)\n')
  assert.deepEqual(lastWords(curl), [LIMITS, OVER])
  assert.equal(read(root, 'research/gateway-limits/sources/01-2026-01-15-page-docs.acme.example-guide-limits-overview-full-text.md').split('\n')[2], `- Address: ${OVER}`)
})

test('each status that names a move is followed within the host', NEEDS_STAND_IN, () => {
  for (const status of ['301', '302', '303', '307', '308']) {
    assert.equal(forResearch(web({ [LIMITS]: { status, moved: OVER }, [OVER]: { body: BODY } })).code, 0, status)
  }
})

test('a page that moves three times within its host is kept, and one that moves a fourth time is not, and is asked for no fifth time', NEEDS_STAND_IN, () => {
  const at = (n: number) => `https://docs.acme.example/guide/${n}`
  const thrice = web({ [LIMITS]: { status: '301', moved: at(1) }, [at(1)]: { status: '301', moved: at(2) }, [at(2)]: { status: '301', moved: at(3) }, [at(3)]: { body: BODY } })
  const fourTimes = web({ [LIMITS]: { status: '301', moved: at(1) }, [at(1)]: { status: '301', moved: at(2) }, [at(2)]: { status: '301', moved: at(3) }, [at(3)]: { status: '301', moved: at(4) }, [at(4)]: { body: BODY } })

  assert.equal(forResearch(thrice).stdout.split('\n')[0], 'Page docs.acme.example/guide/3: text/markdown, 7 lines')
  assert.deepEqual(forResearch(fourTimes), saying('the page at docs.acme.example/guide/limits moved more than 3 times'))
  assert.deepEqual(lastWords(fourTimes), [LIMITS, at(1), at(2), at(3)])
})

test('a move to an address fetch page does not read is said and not followed', NEEDS_STAND_IN, () => {
  for (const moved of ['http://docs.acme.example/guide/limits', 'https://127.0.0.1/guide', 'https://localhost/guide', 'https://dev@docs.acme.example/guide']) {
    const curl = web({ [LIMITS]: { status: '301', moved } })

    assert.deepEqual(forResearch(curl), saying(`the page at docs.acme.example/guide/limits has moved to "${moved}", which fetch page does not read`), moved)
    assert.deepEqual(lastWords(curl), [LIMITS])
  }
  const far = `http://docs.acme.example/${'guide/'.repeat(40)}`

  assert.deepEqual(forResearch(web({ [LIMITS]: { status: '301', moved: far } })), saying('the page at docs.acme.example/guide/limits has moved to "http://docs.acme.example/guide/guide/guide/guide/guide/guide/guide/guide/guide/g", which fetch page does not read'))
})

test('an address that ends in a slash is named without it, and one with no path by its host alone', NEEDS_STAND_IN, () => {
  const folder = 'https://docs.acme.example/guide/'
  const top = 'https://docs.acme.example/'
  const curl = web({ [folder]: { body: BODY }, [top]: { body: BODY } })

  assert.equal(page(withResearch(), curl, [folder, '--check']).stdout, 'ok: page docs.acme.example/guide read (89 B, text/markdown)\n')
  assert.equal(page(withResearch(), curl, ['https://docs.acme.example', '--check']).stdout, 'ok: page docs.acme.example read (89 B, text/markdown)\n')
  assert.deepEqual(lastWords(curl), [folder, top])
})

test('what is not text by its kind is not saved', NEEDS_STAND_IN, () => {
  for (const kind of ['application/pdf', 'image/png', 'application/octet-stream']) {
    assert.deepEqual(forResearch(web({ [LIMITS]: { kind, body: BODY } })), saying(`the page at docs.acme.example/guide/limits is ${kind}, which is not text`), kind)
  }
})

test('HTML, JSON and XML are text and are kept, under whatever capitals the site writes their kind in', NEEDS_STAND_IN, () => {
  for (const kind of ['text/html; charset=UTF-8', 'Application/JSON', 'application/xml', 'application/atom+xml', 'application/ld+json; charset="utf-8"', 'image/svg+xml', 'text/plain; charset=US-ASCII']) {
    assert.equal(forResearch(web({ [LIMITS]: { kind, body: BODY } })).code, 0, kind)
  }
})

test('a page in a character set that is neither UTF-8 nor ASCII is not saved', NEEDS_STAND_IN, () => {
  assert.deepEqual(forResearch(web({ [LIMITS]: { kind: 'text/html; charset=ISO-8859-1', body: BODY } })), saying('the page at docs.acme.example/guide/limits is in iso-8859-1, and fetch page keeps UTF-8 alone'))
})

test('bytes that are not UTF-8, or that hold a NUL, are not saved, whatever kind the site names', NEEDS_STAND_IN, () => {
  assert.deepEqual(forResearch(with1('body', Buffer.from([0x4c, 0x69, 0xff, 0xfe, 0x6d]))), saying('the page at docs.acme.example/guide/limits is not UTF-8 text'))
  assert.deepEqual(forResearch(with1('body', 'Each shop\u0000gets 60 calls.\n')), saying('the page at docs.acme.example/guide/limits is not UTF-8 text'))
})

test('an empty page, or one of white space alone, is not saved', NEEDS_STAND_IN, () => {
  for (const body of ['', ' \n\n\t\n']) {
    assert.deepEqual(forResearch(web({ [LIMITS]: { body } })), saying('the site gave an empty page for docs.acme.example/guide/limits'), JSON.stringify(body))
  }
})

test('a page of exactly 1 MB is kept, and one byte more is not, nor is one far past it', NEEDS_STAND_IN, () => {
  const most = 1024 * 1024

  assert.equal(forResearch(web({ [LIMITS]: { body: 'a'.repeat(most) } })).code, 0)
  assert.deepEqual(forResearch(web({ [LIMITS]: { body: 'a'.repeat(most + 1) } })), saying('the page at docs.acme.example/guide/limits is larger than 1 MB, which is the most fetch page keeps'))
  assert.deepEqual(forResearch(web({ [LIMITS]: { body: 'a'.repeat(3 * most) } })), saying('the page at docs.acme.example/guide/limits is larger than 1 MB, which is the most fetch page keeps'))
})

test('a kind longer than a hundred characters is cut, and a control character in it is dropped, before it is written', NEEDS_STAND_IN, () => {
  const root = withResearch()

  page(root, web({ [LIMITS]: { kind: `text/plain; note=${'x'.repeat(150)}`, body: BODY } }), [LIMITS, '--research', 'gateway-limits'])
  page(root, web({ [LIMITS]: { kind: 'text/pl\u0007ain', body: BODY } }), [LIMITS, '--research', 'gateway-limits'])

  assert.equal(read(root, NAMED).split('\n')[3], `- Kind: text/plain; note=${'x'.repeat(83)}`)
  assert.equal(read(root, NAMED.replace('/01-', '/02-')).split('\n')[3], '- Kind: text/plain')
})

test('a kind that holds no words is written and printed as not said', NEEDS_STAND_IN, () => {
  const root = withResearch()

  const bare = page(root, web({ [LIMITS]: { kind: ';', body: BODY } }), [LIMITS, '--research', 'gateway-limits'])
  const setOnly = page(root, web({ [LIMITS]: { kind: '; charset=utf-8', body: BODY } }), [LIMITS, '--check'])

  assert.equal(bare.stdout.split('\n')[0], 'Page docs.acme.example/guide/limits: not said, 7 lines')
  assert.equal(read(root, NAMED).split('\n')[3], '- Kind: not said')
  assert.equal(setOnly.stdout, 'ok: page docs.acme.example/guide/limits read (89 B, not said)\n')
})

test('nothing of a page that is not kept reaches the map, and a check of one saves nothing either', NEEDS_STAND_IN, () => {
  const root = withResearch()

  page(root, web({ [LIMITS]: { kind: 'application/pdf', body: BODY } }), [LIMITS, '--research', 'gateway-limits'])
  page(root, web({ [LIMITS]: { status: '404', body: BODY } }), [LIMITS, '--item', 'PROJ-12'])
  page(root, web({ [LIMITS]: { body: '' } }), [LIMITS, '--check'])

  assert.equal(existsSync(join(root, 'research/gateway-limits/sources')), false)
  assert.deepEqual(sources(root, 'work/PROJ-12'), ['01-2026-01-09-PROJ-12-full-text.md'])
})
