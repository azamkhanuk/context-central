import assert from 'node:assert/strict'
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { SOLO_CONFIG, checkout, disposable, git, makeTree, mapWithReposOutside, run, together, workTree } from './helpers.mts'
import type { Env, MapWithReposOutside, Outside } from './helpers.mts'

const tree = disposable()

const SIGNPOST = 'contextcentral.map'
const NO_MAP = /^context-central where: no context map found from /
const PASSED = ['--check', './check.sh', '--exit', '0']

type Where = { mapDir: string, covered: string | null, workTree: { root: string, main: string } | null }
type Run = { repo: string, commit: string, branch: string, dirty: boolean }

function made(options: Parameters<typeof mapWithReposOutside>[0] = {}) {
  const one = mapWithReposOutside(options)
  tree(one.base)
  return one
}

const withEnv = (one: MapWithReposOutside, cwd: string, env: Env = {}) => ({ cwd, env: { ...one.env, ...env } })
const where = (one: MapWithReposOutside, cwd: string, env: Env = {}) => run(['where'], withEnv(one, cwd, env))
const whereJson = (one: MapWithReposOutside, cwd: string, env: Env = {}) => JSON.parse(run(['where', '--json'], withEnv(one, cwd, env)).stdout) as Where
const covered = (one: MapWithReposOutside, cwd: string) => whereJson(one, cwd).covered
const signpost = (one: MapWithReposOutside, dir: string, value: string) => git(one, dir, 'config', '--local', SIGNPOST, value)
const headOf = (one: MapWithReposOutside, dir: string) => git(one, dir, 'rev-parse', 'HEAD', '--abbrev-ref', 'HEAD').stdout.trim().split('\n')
const placesOf = (repo: Outside) => [repo.checkout, ...repo.trees].map(checkout => ({ repo, checkout, folder: checkout + repo.folder.slice(repo.checkout.length) }))
const below = ({ repo, folder }: { repo: Outside, folder: string }) => join(folder, repo.name === 'app' ? 'src' : 'docs')

function workTreeOf(one: MapWithReposOutside, repo: Outside, checkout: string) {
  if (checkout !== repo.checkout) return { root: checkout, main: repo.checkout }
  return repo.name === 'bare' ? { root: checkout, main: join(one.base, 'bare.git') } : null
}

for (const layout of ['inner', 'root'] as const) {
  test(`from a repo outside the estate root whose git config names a map in the ${layout} layout, and from each git work tree of it, where gives the map, the repo and the work tree`, async () => {
    const one = made({ layout })
    const asked = one.repos.flatMap(placesOf).flatMap(place => [place.folder, below(place)].map(cwd => ({ ...place, cwd })))

    const answers = await together(asked.map(({ cwd }) => ({ args: ['where', '--json'], options: withEnv(one, cwd) })))

    assert.equal(asked.length, 40)
    asked.forEach(({ repo, checkout, cwd }, at) => {
      const { mapDir, covered, workTree } = JSON.parse(answers[at].stdout || '{}') as Where
      assert.deepEqual({ mapDir, covered, workTree }, { mapDir: one.mapDir, covered: `repo:${repo.name}`, workTree: workTreeOf(one, repo, checkout) }, cwd)
    })
  })
}

test('from such a repo and each git work tree of it resolve gives the notes of an item, standards the folder of that checkout, and proof records its commit and its branch, none of them told which repo', async () => {
  const one = made()
  const places = one.repos.flatMap(placesOf)

  const [resolved, standards, proven] = await Promise.all([['resolve', 'PROJ-12'], ['standards', '--json'], ['proof', 'PROJ-12', ...PASSED]].map(args => together(places.map(place => ({ args, options: withEnv(one, below(place)) })))))

  const runs = readFileSync(join(one.mapDir, 'work/PROJ-12/proof.jsonl'), 'utf8').trimEnd().split('\n').map(line => JSON.parse(line) as Run)
  places.forEach(({ repo, checkout, folder }, at) => {
    const [commit, branch] = headOf(one, checkout)
    const { root } = (JSON.parse(standards[at].stdout) as { repo: string, root: string }[]).find(found => found.repo === repo.name)!
    assert.equal(resolved[at].stdout.split('\n')[0], 'Context for work item PROJ-12:', folder)
    assert.equal(root, folder)
    assert.equal(proven[at].stdout, `recorded: ${repo.name} "./check.sh" exit 0 at ${commit.slice(0, 7)} on ${branch}\n`, folder)
    assert.equal(runs.filter(run => run.repo === repo.name && run.commit === commit && run.branch === branch && !run.dirty).length, 1, folder)
  })
})

