import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { NEEDS_STAND_IN, SIGNPOST, SOLO_CONFIG, checkout, disposable, git, lines, makeTree, mapWithReposOutside, placesOf, run, signpost, standIns, whereJson, withEnv } from './helpers.mts'
import type { Env, MapWithReposOutside, Outside } from './helpers.mts'

const tree = disposable()

function made(options: Parameters<typeof mapWithReposOutside>[0] = {}) {
  const one = mapWithReposOutside(options)
  tree(one.base)
  return one
}

const where = (one: MapWithReposOutside, cwd: string, env: Env = {}) => run(['where'], withEnv(one, cwd, env))
const covered = (one: MapWithReposOutside, cwd: string) => whereJson(one, cwd).covered
const signposted = (one: MapWithReposOutside, cwd: string, ...names: string[]) => run(['signpost', ...names], withEnv(one, cwd))
const valueIn = (one: MapWithReposOutside, dir: string) => git(one, dir, 'config', '--local', '--get-all', SIGNPOST).stdout.trimEnd()
const configOf = (one: MapWithReposOutside, { name, checkout }: Outside) => join(one.base, ...({ bare: ['bare.git'], sub: ['super', '.git', 'modules', 'sub'] }[name] ?? [relative(one.base, checkout), '.git']), 'config')

test('signpost writes the place of the map into the git config of each registered repo outside the estate root, in each shape a repo may have, and a second run says each has its signpost', () => {
  const one = made({ signposts: false })

  const first = signposted(one, one.hub)
  const second = signposted(one, one.hub)

  assert.deepEqual(first, { code: 0, stdout: lines(...one.repos.map(repo => `${repo.name}: signpost written in ${configOf(one, repo)}, which leads to ${one.mapDir}`)), stderr: '' })
  assert.deepEqual(second, { code: 0, stdout: lines(...one.repos.map(({ name }) => `${name}: has its signpost already`)), stderr: '' })
  for (const repo of one.repos) {
    assert.equal(valueIn(one, repo.checkout), one.mapDir)
    for (const { folder } of placesOf(repo)) assert.equal(covered(one, folder), `repo:${repo.name}`, folder)
  }
})

test('signpost with no repo named passes over the repos inside the estate root, and says so where there is no other', () => {
  const one = made({ only: ['web'], signposts: false, trees: false, config: { repos: [{ name: 'hub', path: '.' }, { name: 'web', path: '../web' }] } })
  const within = made({ only: [], config: { repos: [{ name: 'hub', path: '.' }] } })

  assert.equal(signposted(one, one.hub).stdout, `web: signpost written in ${configOf(one, one.repos[0])}, which leads to ${one.mapDir}\n`)
  assert.deepEqual(signposted(within, within.hub), { code: 0, stdout: `No registered repo lies outside ${within.hub}.\n`, stderr: '' })
})

test('signpost leads to a map whose folder holds a space and a letter outside ASCII, and may be run from a folder of the map, from a repo and from a work tree of one', () => {
  const one = made({ only: ['web', 'api'], signposts: false })
  const hub = join(one.base, 'café hub')
  renameSync(one.hub, hub)
  const mapDir = join(hub, '.context-central')
  const [web, api] = one.repos

  assert.equal(signposted(one, join(mapDir, 'repos'), 'web').code, 0)
  assert.equal(signposted(one, web.trees[1], 'api').stdout, `api: signpost written in ${configOf(one, api)}, which leads to ${mapDir}\n`)
  assert.equal(signposted(one, web.checkout).stdout, lines('web: has its signpost already', 'api: has its signpost already'))
  assert.deepEqual([valueIn(one, web.checkout), whereJson(one, api.checkout).mapDir], [mapDir, mapDir])
})

test('a repository whose config only names contextcentral, as in the address of a remote, has no signpost', () => {
  const one = made({ only: ['web'], trees: false, signposts: false })
  const [{ checkout: web }] = one.repos
  git(one, web, 'config', '--local', 'remote.origin.url', 'https://acme.invalid/contextcentral.git')

  assert.equal(signpostsLine(one, one.hub), 'FIX  signposts: no map is found from web (no signpost); run context-central signpost')
  assert.match(where(one, web).stderr, /A map that lies elsewhere may register this repository/)
})

