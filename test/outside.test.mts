import assert from 'node:assert/strict'
import { appendFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { SIGNPOST, SOLO_CONFIG, belowIt, byTrueNames, checkout, disposable, fewAtATime, git, makeTree, mapWithReposOutside, placesOf, run, signpost, whereJson, withEnv, workTree } from './helpers.mts'
import type { Env, MapWithReposOutside, Outside, Where } from './helpers.mts'

const tree = disposable()

const NO_MAP = /^context-central where: no context map found from /
const PASSED = ['--check', './check.sh', '--exit', '0']

type Run = { repo: string, commit: string, branch: string, dirty: boolean }

function made(options: Parameters<typeof mapWithReposOutside>[0] = {}) {
  const one = mapWithReposOutside(options)
  tree(one.base)
  return one
}

const where = (one: MapWithReposOutside, cwd: string, env: Env = {}) => run(['where'], withEnv(one, cwd, env))
const covered = (one: MapWithReposOutside, cwd: string) => whereJson(one, cwd).covered
const headOf = (one: MapWithReposOutside, dir: string) => git(one, dir, 'rev-parse', 'HEAD', '--abbrev-ref', 'HEAD').stdout.trim().split('\n')

function workTreeOf(one: MapWithReposOutside, repo: Outside, checkout: string) {
  if (checkout !== repo.checkout) return { root: checkout, main: repo.checkout }
  return repo.name === 'bare' ? { root: checkout, main: join(one.base, 'bare.git') } : null
}

for (const layout of ['inner', 'root'] as const) {
  test(`from a repo outside the estate root whose git config names a map in the ${layout} layout, and from each git work tree of it, where gives the map, the repo and the work tree`, async () => {
    const one = made({ layout })
    const asked = one.repos.flatMap(placesOf).flatMap(place => [place.folder, belowIt(place)].map(cwd => ({ ...place, cwd })))

    const answers = await fewAtATime(asked.map(({ cwd }) => ({ args: ['where', '--json'], options: withEnv(one, cwd) })))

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

  const asked = (...args: string[]) => fewAtATime(places.map(place => ({ args, options: withEnv(one, belowIt(place)) })))
  const [resolved, standards, proven] = [await asked('resolve', 'PROJ-12'), await asked('standards', '--json'), await asked('proof', 'PROJ-12', ...PASSED)]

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
  assert.deepEqual([web.trees[2], web.trees[1]].map(cwd => whereJson(one, cwd).workTree), [web.trees[2], web.trees[1]].map(root => ({ root, main: web.checkout })))
  const rootsFrom = (cwd: string) => (JSON.parse(run(['standards', '--json'], withEnv(one, cwd)).stdout) as { root: string }[]).map(({ root }) => root)
  for (const cwd of [web.checkout, web.trees[1]]) assert.deepEqual(rootsFrom(cwd), [web.trees[1], web.checkout], cwd)
  assert.deepEqual(rootsFrom(web.trees[2]), [join(one.hub, '../web-limit'), web.trees[2]])
})

test('a folder the estate leaves alone stays silent where a repo outside lies in it, named as the folder is spelled or as the repo is registered', () => {
  const spelled = made({ only: ['web'], config: { leftAlone: ['.worktrees', 'scratch'] }, files: { 'hub/scratch/a.md': '# A\n' } })
  const registered = made({ only: ['web', 'api'], config: { leftAlone: ['../web', 'api/docs'] } })

  assert.deepEqual([spelled.repos[0].trees[2], spelled.repos[0].trees[1], join(spelled.hub, 'scratch')].map(cwd => covered(spelled, cwd)), [null, 'repo:web', null])
  assert.deepEqual([registered.repos[0].checkout, registered.repos[0].trees[1]].map(cwd => covered(registered, cwd)), [null, null])
  assert.deepEqual([registered.repos[1].checkout, join(registered.repos[1].trees[1], 'docs')].map(cwd => covered(registered, cwd)), ['repo:api', null])
})

test('a map that lies in the repository whose other folder it registers answers in both, and what lies under its own root is not that repo', () => {
  const map = { contextCentral: 1, name: 'acme', repos: [{ name: 'shop', path: '../shop' }] }
  const one = byTrueNames(checkout({ '.gitignore': '.context-central/\n', 'hub/.context-central/estate.json': map, 'hub/notes/a.md': '# A\n', 'shop/app.js': 'export {}\n' }, 'mono'))
  tree(one.base)
  const linked = workTree(one, join(one.base, 'linked'))
  git(one, one.main, 'config', '--local', SIGNPOST, join(one.main, 'hub/.context-central'))
  const seen = (cwd: string) => {
    const { covered, workTree } = JSON.parse(run(['where', '--json'], { cwd, env: one.env }).stdout) as Where
    return [covered, workTree?.root ?? null]
  }

  const each = () => [join(one.main, 'shop'), join(linked, 'shop'), join(one.main, 'hub/notes'), join(linked, 'hub/notes')].map(seen)
  const expected = [['repo:shop', null], ['repo:shop', linked], ['inside', null], ['inside', linked]]
  assert.deepEqual(each(), expected)
  assert.equal(run(['draft', 'estate.json'], { cwd: join(linked, 'shop'), env: one.env }).stdout, `${join(linked, '.context-central/estate.json')}\n`)
  assert.deepEqual(each(), expected)
})

test("settings drafted in a work tree of the map's own repository leave it a work tree, where another work tree of it is registered beside it", () => {
  const one = checkout({ '.gitignore': '.context-central/\n.worktrees/\n', '.context-central/estate.json': { contextCentral: 1, name: 'acme', repos: [{ name: 'hub', path: '.' }, { name: 'next', path: '../hub-next' }] }, '.context-central/concepts/a.md': '# A\n' }, 'hub')
  tree(one.base)
  workTree(one, join(one.base, 'hub-next'), 'work/next')
  const third = workTree(one, join(one.main, '.worktrees/third'), 'work/third')
  const from = { cwd: third, env: one.env }
  const seen = () => run(['where'], from).stdout
  const before = seen()

  writeFileSync(run(['draft', 'concepts/a.md'], from).stdout.trim(), '# B\n')
  run(['draft', 'estate.json'], from)

  assert.match(before, /^work tree: /m)
  assert.equal(seen(), before)
  assert.equal(run(['take'], from).stdout, 'took concepts/a.md\n')
})

test('a repo registered in the estate root and again as a work tree outside it is taken from the entry inside, as before', () => {
  const one = checkout({ 'README.md': '# web\n' }, 'web', { 'estate.json': { contextCentral: 1, name: 'acme', repos: [{ name: 'next', path: '../elsewhere/next' }, { name: 'web' }] } })
  tree(one.base)
  const outside = tree(makeTree({}))
  const next = workTree(one, join(outside, 'next'))
  writeFileSync(join(one.base, 'estate.json'), JSON.stringify({ contextCentral: 1, name: 'acme', repos: [{ name: 'next', path: next }, { name: 'web' }] }))

  assert.equal((JSON.parse(run(['where', '--json'], { cwd: next, env: one.env }).stdout) as Where).covered, 'repo:web')
})

test("a map inside the folder of the repo it registers keeps its own folder, and the rest of the checkout is the repo", () => {
  const one = checkout({ '.gitignore': '.context-central/\n', 'hub/.context-central/estate.json': { contextCentral: 1, name: 'acme', repos: [{ name: 'mono', path: '..' }] }, 'hub/notes/a.md': '# A\n', 'src/app.js': 'export {}\n' }, 'mono')
  tree(one.base)
  git(one, one.main, 'config', '--local', SIGNPOST, join(one.main, 'hub/.context-central'))
  const seen = (cwd: string) => (JSON.parse(run(['where', '--json'], { cwd: join(one.main, cwd), env: one.env }).stdout) as Where).covered

  assert.deepEqual(['src', 'hub/notes', 'hub'].map(seen), ['repo:mono', 'inside', 'root'])
})

test('a clone of another repository inside the estate root is not the repo that is registered above that root', () => {
  const map = { contextCentral: 1, name: 'acme', repos: [{ name: 'mono', path: '..' }] }
  const one = checkout({ '.gitignore': 'hub/\n', 'hub/.context-central/estate.json': map }, 'mono')
  tree(one.base)
  const nested = join(one.main, 'hub/nested')
  git(one, one.main, 'init', '-q', nested)
  git(one, one.main, 'config', '--local', SIGNPOST, join(one.main, 'hub/.context-central'))

  assert.equal((JSON.parse(run(['where', '--json'], { cwd: nested, env: one.env }).stdout) as Where).covered, 'inside')
  assert.equal((JSON.parse(run(['where', '--json'], { cwd: one.main, env: one.env }).stdout) as Where).covered, 'repo:mono')
})

test('a submodule in the folder of such a repo finds the map once it is registered and has a signpost of its own', () => {
  const one = made({ only: ['web'], trees: false })
  const [{ checkout: web }] = one.repos
  git(one, web, 'submodule', 'add', '-q', join(one.base, 'source'), 'vendor/lib')
  const lib = join(web, 'vendor/lib')

  assert.match(where(one, lib).stderr, /no context map found/)
  writeFileSync(join(one.mapDir, 'estate.json'), JSON.stringify({ contextCentral: 1, name: 'acme', repos: [{ name: 'web', path: '../web' }, { name: 'lib', path: '../web/vendor/lib' }] }))
  assert.equal(run(['signpost'], withEnv(one, one.hub)).code, 0)
  assert.equal(whereJson(one, lib).covered, 'repo:lib')
  assert.equal(whereJson(one, web).covered, 'repo:web')
})

test('a checkout inside the folder of an inner map is not a repo of its own there, while one whose work tree is registered outside that folder is', () => {
  const one = made({ only: [], config: { repos: [{ name: 'part', path: 'part' }, { name: 'next', path: '../next' }] }, files: { 'hub/part/a.txt': 'a\n', 'hub/whole/a.txt': 'a\n' } })
  for (const name of ['part', 'whole']) for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-q', '-m', 'first']]) git(one, join(one.hub, name), ...args)
  git(one, join(one.hub, 'whole'), 'worktree', 'add', '-q', '-b', 'next', join(one.base, 'next'))

  assert.deepEqual(['part', 'whole'].map(name => covered(one, join(one.hub, name))), ['inside', 'repo:next'])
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

for (const signposts of [true, false]) {
  test(`settings drafted in a work tree leave it on the map it was on where the repo keeps a map of its own and has ${signposts ? 'a' : 'no'} signpost, in the map's folder as beside it`, () => {
    const one = made({ only: ['web'], signposts })
    const [{ checkout, trees }] = one.repos
    mkdirSync(join(checkout, '.context-central'))
    writeFileSync(join(checkout, '.context-central/estate.json'), JSON.stringify(SOLO_CONFIG))

    for (const [cwd, mapDir] of [[trees[2], one.mapDir], [trees[1], join(checkout, '.context-central')]]) {
      assert.equal(whereJson(one, cwd).mapDir, mapDir, cwd)
      const draft = run(['draft', 'estate.json'], withEnv(one, cwd)).stdout.trim()
      assert.equal(draft, join(cwd, '.context-central/estate.json'))
      assert.equal(readFileSync(draft, 'utf8'), readFileSync(join(mapDir, 'estate.json'), 'utf8'))
      assert.equal(whereJson(one, cwd).mapDir, mapDir, cwd)
    }
  })
}

test("a map of the root layout at the top of a work tree in the map's folder is that work tree's own, whether git tracks it or not", () => {
  const one = made({ only: ['web'] })
  const inHub = one.repos[0].trees[2]
  writeFileSync(join(inHub, 'estate.json'), JSON.stringify(SOLO_CONFIG))

  assert.equal(whereJson(one, inHub).mapDir, inHub)
})

test('settings in a work tree that lies under a map which does not register the repo are its own, whether a signpost or a record of drafts is there', () => {
  const one = made({ only: ['web', 'api'], signposts: false, files: { 'other/estate.json': { contextCentral: 1, name: 'other' } } })
  const [web, api] = one.repos
  signpost(one, web.checkout, one.mapDir)
  for (const { name, checkout } of [web, api]) {
    const under = join(one.base, 'other', name)
    git(one, checkout, 'worktree', 'add', '-q', '-b', 'work/under', under)
    mkdirSync(join(under, '.context-central'))
    writeFileSync(join(under, '.context-central/estate.json'), JSON.stringify(SOLO_CONFIG))
    if (name === 'api') writeFileSync(join(under, '.context-central/.drafted.json'), '{}\n')

    assert.equal(whereJson(one, under).mapDir, join(under, '.context-central'), name)
  }

  writeFileSync(join(one.base, 'other/estate.json'), '{ "contextCentral": 1, "name": ')
  assert.equal(whereJson(one, join(one.base, 'other/web')).mapDir, join(one.base, 'other/web/.context-central'))
})

test("settings that git tracks in a work tree of such a repo, or that no git can be asked about, are that work tree's own map", () => {
  const one = made({ only: ['web'] })
  const [kept, ...unasked] = one.repos[0].trees
  for (const checkout of [kept, ...unasked]) withSettingsIn(one, checkout)
  git(one, kept, 'add', '-f', '.context-central/estate.json')

  assert.equal(whereJson(one, kept).mapDir, join(kept, '.context-central'))
  for (const checkout of unasked) assert.equal(whereJson(one, checkout, { PATH: tree(makeTree({})) }).mapDir, join(checkout, '.context-central'))
})

test("where the map a signpost leads to does not read, settings in a work tree give way to its fault, as drafted ones do to one above it, and a map above a work tree that does not read takes no map of its own from it", () => {
  const signposted = made({ only: ['web'] })
  const above = made({ only: ['web', 'api'], signposts: false })
  const drafted = above.repos[1].trees[2]
  run(['draft', 'estate.json'], withEnv(above, drafted))
  for (const one of [signposted, above]) {
    withSettingsIn(one, one.repos[0].trees[1])
    withSettingsIn(one, one.repos[0].trees[2])
    writeFileSync(join(one.mapDir, 'estate.json'), '{ "contextCentral": 1, "name": ')
  }

  for (const [one, cwd] of [[signposted, signposted.repos[0].trees[1]], [signposted, signposted.repos[0].trees[2]], [above, drafted]] as const) assert.match(where(one, cwd).stderr, /estate\.json: not valid JSON/, cwd)
  assert.equal(whereJson(above, above.repos[0].trees[2]).mapDir, join(above.repos[0].trees[2], '.context-central'))
})