test('the other repos of the map keep the folder they are registered at, seen from a repo outside the estate root', () => {
  const one = made({ only: ['web', 'api'] })
  const [web] = one.repos

  const seen = JSON.parse(run(['standards', '--json'], withEnv(one, web.trees[1])).stdout) as { root: string }[]

  assert.deepEqual(seen.map(({ root }) => root), [web.trees[1], join(one.hub, 'api')])
})

test('a standards file listed under a link in the map is given from the checkout the command is run in, and from the map where that checkout lacks it', () => {
  const one = made({ only: ['api'], config: { repos: [{ name: 'api', standards: ['api/RULES.md', 'api/OWN.md'] }] } })
  const [api] = one.repos
  writeFileSync(join(api.checkout, 'OWN.md'), '# Kept on this machine\n')

  const listed = (cwd: string) => run(['standards', 'api'], withEnv(one, cwd)).stdout.split('\n').slice(1, 3)

  assert.deepEqual(listed(api.trees[1]), [`- ${join(api.trees[1], 'RULES.md')}`, `- ${join(one.hub, 'api', 'OWN.md')}`])
  assert.deepEqual(listed(api.checkout), [`- ${join(api.checkout, 'RULES.md')}`, `- ${join(api.checkout, 'OWN.md')}`])
})

test('detect in such a repo names the map as the existing one', () => {
  const one = made({ only: ['web'], trees: false })

  assert.equal((JSON.parse(run(['detect', '--json'], withEnv(one, one.repos[0].checkout)).stdout) as { existingMap: { mapDir: string } }).existingMap.mapDir, one.mapDir)
})

test('a number is read through the connection that serves the repo at hand, from a repo outside the estate root and from a work tree of it', () => {
  const holding = (repo: string) => ({ holds: 'pull-requests', preset: 'github', repos: [repo] })
  const one = made({ only: ['web', 'api'], config: { connections: { shop: holding('web'), back: holding('api') } } })

  for (const [at, name] of ['shop', 'back'].entries()) {
    for (const cwd of [one.repos[at].checkout, ...one.repos[at].trees]) {
      assert.equal(run(['connections', '--pr', '#12'], withEnv(one, cwd)).stdout.split(' | ')[0], name, cwd)
    }
  }
})

test('a folder of the checkout beside the one registered is not the repo, in the main checkout as in a work tree', () => {
  const one = made({ only: ['app'] })

  for (const checkout of [one.repos[0].checkout, ...one.repos[0].trees]) {
    assert.equal(covered(one, join(checkout, 'docs')), null, checkout)
    assert.equal(covered(one, checkout), null, checkout)
  }
})

test('of two folders of one checkout that are registered, the deeper one is the repo, whichever comes first', () => {
  const [whole, part] = [{ name: 'whole', path: '../mono' }, { name: 'part', path: '../mono/packages/app' }]
  for (const repos of [[whole, part], [part, whole]]) {
    const one = made({ only: ['app'], config: { repos } })
    for (const checkout of [one.repos[0].checkout, one.repos[0].trees[1]]) {
      assert.deepEqual([join(checkout, 'packages/app/src'), join(checkout, 'docs')].map(cwd => covered(one, cwd)), ['repo:part', 'repo:whole'])
    }
  }
})