test('a repo registered inside the estate root and not cloned yet lies inside it too where a signpost leads there by a symbolic link', () => {
  const one = made({ only: ['web'], trees: false, signposts: false, config: { repos: [{ name: 'web', path: '../web' }, { name: 'part', path: 'later/part' }] } })
  const link = join(one.base, 'linked')
  symlinkSync(one.hub, link, 'junction')
  signpost(one, one.repos[0].checkout, join(link, '.context-central'))

  assert.deepEqual(signposted(one, one.repos[0].checkout), { code: 0, stdout: 'web: has its signpost already\n', stderr: '' })
})

test('a signpost to a map whose folder is a symbolic link is followed, with each repo counted from the folder that holds the link', () => {
  const one = made({ only: ['web'], trees: false, signposts: false })
  mkdirSync(join(one.hub, 'maps'))
  renameSync(one.mapDir, join(one.hub, 'maps/acme'))
  symlinkSync(join(one.hub, 'maps/acme'), one.mapDir, 'junction')

  const [first, second] = [signposted(one, one.hub), signposted(one, one.hub)]

  assert.deepEqual([first.code, second], [0, { code: 0, stdout: 'web: has its signpost already\n', stderr: '' }])
  assert.equal(covered(one, one.repos[0].checkout), 'repo:web')
  assert.equal(signpostsLine(one, one.hub), 'ok   signposts')
})

test('in a git work tree of the repository that keeps the map, signpost leads to the map of the main checkout, doctor asks there, and with no map there both say so', () => {
  const one = made({ only: ['web'], trees: false, signposts: false })
  const [{ checkout }] = one.repos
  for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-q', '-m', 'first'], ['worktree', 'add', '-q', '-b', 'work/next', join(one.base, 'hub-next')]]) git(one, one.hub, ...args)
  const next = join(one.base, 'hub-next')
  const noneThere = `note signposts: this map lies in a git work tree, and the main checkout, ${one.hub}, holds no map that reads, so no signpost can lead there yet`

  assert.equal(signpostsLine(one, next), 'FIX  signposts: no map is found from web (no signpost); run context-central signpost')
  assert.equal(signposted(one, next, 'web').code, 0)
  assert.equal(valueIn(one, checkout), one.mapDir)
  assert.deepEqual([one.hub, next].map(cwd => signpostsLine(one, cwd)), ['ok   signposts', 'ok   signposts'])

  writeFileSync(join(one.mapDir, 'estate.json'), '{ "contextCentral": 1, "name": ')
  assert.equal(signpostsLine(one, next), noneThere)
  rmSync(one.mapDir, { recursive: true })
  writeFileSync(join(one.base, 'estate.json'), JSON.stringify(SOLO_CONFIG))
  assert.deepEqual(signposted(one, next), { code: 1, stdout: '', stderr: `context-central signpost: ${join(next, '.context-central')} lies in a git work tree, which a signpost outlives, and the main checkout, ${one.hub}, holds no such map yet; run context-central signpost there once it does\n` })
  assert.equal(signpostsLine(one, next), noneThere)
  assert.equal(valueIn(one, checkout), one.mapDir)
  writeFileSync(join(next, '.context-central/estate.json'), JSON.stringify(SOLO_CONFIG))
  assert.equal(signpostsLine(one, next), 'ok   signposts')
})

test('in a git work tree whose branch registers a repo that the main checkout does not register yet, signpost and doctor say so of that repo and see to the others', () => {
  const one = made({ only: ['web', 'api'], trees: false, signposts: false, files: { 'hub/.gitignore': 'api\n' } })
  const [web, api] = one.repos
  for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-q', '-m', 'first'], ['worktree', 'add', '-q', '-b', 'work/next', join(one.base, 'hub-next')]]) git(one, one.hub, ...args)
  const next = join(one.base, 'hub-next')
  const settingsThere = (repos: { name: string; path: string }[]) => writeFileSync(join(next, '.context-central/estate.json'), JSON.stringify({ contextCentral: 1, name: 'acme', repos }))
  const notYet = (name: string) => `${name}: nothing written, since the map of the main checkout, ${one.mapDir}, does not register it yet\n`

  settingsThere([{ name: 'api', path: 'api' }])
  assert.equal(signpostsLine(one, next), 'FIX  signposts: no map is found from web (no signpost), api (no signpost); run context-central signpost')
  settingsThere([{ name: 'web', path: '../web' }, { name: 'api', path: 'api' }, { name: 'late', path: '../late' }, { name: 'part', path: 'part' }])
  assert.deepEqual(signposted(one, next), { code: 0, stdout: `web: signpost written in ${configOf(one, web)}, which leads to ${one.mapDir}\napi: signpost written in ${configOf(one, api)}, which leads to ${one.mapDir}\n${notYet('late')}`, stderr: '' })
  assert.equal(signpostsLine(one, next), `note signposts: late is not registered yet by the map of the main checkout, ${one.mapDir}, which its signpost would lead to`)
  for (const name of ['late', 'part']) assert.deepEqual(signposted(one, next, name), { code: 1, stdout: notYet(name), stderr: '' })
  assert.match(signposted(one, next, 'nowhere').stderr, /no repo "nowhere" in this estate\. Its repos: web, api, late, part\./)
})

