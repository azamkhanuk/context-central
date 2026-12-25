import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { SIGNPOST, SOLO_CONFIG, checkout, disposable, git, lines, makeTree, mapWithReposOutside, placesOf, run, signpost, whereJson, withEnv } from './helpers.mts'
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

test('signpost writes nothing for a repo another map answers for first, one that finds this map by walking up, one with no folder and one in no git repository, and exits 1 only where such a repo was named and does not find this map', () => {
  const repos = [{ name: 'own', path: '../own' }, { name: 'gone', path: '../gone' }, { name: 'plain', path: '../plain' }, { name: 'inside', path: 'inside' }]
  const one = made({ only: [], config: { repos }, files: { 'own/estate.json': { contextCentral: 1, name: 'own', repos: [] }, 'plain/a.txt': 'a\n', 'hub/inside/a.txt': 'a\n' } })
  const said = {
    own: `own: nothing written, since another map answers from its folder first: ${join(one.base, 'own')}\n`,
    gone: `gone: nothing written, since no folder is at ${join(one.base, 'gone')}\n`,
    plain: `plain: nothing written, since ${join(one.base, 'plain')} is in no git checkout, whose config would hold it\n`,
    inside: 'inside: finds this map without one\n',
  }

  assert.deepEqual(signposted(one, one.hub), { code: 0, stdout: said.own + said.gone + said.plain, stderr: '' })
  for (const [name, line] of Object.entries(said)) assert.deepEqual(signposted(one, one.hub, name), { code: name === 'inside' ? 0 : 1, stdout: line, stderr: '' }, name)
  assert.deepEqual(signposted(one, one.hub, 'inside', 'gone', 'gone'), { code: 1, stdout: said.inside + said.gone, stderr: '' })
})

test('a map of its own answers first in a repo that has a signpost to that map or to another, so naming the repo writes nothing', () => {
  const one = made({ only: ['web'], trees: false })
  const [web] = one.repos
  const own = join(web.checkout, '.context-central')
  mkdirSync(own)
  writeFileSync(join(own, 'estate.json'), JSON.stringify({ ...SOLO_CONFIG, name: 'own' }))
  const refused = { code: 1, stdout: `web: nothing written, since another map answers from its folder first: ${own}\n`, stderr: '' }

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

const WRITE_ANEW = '"context-central signpost", run from the folder of the map that registers this repository, writes it anew, and "git config --local --unset-all contextcentral.map", run here, takes it away.'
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
    const led = `his repository's signpost leads to ${value || '""'} and was not followed: ${why}.`
    for (const cwd of [checkout, trees[1]]) {
      const said = `no context map found from ${cwd}. T${led} ${WRITE_ANEW}`
      assert.deepEqual(where(one, cwd), { code: 1, stdout: '', stderr: `context-central where: ${said}\n` })
      assert.equal(doctorIn(one, cwd).stdout, `ok   node\nFIX  config: no context map found from ${cwd}; t${led.slice(0, -1)}; ${WRITE_ANEW.replaceAll('"', '').slice(0, -1)}\n`)
      for (const flags of [[], ['--dry-run']]) {
        assert.deepEqual(run(['init', '--plain', ...flags], withEnv(one, cwd)), { code: 1, stdout: '', stderr: `context-central init: t${led} No second map is made here: ${WRITE_ANEW}\n` })
      }
    }
  }
  assert.equal(existsSync(join(checkout, '.context-central')), false)
  signposted(one, one.hub)
  assert.equal(covered(one, checkout), 'repo:web')
})

test('a signpost git cannot read is said to be unread, with the config that holds it, and init --plain makes no second map', () => {
  const one = made({ only: ['web'], trees: false })
  const [web] = one.repos
  appendFileSync(configOf(one, web), '[broken\n')
  const led = `his repository's signpost was not followed: git could not read ${configOf(one, web)}.`

  assert.equal(where(one, web.checkout).stderr, `context-central where: no context map found from ${web.checkout}. T${led} "git status", run here, says why.\n`)
  assert.equal(run(['init', '--plain'], withEnv(one, web.checkout)).stderr, `context-central init: t${led} No second map is made here: "git status", run here, says why.\n`)
  assert.equal(signposted(one, one.hub).code, 1)
})

test('init --plain in a repo whose signpost is followed is refused with the map that covers it, in each shape a repo may have', () => {
  const one = made()

  for (const { checkout, folder } of one.repos.flatMap(placesOf)) {
    assert.deepEqual(run(['init', '--plain'], withEnv(one, folder)), { code: 1, stdout: '', stderr: `context-central init: a map already covers this folder: ${join(one.mapDir, 'estate.json')}\n` }, folder)
    assert.equal(existsSync(join(checkout, '.context-central')), false)
  }
})