test('where two checkouts of one repository are registered, each is its own repo, and another work tree counts as the main checkout', () => {
  const one = made({ only: ['web'], config: { repos: [{ name: 'next', path: '../web-limit' }, { name: 'web', path: '../web' }] } })
  const [web] = one.repos

  assert.deepEqual([web.checkout, web.trees[1], web.trees[2]].map(cwd => covered(one, cwd)), ['repo:web', 'repo:next', 'repo:web'])
  assert.deepEqual(whereJson(one, web.trees[2]).workTree, { root: web.trees[2], main: web.checkout })
  const rootsFrom = (cwd: string) => (JSON.parse(run(['standards', '--json'], withEnv(one, cwd)).stdout) as { root: string }[]).map(({ root }) => root)
  for (const cwd of [web.checkout, web.trees[1]]) assert.deepEqual(rootsFrom(cwd), [web.trees[1], web.checkout], cwd)
  assert.deepEqual(rootsFrom(web.trees[2]), [join(one.hub, '../web-limit'), web.trees[2]])
})

test('a folder the estate leaves alone stays silent where a repo outside lies in it, named as the folder is spelled or as the repo is registered', () => {
  const spelled = made({ only: ['web'], config: { leftAlone: ['.worktrees'] } })
  const registered = made({ only: ['web', 'api'], config: { leftAlone: ['../web', 'api/docs'] } })

  assert.deepEqual([spelled.repos[0].trees[2], spelled.repos[0].trees[1]].map(cwd => covered(spelled, cwd)), [null, 'repo:web'])
  assert.deepEqual([registered.repos[0].checkout, registered.repos[0].trees[1]].map(cwd => covered(registered, cwd)), [null, null])
  assert.deepEqual([registered.repos[1].checkout, join(registered.repos[1].trees[1], 'docs')].map(cwd => covered(registered, cwd)), ['repo:api', null])
})

test('a map that lies in the repository whose other folder it registers answers in both, and what lies under its own root is not that repo', () => {
  const map = { contextCentral: 1, name: 'acme', repos: [{ name: 'shop', path: '../shop' }] }
  const one = checkout({ '.gitignore': '.context-central/\n', 'hub/.context-central/estate.json': map, 'hub/notes/a.md': '# A\n', 'shop/app.js': 'export {}\n' }, 'mono')
  tree(one.base)
  const linked = workTree(one, join(one.base, 'linked'))
  git(one, one.main, 'config', '--local', SIGNPOST, join(one.main, 'hub/.context-central'))
  const seen = (cwd: string) => {
    const { covered, workTree } = JSON.parse(run(['where', '--json'], { cwd, env: one.env }).stdout) as Where
    return [covered, workTree?.root ?? null]
  }

  assert.deepEqual(seen(join(one.main, 'shop')), ['repo:shop', null])
  assert.deepEqual(seen(join(linked, 'shop')), ['repo:shop', linked])
  assert.deepEqual(seen(join(one.main, 'hub/notes')), ['inside', null])
  assert.deepEqual(seen(join(linked, 'hub/notes')), ['inside', linked])
})

test('a repo registered in the estate root and again as a work tree outside it is taken from the entry inside, as before', () => {
  const one = checkout({ 'README.md': '# web\n' }, 'web', { 'estate.json': { contextCentral: 1, name: 'acme', repos: [{ name: 'next', path: '../elsewhere/next' }, { name: 'web' }] } })
  tree(one.base)
  const outside = tree(makeTree({}))
  const next = workTree(one, join(outside, 'next'))
  writeFileSync(join(one.base, 'estate.json'), JSON.stringify({ contextCentral: 1, name: 'acme', repos: [{ name: 'next', path: next }, { name: 'web' }] }))

  assert.equal((JSON.parse(run(['where', '--json'], { cwd: next, env: one.env }).stdout) as Where).covered, 'repo:web')
})

test('a signpost that leads to no folder, to a folder with no map, or that is empty or a relative path is passed over', () => {
  const one = made({ only: ['web'], signposts: false })
  const [{ checkout, trees }] = one.repos

  for (const value of [join(one.base, 'nowhere'), join(one.base, 'source'), '', '../hub/.context-central']) {
    signpost(one, checkout, value)
    for (const cwd of [checkout, trees[1]]) assert.match(where(one, cwd).stderr, NO_MAP, value)
  }
  writeFileSync(join(checkout, '.git/config'), '[contextcentral]\n\tmap\n')
  assert.match(where(one, checkout).stderr, NO_MAP)
})