test('a map in a submodule is led to in its main checkout from a git work tree of it, and one in a bare repository, or in a clone whose git folder is kept apart, in the work tree the command is run in', () => {
  const one = made({ only: ['web', 'api'], trees: false, signposts: false })
  const [{ checkout: web }, { checkout: api }] = one.repos
  const settings = (path: string) => JSON.stringify({ contextCentral: 1, name: 'acme', repos: [{ name: 'web', path }] })
  const commit = (dir: string) => [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-q', '-m', 'first']].forEach(args => git(one, dir, ...args))
  for (const [name, path] of [['one', web], ['two', api]]) {
    mkdirSync(join(one.base, name, '.context-central'), { recursive: true })
    writeFileSync(join(one.base, name, '.context-central/estate.json'), settings(path))
    commit(join(one.base, name))
  }
  mkdirSync(join(one.base, 'over'))
  git(one, join(one.base, 'over'), 'init', '-q')
  git(one, join(one.base, 'over'), 'submodule', 'add', '-q', join(one.base, 'one'), 'papers')
  const [papers, papersNext, bareNext] = [join(one.base, 'over/papers'), join(one.base, 'papers-next'), join(one.base, 'bare-next')]
  git(one, papers, 'worktree', 'add', '-q', '-b', 'work/next', papersNext)
  git(one, one.base, 'clone', '-q', '--bare', join(one.base, 'two'), join(one.base, 'two.git'))
  git(one, join(one.base, 'two.git'), 'worktree', 'add', '-q', bareNext, 'main')
  mkdirSync(join(one.base, 'project'))
  git(one, one.base, 'clone', '-q', '--bare', join(one.base, 'two'), join(one.base, 'project/.git'))
  git(one, join(one.base, 'project/.git'), 'worktree', 'add', '-q', join(one.base, 'project/main'), 'main')
  git(one, one.base, 'clone', '-q', '--separate-git-dir', join(one.base, 'kept'), join(one.base, 'two'), join(one.base, 'apart'))
  git(one, join(one.base, 'apart'), 'worktree', 'add', '-q', '-b', 'work/next', join(one.base, 'apart-next'))

  assert.equal(signposted(one, papersNext).code, 0)
  assert.equal(valueIn(one, web), join(papers, '.context-central'))
  for (const cwd of [bareNext, join(one.base, 'project/main'), join(one.base, 'apart-next')]) {
    assert.equal(signposted(one, cwd, 'web').code, 0, cwd)
    assert.equal(valueIn(one, api), join(cwd, '.context-central'))
  }
})

test('signpost writes anew one that leads to no map or to a map that does not register the repo, with where it led, and leaves one value of several', () => {
  const one = made({ only: ['web'], signposts: false, trees: false, files: { 'other/estate.json': { contextCentral: 1, name: 'other', repos: [] } } })
  const [web] = one.repos
  const nowhere = join(one.base, 'nowhere')
  const written = `web: signpost written in ${configOf(one, web)}, which leads to ${one.mapDir}; it led to`

  signpost(one, web.checkout, '/first')
  git(one, web.checkout, 'config', '--local', '--add', SIGNPOST, nowhere)
  assert.equal(signposted(one, one.hub).stdout, `${written} ${nowhere}, and no map is there\n`)
  assert.equal(valueIn(one, web.checkout), one.mapDir)
  signpost(one, web.checkout, join(one.base, 'other'))
  assert.equal(signposted(one, one.hub).stdout, `${written} ${join(one.base, 'other')}, and the map there registers no repo that leads to this repository\n`)
  signpost(one, web.checkout, '../hub')
  assert.equal(signposted(one, one.hub).stdout, `${written} ../hub, and it names no absolute path\n`)
})

test('signpost leaves alone a repo whose signpost leads to another map that registers it, and moves it here where the repo is named', () => {
  const one = made({ only: ['web'], signposts: false, trees: false, files: { 'other/estate.json': { contextCentral: 1, name: 'other', repos: [{ name: 'shop', path: '../web' }] } } })
  const other = join(one.base, 'other')
  const [web] = one.repos
  signposted(one, other)

  assert.deepEqual(signposted(one, one.hub), { code: 0, stdout: `web: left alone, since its signpost leads to another map, ${other}; context-central signpost web moves it here\n`, stderr: '' })
  assert.equal(valueIn(one, web.checkout), other)
  assert.deepEqual(signposted(one, one.hub, 'web'), { code: 0, stdout: `web: signpost moved here from ${other}\n`, stderr: '' })
  assert.equal(whereJson(one, web.checkout).mapDir, one.mapDir)
})

test('signpost writes nothing for a repo another map answers for first, one that finds this map by walking up, one with no folder, one in no git repository and one whose git folder is gone, and exits 1 only where such a repo was named and does not find this map', () => {
  const repos = [{ name: 'own', path: '../own' }, { name: 'gone', path: '../gone' }, { name: 'plain', path: '../plain' }, { name: 'lost', path: '../lost' }, { name: 'inside', path: 'inside' }]
  const one = made({ only: [], config: { repos }, files: { 'own/estate.json': { contextCentral: 1, name: 'own', repos: [] }, 'plain/a.txt': 'a\n', 'lost/.git': 'gitdir: ../nowhere\n', 'hub/inside/a.txt': 'a\n' } })
  const said = {
    own: `own: nothing written, since another map is found from its folder first: ${join(one.base, 'own')}\n`,
    gone: `gone: nothing written, since no folder is at ${join(one.base, 'gone')}\n`,
    plain: `plain: nothing written, since ${join(one.base, 'plain')} is in no git checkout, whose config would hold it\n`,
    lost: `lost: nothing written, since ${join(one.base, 'lost')} is in no git checkout, whose config would hold it\n`,
    inside: 'inside: finds this map without one\n',
  }

  assert.deepEqual(signposted(one, one.hub), { code: 0, stdout: said.own + said.gone + said.plain + said.lost, stderr: '' })
  for (const [name, line] of Object.entries(said)) assert.deepEqual(signposted(one, one.hub, name), { code: name === 'inside' ? 0 : 1, stdout: line, stderr: '' }, name)
  assert.deepEqual(signposted(one, one.hub, 'inside', 'gone', 'gone'), { code: 1, stdout: said.inside + said.gone, stderr: '' })
})

test('a map of its own answers first in a repo that has a signpost to that map or to another, so naming the repo writes nothing', () => {
  const one = made({ only: ['web'], trees: false })
  const [web] = one.repos
  const own = join(web.checkout, '.context-central')
  mkdirSync(own)
  writeFileSync(join(own, 'estate.json'), JSON.stringify({ ...SOLO_CONFIG, name: 'own' }))
  const refused = { code: 1, stdout: `web: nothing written, since another map is found from its folder first: ${own}\n`, stderr: '' }

  assert.deepEqual(signposted(one, one.hub, 'web'), refused)
  signpost(one, web.checkout, own)
  assert.deepEqual(signposted(one, one.hub, 'web'), refused)
  assert.equal(valueIn(one, web.checkout), own)
})

test('a name the map does not register is refused before anything is written, and so is every repo where git is not on the PATH', () => {
  const one = made({ only: ['web'], signposts: false, trees: false })

  assert.deepEqual(signposted(one, one.hub, 'web', 'wep'), { code: 1, stdout: '', stderr: 'context-central signpost: no repo "wep" in this estate. Its repos: web.\n' })
  assert.deepEqual(run(['signpost'], withEnv(one, one.hub, { PATH: tree(makeTree({})) })), { code: 1, stdout: '', stderr: 'context-central signpost: git was not found on the PATH, so no signpost was written\n' })
  assert.equal(valueIn(one, one.repos[0].checkout), '')
})

test('where git cannot write the config of a repo the line gives what git said, the others are still written, and the exit is 1 whether the repo was named or not', () => {
  const one = made({ only: ['web', 'api'], signposts: false, trees: false })
  const [web, api] = one.repos
  writeFileSync(`${configOf(one, web)}.lock`, '')

  const result = signposted(one, one.hub)

  assert.equal(result.code, 1)
  assert.equal(result.stdout.split('\n')[0].startsWith(`web: nothing written, since git could not write ${configOf(one, web)}: error: could not lock config file `), true, result.stdout)
  assert.equal(result.stdout.split('\n')[1], `api: signpost written in ${configOf(one, api)}, which leads to ${one.mapDir}`)
  assert.equal(signposted(one, one.hub, 'web').code, 1)
  assert.equal(valueIn(one, web.checkout), '')
})

test('two repos registered in one repository share one signpost, which the second finds written', () => {
  const one = made({ only: ['app'], signposts: false, trees: false, config: { repos: [{ name: 'app', path: '../mono/packages/app' }, { name: 'docs', path: '../mono/docs' }] } })

  assert.equal(signposted(one, one.hub).stdout, lines(`app: signpost written in ${configOf(one, one.repos[0])}, which leads to ${one.mapDir}`, 'docs: has its signpost already'))
})

const WRITE_ANEW = '"context-central signpost", run from the folder of the map that registers that repository, writes it anew, and "git config --local --unset-all contextcentral.map", run in that repository, takes it away.'
const PLAIN_MAP = (cwd: string) => `no context map found from ${cwd}. "context-central init --plain --dry-run" lists what a plain map would write here, and /context-central:onboard sets a map up.`
const doctorIn = (one: MapWithReposOutside, cwd: string) => run(['doctor'], withEnv(one, cwd))
const asOneLine = (said: string) => said.replaceAll('"', '').slice(0, -1).replace(/\. (\w)/g, (_, first: string) => `; ${first.toLowerCase()}`)

test('with no map and no signpost a command in a git repository says that a map elsewhere may register it, and in a folder of no repository it says what it said before', () => {
  const one = made({ only: ['web'], signposts: false, files: { 'plain/a.txt': 'a\n' } })
  const [{ checkout, trees }] = one.repos
  const elsewhere = ' A map that lies elsewhere may register this repository: "context-central signpost", run from that map\'s folder, has it found from here.'

  for (const cwd of [checkout, join(checkout, 'docs'), trees[1]]) {
    assert.deepEqual(where(one, cwd), { code: 1, stdout: '', stderr: `context-central where: ${PLAIN_MAP(cwd)}${elsewhere}\n` })
    assert.equal(doctorIn(one, cwd).stdout, `ok   node\nFIX  config: ${asOneLine(PLAIN_MAP(cwd) + elsewhere)}\n`)
  }
  const plain = join(one.base, 'plain')
  assert.deepEqual(where(one, plain), { code: 1, stdout: '', stderr: `context-central where: ${PLAIN_MAP(plain)}\n` })
  assert.equal(doctorIn(one, plain).stdout, `ok   node\nFIX  config: ${asOneLine(PLAIN_MAP(plain))}\n`)
})

test('a signpost that is passed over is named with where it leads and why, by a command, by doctor and by init --plain, which makes no second map', () => {
  const one = made({ only: ['web'], signposts: false, files: { 'other/estate.json': { contextCentral: 1, name: 'other', repos: [{ name: 'source', path: '../source' }] } } })
  const [{ checkout, trees }] = one.repos
  const passedOver = [
    [join(one.base, 'nowhere'), 'no map is there'],
    [join(one.base, 'source'), 'no map is there'],
    [join(one.base, 'other'), 'the map there registers no repo that leads to this repository'],
    ['../hub/.context-central', 'it names no absolute path'],
    ['', 'it names no absolute path'],
  ]

  for (const [value, why] of passedOver) {
    signpost(one, checkout, value)
    for (const cwd of [checkout, trees[1]]) {
      const led = `he signpost of the repository at ${cwd} leads to ${value || '""'} and was not followed: ${why}.`
      const said = `no context map found from ${cwd}. T${led} ${WRITE_ANEW}`
      assert.deepEqual(where(one, cwd), { code: 1, stdout: '', stderr: `context-central where: ${said}\n` })
      assert.equal(doctorIn(one, cwd).stdout, `ok   node\nFIX  config: no context map found from ${cwd}; t${led.slice(0, -1)}; ${WRITE_ANEW.replaceAll('"', '').slice(0, -1)}\n`)
      for (const flags of [[], ['--dry-run']]) {
        const refused = { code: 1, stdout: '', stderr: `context-central init: t${led} No second map is made here: ${WRITE_ANEW}\n` }
        assert.deepEqual(run(['init', '--plain', ...flags], withEnv(one, cwd)), refused)
        assert.deepEqual(run(['init', cwd, '--plain', ...flags], withEnv(one, one.hub)), refused)
      }
    }
  }
  const below = join(checkout, 'docs')
  assert.equal(where(one, below).stderr, `context-central where: no context map found from ${below}. The signpost of the repository at ${checkout} leads to "" and was not followed: it names no absolute path. ${WRITE_ANEW}\n`)
  assert.equal(existsSync(join(checkout, '.context-central')), false)
  signposted(one, one.hub)
  assert.equal(covered(one, checkout), 'repo:web')
})

test('a signpost git cannot read is said to be unread, with the config that holds it, and init --plain makes no second map', () => {
  const one = made({ only: ['web'], trees: false })
  const [web] = one.repos
  appendFileSync(configOf(one, web), '[broken\n')
  const led = `he signpost of the repository at ${web.checkout} was not followed: git could not read ${configOf(one, web)}.`

  assert.equal(where(one, web.checkout).stderr, `context-central where: no context map found from ${web.checkout}. T${led} "git status", run in that repository, says why.\n`)
  assert.equal(run(['init', '--plain'], withEnv(one, web.checkout)).stderr, `context-central init: t${led} No second map is made here: "git status", run in that repository, says why.\n`)
  assert.equal(signposted(one, one.hub).code, 1)
})

test('init --plain run again in a repo that has a plain map of its own passes over a signpost that leads nowhere', () => {
  const one = made({ only: ['web'], trees: false, signposts: false })
  const [{ checkout: web }] = one.repos
  assert.equal(run(['init', '--plain'], withEnv(one, web)).code, 0)
  signpost(one, web, join(one.base, 'gone'))

  assert.equal(run(['init', '--plain'], withEnv(one, web)).code, 0)
  assert.equal(whereJson(one, web).mapDir, join(web, '.context-central'))
})

test('init --plain in a repo whose signpost is followed is refused with the map that covers it, in each shape a repo may have', () => {
  const one = made()

  for (const { checkout, folder } of one.repos.flatMap(placesOf)) {
    assert.deepEqual(run(['init', '--plain'], withEnv(one, folder)), { code: 1, stdout: '', stderr: `context-central init: a map already covers this folder: ${join(one.mapDir, 'estate.json')}\n` }, folder)
    assert.equal(existsSync(join(checkout, '.context-central')), false)
  }
})

const signpostsLine = (one: MapWithReposOutside, cwd: string, env: Env = {}) => run(['doctor'], withEnv(one, cwd, env)).stdout.split('\n').find(line => line.includes(' signposts'))

test('doctor in the map names each registered repo outside the estate root from whose folder no map is found, with why, and the command it names ends the line, in each shape a repo may have', () => {
  const one = made({ signposts: false, trees: false, files: { 'empty/a.txt': 'a\n' } })
  const [web, api] = one.repos
  signpost(one, web.checkout, join(one.base, 'empty'))
  signpost(one, api.checkout, '../hub/.context-central')

  assert.equal(signpostsLine(one, one.hub), `FIX  signposts: no map is found from web (its signpost leads to ${join(one.base, 'empty')}: no map is there), api (its signpost leads to ../hub/.context-central: it names no absolute path), app (no signpost), bare (no signpost), sub (no signpost); run context-central signpost`)
  assert.equal(run(['doctor'], withEnv(one, one.hub)).code, 1)
  signposted(one, one.hub)
  for (const cwd of [one.hub, web.checkout, one.repos[3].checkout]) assert.equal(signpostsLine(one, cwd), 'ok   signposts')
})

test('doctor says as a note, and as no fix, that a repo outside answers to another map or lies in no git checkout, and leaves a missing folder to its repos line', () => {
  const repos = [{ name: 'web', path: '../web' }, { name: 'api', path: 'api' }, { name: 'plain', path: '../plain' }, { name: 'gone', path: '../gone' }]
  const one = made({ only: ['web', 'api'], trees: false, config: { repos }, files: { 'plain/a.txt': 'a\n', 'other/estate.json': { contextCentral: 1, name: 'other', repos: [{ name: 'web', path: '../web' }] } } })
  const [web, api] = one.repos
  signpost(one, web.checkout, join(one.base, 'other'))
  mkdirSync(join(api.checkout, '.context-central'))
  writeFileSync(join(api.checkout, '.context-central/estate.json'), JSON.stringify(SOLO_CONFIG))

  const notes = `web answers to another map, ${join(one.base, 'other')}; api answers to another map, ${join(api.checkout, '.context-central')}; plain is in no git checkout, so no map is found from its folder`
  assert.equal(signpostsLine(one, one.hub), `note signposts: ${notes}`)
  assert.match(run(['doctor'], withEnv(one, one.hub)).stdout, /^FIX {2}repos: no folder at \.\.\/gone; /m)
  writeFileSync(join(one.base, 'other/estate.json'), '{ "contextCentral": 1, "name": ')
  assert.equal(signpostsLine(one, one.hub), `note signposts: ${notes}`)
  git(one, web.checkout, 'config', '--local', '--unset-all', SIGNPOST)
  assert.equal(signpostsLine(one, one.hub), 'FIX  signposts: no map is found from web (no signpost); run context-central signpost')
})

test('doctor says as a note that a repo is given nothing where the map that is found from it does not cover it, by the signpost of its repository or by a map above it', () => {
  const other = { contextCentral: 1, name: 'other', repos: [{ name: 'docs', path: '../mono/docs' }] }
  const one = made({ only: ['app', 'sub'], trees: false, files: { 'other/estate.json': other, 'super/estate.json': { contextCentral: 1, name: 'above' } } })
  const [app] = one.repos
  signpost(one, app.checkout, join(one.base, 'other'))

  assert.deepEqual([app.folder, one.repos[1].folder].map(cwd => covered(one, cwd)), [null, null])
  assert.equal(signpostsLine(one, one.hub), `note signposts: app is given nothing, since the signpost of its repository leads to another map, ${join(one.base, 'other')}, which does not cover it; context-central signpost app moves it here; sub is given nothing, since another map, ${join(one.base, 'super')}, is found from its folder first and does not cover it`)
  assert.equal(signposted(one, one.hub, 'app').code, 0)
  assert.equal(covered(one, app.folder), 'repo:app')
})

test('a git that does not answer leaves the signpost unread, and the line says so', NEEDS_STAND_IN, () => {
  const one = made({ only: ['web'], trees: false })
  const [web] = one.repos
  const silent = tree(standIns({ git: '#!/bin/sh\nexec sleep 30\n' }))

  const { code, stderr } = where(one, web.checkout, { PATH: `${silent}:${process.env.PATH}` })

  assert.equal(code, 1)
  assert.match(stderr, new RegExp(`was not followed: git could not read .*\\. "git status", run in that repository, says why\\.\\n$`))
})

test('doctor says a signpost git cannot read is one, beside a repo that has none, and checks none where git is not on the PATH', () => {
  const one = made({ only: ['web', 'api'], trees: false })
  appendFileSync(configOf(one, one.repos[0]), '[broken\n')

  assert.equal(signpostsLine(one, one.hub), `FIX  signposts: no map is found from web, since git could not read ${configOf(one, one.repos[0])}; run git status in that repo, which says why`)
  assert.equal(signpostsLine(one, one.hub, { PATH: '' }), 'note signposts: git is not on the PATH, so this was not checked')
  git(one, one.repos[1].checkout, 'config', '--local', '--unset-all', SIGNPOST)
  assert.equal(signpostsLine(one, one.hub), `FIX  signposts: no map is found from api (no signpost); run context-central signpost; no map is found from web, since git could not read ${configOf(one, one.repos[0])}; run git status in that repo, which says why`)
})

test("doctor in a map git keeps at the root of its repository asks git for no ignore rule on a repo registered by a path that leads out, since git add there cannot stage it", () => {
  const one = made({ layout: 'root', only: ['web', 'app'], trees: false })
  const gitLine = () => run(['doctor'], withEnv(one, one.hub)).stdout.split('\n').find(line => line.includes(' git'))
  git(one, one.hub, 'init', '-q')

  assert.equal(gitLine(), 'ok   git')
})