test('a signpost to a map that does not register the repo, or registers another clone of it, is passed over', () => {
  const one = made({ only: ['web'], trees: false })
  const clone = join(one.base, 'clone')
  git(one, one.base, 'clone', '-q', one.repos[0].checkout, clone)
  const unknown = where(one, clone)
  signpost(one, clone, one.mapDir)
  const another = where(one, clone)
  writeFileSync(join(one.mapDir, 'estate.json'), JSON.stringify({ contextCentral: 1, name: 'acme', repos: [{ name: 'source', path: '../source' }] }))

  for (const result of [unknown, another, where(one, one.repos[0].checkout)]) assert.match(result.stderr, NO_MAP)
})

test("a signpost in the person's own git config, in an included file or in the environment is not read, and a GIT_DIR that names another repository changes nothing", () => {
  const one = made({ only: ['web'], signposts: false, trees: false })
  const [{ checkout }] = one.repos
  appendFileSync(join(one.base, 'gitconfig'), `[contextcentral]\n\tmap = ${JSON.stringify(one.mapDir)}\n`)
  appendFileSync(join(checkout, '.git/config'), `[include]\n\tpath = ${JSON.stringify(join(one.base, 'gitconfig'))}\n# contextcentral\n`)
  const ofTheEnvironment = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: SIGNPOST, GIT_CONFIG_VALUE_0: one.mapDir }

  assert.equal(git(one, checkout, 'config', SIGNPOST).stdout.trim(), one.mapDir)
  assert.match(where(one, checkout, ofTheEnvironment).stderr, NO_MAP)
  signpost(one, checkout, one.mapDir)
  assert.equal(whereJson(one, checkout, { GIT_DIR: join(one.base, 'source/.git') }).covered, 'repo:web')
})

test('a signpost git cannot read, for want of git or for a config it cannot parse, is passed over', () => {
  const one = made({ only: ['web'], trees: false })
  const [{ checkout }] = one.repos

  assert.match(where(one, checkout, { PATH: tree(makeTree({})) }).stderr, NO_MAP)
  appendFileSync(join(checkout, '.git/config'), '[broken\n')
  assert.match(where(one, checkout).stderr, NO_MAP)
})

test('the section of a signpost is read in any case of its letters, and the last of several values counts', () => {
  const one = made({ only: ['web'], signposts: false, trees: false })
  const [{ checkout }] = one.repos
  appendFileSync(join(checkout, '.git/config'), `[ContextCentral]\n\tMAP = /nowhere\n\tMap = ${JSON.stringify(one.mapDir)}\n`)

  assert.equal(covered(one, checkout), 'repo:web')
})

test("a signpost may name the estate root of a map that sits in it, and a name with a space and a letter outside ASCII is followed", () => {
  const one = made({ only: ['web'], trees: false })
  const [{ checkout }] = one.repos
  signpost(one, checkout, one.hub)
  const atTheRoot = whereJson(one, checkout)
  const other = join(one.base, 'café hub')
  mkdirSync(join(other, '.context-central'), { recursive: true })
  writeFileSync(join(other, '.context-central/estate.json'), JSON.stringify({ contextCentral: 1, name: 'café', repos: [{ name: 'web', path: '../web' }] }))
  signpost(one, checkout, join(other, '.context-central'))

  assert.equal(atTheRoot.mapDir, one.mapDir)
  assert.deepEqual([whereJson(one, checkout).mapDir, covered(one, checkout)], [join(other, '.context-central'), 'repo:web'])
})

test('a map in the folder or above it is found before the one a signpost leads to', () => {
  const one = made({ only: ['web'], files: { 'far/estate.json': { contextCentral: 1, name: 'far', repos: [] } } })
  const [{ checkout, trees }] = one.repos
  const own = join(checkout, '.context-central')
  const under = join(one.base, 'far', 'web')
  git(one, checkout, 'worktree', 'add', '-q', '-b', 'work/far', under)
  mkdirSync(own)
  writeFileSync(join(own, 'estate.json'), JSON.stringify({ ...SOLO_CONFIG, name: 'own' }))

  assert.equal(whereJson(one, checkout).mapDir, own)
  assert.equal(whereJson(one, under).mapDir, join(one.base, 'far'))
  assert.equal(whereJson(one, trees[2]).mapDir, one.mapDir)
})

test('a map whose settings do not read gives in the repo the fault it gives in its own folder', () => {
  const one = made({ only: ['web'] })
  writeFileSync(join(one.mapDir, 'estate.json'), '{ "contextCentral": 1, "name": ')

  const inItsFolder = where(one, one.hub)

  assert.match(inItsFolder.stderr, /estate\.json: not valid JSON/)
  for (const cwd of [one.repos[0].checkout, ...one.repos[0].trees]) assert.deepEqual(where(one, cwd), inItsFolder)
})

test('a repo in no git repository finds no map from its folder, and a git folder that is gone is no checkout', () => {
  const one = made({ only: ['web'], config: { repos: [{ name: 'web', path: '../web' }, { name: 'plain', path: '../plain' }] }, files: { 'plain/a.txt': 'a\n' } })
  const [{ checkout, trees }] = one.repos
  rmSync(join(checkout, '.git'), { recursive: true })

  for (const cwd of [join(one.base, 'plain'), checkout, trees[1]]) assert.match(where(one, cwd).stderr, NO_MAP, cwd)
})

function withSettingsIn(one: MapWithReposOutside, checkout: string) {
  mkdirSync(join(checkout, '.context-central'))
  cpSync(join(one.mapDir, 'estate.json'), join(checkout, '.context-central/estate.json'))
}

test('settings that git does not track in a work tree of a repo outside are a draft and never a map, wherever the work tree lies, and in the main checkout they are the map of its own', () => {
  const one = made({ only: ['web', 'bare'] })
  const [web, bare] = one.repos

  for (const checkout of [...web.trees, bare.checkout, ...bare.trees]) {
    withSettingsIn(one, checkout)
    for (const cwd of [checkout, join(checkout, '.context-central')]) assert.equal(whereJson(one, cwd).mapDir, one.mapDir, cwd)
  }
  const nested = join(web.trees[1], '.worktrees', 'nested')
  git(one, web.checkout, 'worktree', 'add', '-q', '-b', 'work/nested', nested)
  assert.equal(whereJson(one, nested).mapDir, one.mapDir)
  withSettingsIn(one, web.checkout)
  assert.equal(whereJson(one, web.checkout).mapDir, join(web.checkout, '.context-central'))
})

test("settings that git tracks in a work tree of such a repo, or that no git can be asked about, are that work tree's own map", () => {
  const one = made({ only: ['web'] })
  const [kept, unasked] = one.repos[0].trees
  for (const checkout of [kept, unasked]) withSettingsIn(one, checkout)
  git(one, kept, 'add', '-f', '.context-central/estate.json')

  assert.equal(whereJson(one, kept).mapDir, join(kept, '.context-central'))
  assert.equal(whereJson(one, unasked, { PATH: tree(makeTree({})) }).mapDir, join(unasked, '.context-central'))
})

test("where the map a signpost leads to does not read, settings drafted in a work tree give way to its fault, and a map above a work tree that does not read takes no map from it", () => {
  const signposted = made({ only: ['web'] })
  const above = made({ only: ['web'], signposts: false })
  for (const one of [signposted, above]) {
    withSettingsIn(one, one.repos[0].trees[1])
    withSettingsIn(one, one.repos[0].trees[2])
    writeFileSync(join(one.mapDir, 'estate.json'), '{ "contextCentral": 1, "name": ')
  }

  assert.match(where(signposted, signposted.repos[0].trees[1]).stderr, /estate\.json: not valid JSON/)
  assert.equal(whereJson(above, above.repos[0].trees[2]).mapDir, join(above.repos[0].trees[2], '.context-central'))
})

const signposted = (one: MapWithReposOutside, cwd: string, ...names: string[]) => run(['signpost', ...names], withEnv(one, cwd))
const valueIn = (one: MapWithReposOutside, dir: string) => git(one, dir, 'config', '--local', '--get-all', SIGNPOST).stdout.trimEnd()
const configOf = (one: MapWithReposOutside, { name, checkout }: Outside) => join(one.base, ...({ bare: ['bare.git'], sub: ['super', '.git', 'modules', 'sub'] }[name] ?? [relative(one.base, checkout), '.git']), 'config')
const lines = (...said: string[]) => said.map(line => `${line}\n`).join('')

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
