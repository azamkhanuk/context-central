import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { checkout, disposable, git, isLinked, lines, mapWithReposOutside, notOnWindows, placesOf, run, signpost, whereJson, withEnv, workTree } from './helpers.mts'
import type { Env, MapWithReposOutside, Outside } from './helpers.mts'

const tree = disposable()

function made(options: Parameters<typeof mapWithReposOutside>[0] = {}) {
  const one = mapWithReposOutside(options)
  tree(one.base)
  return one
}

const PASSED = ['--check', './check.sh', '--exit', '0']
const STATE = 'work/PROJ-12/STATE.md'
const draft = (one: MapWithReposOutside, cwd: string, ...paths: string[]) => run(['draft', ...paths], withEnv(one, cwd))
const take = (one: MapWithReposOutside, cwd: string, ...args: string[]) => run(['take', ...args], withEnv(one, cwd))
const linkedOf = (repo: Outside) => placesOf(repo).filter(({ checkout }) => isLinked(repo, checkout))
const shownByGit = (one: MapWithReposOutside, checkout: string) => git(one, checkout, 'status', '--porcelain', '--untracked-files=all').stdout + git(one, checkout, 'add', '-A', '--dry-run').stdout
const where = (one: MapWithReposOutside, cwd: string, env: Env = {}) => run(['where'], withEnv(one, cwd, env))
const doctorIn = (one: MapWithReposOutside, cwd: string) => run(['doctor'], withEnv(one, cwd))

for (const layout of ['inner', 'root'] as const) {
  test(`in a git work tree of a repo outside a map of the ${layout} layout a file of the map is drafted at the root of that work tree, git shows and stages nothing of it, a check is proven beside it, and take puts it into the map and leaves no folder`, () => {
    const one = made({ layout })
    const was = readFileSync(join(one.mapDir, STATE), 'utf8')

    for (const { repo, checkout, folder } of one.repos.flatMap(linkedOf)) {
      const spec = `work/PROJ-12/notes/${relative(one.base, checkout).replaceAll(/[^a-z]/g, '-')}.md`
      assert.deepEqual(draft(one, folder, STATE, spec), { code: 0, stdout: lines(join(checkout, '.context-central', STATE), join(checkout, '.context-central', spec)), stderr: '' })
      assert.equal(readFileSync(join(checkout, '.context-central', STATE), 'utf8'), was)
      writeFileSync(join(checkout, '.context-central', spec), '# A note\n')

      assert.equal(whereJson(one, folder).drafts, join(checkout, '.context-central'))
      assert.equal(shownByGit(one, checkout), '', checkout)
      assert.equal(run(['proof', 'PROJ-12', ...PASSED], withEnv(one, folder)).stdout.includes('not committed'), false, checkout)
      assert.deepEqual(take(one, folder), { code: 0, stdout: `took ${spec}\n`, stderr: '' }, repo.name)
      assert.equal(readFileSync(join(one.mapDir, spec), 'utf8'), '# A note\n')
      assert.equal(existsSync(join(checkout, '.context-central')), false, checkout)
    }
  })
}

test('a draft whose file has gone from the map leaves the others known for what they are, and one that a file stands in the way of is refused by its place', () => {
  const one = made({ only: ['web'] })
  const [, cwd] = one.repos[0].trees
  draft(one, cwd, STATE, 'repos/web.md')
  rmSync(join(one.mapDir, STATE))
  draft(one, cwd, STATE)
  writeFileSync(join(one.mapDir, 'repos/web.md'), '# web, changed\n')

  const [drafted] = draft(one, cwd, 'repos/web.md').stdout.split('\n')
  assert.equal(readFileSync(drafted, 'utf8'), '# web, changed\n')
  assert.equal(take(one, cwd).code, 0)

  mkdirSync(join(cwd, '.context-central'))
  writeFileSync(join(cwd, '.context-central/repos'), 'a file\n')
  assert.deepEqual(draft(one, cwd, 'repos/web.md'), { code: 1, stdout: '', stderr: 'context-central draft: repos is a file, not a folder, so nothing can be written under it\n' })
})

test("in the main checkout of a repo outside the estate root draft prints the map's own file, and take says that a file is written in place there", () => {
  const one = made({ trees: false })

  for (const repo of one.repos.filter(({ name }) => name !== 'bare')) {
    assert.equal(draft(one, repo.folder, STATE).stdout, `${join(one.mapDir, STATE)}\n`)
    assert.equal(take(one, repo.folder).stdout, 'Nothing to take: here a file of the map is written in place.\n')
    assert.equal(existsSync(join(repo.checkout, '.context-central')), false)
  }
})

test('a folder of the work tree that lies beside the registered one drafts at the root of the work tree all the same', () => {
  const one = made({ only: ['app'] })
  const [tree] = one.repos[0].trees

  assert.equal(draft(one, join(tree, 'docs'), STATE).stdout, `${join(tree, '.context-central', STATE)}\n`)
})

test('a work tree of a repo registered in the estate root and again outside it writes the map in place, as before', () => {
  const one = checkout({ 'README.md': '# web\n' }, 'acme/web', { 'acme/estate.json': { contextCentral: 1, name: 'acme', repos: [{ name: 'next', path: '../next' }, { name: 'web' }] } })
  tree(one.base)
  const next = workTree(one, join(one.base, 'next'))

  assert.equal(run(['draft', STATE], { cwd: next, env: one.env }).stdout, `${join(one.base, 'acme', STATE)}\n`)
})

test("a draft in such a work tree is kept where the map's file has changed since, with a copy to compare that git does not show, and is taken with --over", () => {
  const one = made({ only: ['web'] })
  const [, checkout] = one.repos[0].trees
  const drafts = join(checkout, '.context-central')
  draft(one, checkout, STATE)
  writeFileSync(join(drafts, STATE), '# PROJ-12, from the work tree\n')
  writeFileSync(join(one.mapDir, STATE), '# PROJ-12, from elsewhere\n')

  const kept = take(one, checkout)

  assert.equal(kept.code, 1)
  assert.equal(kept.stderr, `context-central take: kept ${STATE}: the map's file changed after this was drafted; compare it with ${join(drafts, '.in-the-map', STATE)}, a copy of the map's file as it now is, then run context-central take --over ${STATE}\n`)
  assert.equal(shownByGit(one, checkout), '')
  assert.equal(take(one, checkout, '--over', STATE).stdout, `took ${STATE}\n`)
  assert.equal(readFileSync(join(one.mapDir, STATE), 'utf8'), '# PROJ-12, from the work tree\n')
  assert.equal(existsSync(drafts), false)
})

for (const layout of ['inner', 'root'] as const) test(`settings of a map of the ${layout} layout that are drafted in such a work tree are taken into the map, and are no map meanwhile`, () => {
  const one = made({ layout, only: ['web'] })
  const [checkout] = one.repos[0].trees
  const path = draft(one, checkout, 'estate.json').stdout.trim()
  const settings = JSON.parse(readFileSync(path, 'utf8')) as { title?: string }
  writeFileSync(path, JSON.stringify({ ...settings, title: 'Acme estate' }))

  assert.equal(path, join(checkout, '.context-central/estate.json'))
  assert.equal(whereJson(one, checkout).mapDir, one.mapDir)
  assert.equal(take(one, checkout).stdout, 'took estate.json\n')
  assert.equal((JSON.parse(readFileSync(join(one.mapDir, 'estate.json'), 'utf8')) as { title: string }).title, 'Acme estate')
  assert.equal(existsSync(join(checkout, '.context-central')), false)
})

test('the drafts folder is kept out of git by a file of its own, which hides nothing beside the folder, and git worktree remove takes the work tree away with a draft in it', () => {
  const one = made({ only: ['web'] })
  const [checkout] = one.repos[0].trees
  const ignored = (path: string) => git(one, checkout, 'check-ignore', '-q', '--', path).code === 0
  draft(one, checkout, STATE)

  assert.deepEqual([`.context-central/${STATE}`, '.context-central/.gitignore', STATE, '.context-centrals/a.md'].map(ignored), [true, true, false, false])
  assert.equal(git(one, checkout, 'diff', 'HEAD', '--stat').stdout, '')
  assert.equal(git(one, one.repos[0].checkout, 'worktree', 'remove', checkout).code, 0)
})

test("a file there that is not the plugin's own is left, with the folder, and so are both where the command stands in the folder", () => {
  const one = made({ only: ['web'] })
  const [first, second] = one.repos[0].trees
  mkdirSync(join(first, '.context-central'))
  writeFileSync(join(first, '.context-central/.gitignore'), '# mine\n*\n')
  for (const checkout of [first, second]) draft(one, checkout, STATE)

  take(one, first)
  take(one, join(second, '.context-central'))

  assert.equal(readFileSync(join(first, '.context-central/.gitignore'), 'utf8'), '# mine\n*\n')
  assert.deepEqual(readdirSync(join(second, '.context-central')), ['.gitignore'])
  assert.deepEqual([take(one, second).stdout, existsSync(join(second, '.context-central'))], ['Nothing waits to be taken.\n', false])
})

test("a draft of a file the map has since lost is forgotten, and the folder made anew for it is kept out of git again", () => {
  const one = made({ only: ['web'] })
  const [checkout] = one.repos[0].trees
  draft(one, checkout, STATE)
  rmSync(join(one.mapDir, STATE))

  assert.equal(draft(one, checkout, STATE).code, 0)
  assert.equal(existsSync(join(checkout, '.context-central', STATE)), false)
  writeFileSync(join(checkout, '.context-central', STATE), '# PROJ-12, anew\n')
  assert.equal(shownByGit(one, checkout), '')
})

test('where the drafts folder cannot be written the draft is refused with the code the system gave', process.getuid?.() === 0 ? { skip: 'root writes to a folder whatever its mode' } : notOnWindows('a folder is made read-only by its mode, which Windows does not hold a write to'), () => {
  const one = made({ only: ['web'] })
  const [checkout] = one.repos[0].trees
  chmodSync(checkout, 0o555)
  const refused = [STATE, 'work/PROJ-12/SPEC.md'].map(path => draft(one, checkout, path))
  chmodSync(checkout, 0o755)

  assert.deepEqual(refused, [STATE, 'work/PROJ-12/SPEC.md'].map(path => ({ code: 1, stdout: '', stderr: `context-central draft: ${path} could not be drafted (EACCES)\n` })))
})

test('where and the index name the work tree, what it is of and what waits in it, and call a repository with no checkout of its own a repository', () => {
  const one = made({ only: ['web', 'bare'] })
  const [web, bare] = one.repos
  const HOW = 'From here a file of the map is read and written at the path context-central draft prints for it, and context-central take puts what was written into the map.'
  const shown = (cwd: string) => [where(one, cwd).stdout.split('\n').find(line => line.startsWith('work tree: ')), ...run(['index', '--absolute'], withEnv(one, cwd)).stdout.split('\n').filter(line => /^(Work tree|Drafts)/.test(line))]
  draft(one, web.trees[1], STATE)
  writeFileSync(join(web.trees[1], '.context-central', STATE), '# PROJ-12, rewritten\n')

  assert.deepEqual(shown(web.trees[1]), [`work tree: ${web.trees[1]}, of the checkout at ${web.checkout}`, `Work tree: ${web.trees[1]}, of the checkout at ${web.checkout}. ${HOW}`, `Drafts not yet in the map: 1, under ${join(web.trees[1], '.context-central')}.`])
  const ofBare = `${bare.checkout}, of the repository at ${join(one.base, 'bare.git')}`
  assert.deepEqual(shown(bare.checkout), [`work tree: ${ofBare}`, `Work tree: ${ofBare}. ${HOW}`])
})

test('a repository kept bare in a .git folder, in a folder a .git file names, or below another checkout is called a repository, and a work tree of it that is registered a checkout', () => {
  const one = made({ only: ['web', 'bare'], trees: false })
  git(one, one.base, 'init', '-q')
  const shown = (cwd: string) => where(one, cwd).stdout.split('\n').find(line => line.startsWith('work tree: '))
  const { checkout: ofBare } = one.repos[1]
  assert.equal(shown(ofBare), `work tree: ${ofBare}, of the repository at ${join(one.base, 'bare.git')}`)
  const [inside, beside] = [join(one.base, 'project'), join(one.base, 'dotted')]
  for (const [folder, gitFolder] of [[inside, '.git'], [beside, '.bare']]) {
    mkdirSync(folder)
    git(one, one.base, 'clone', '-q', '--bare', one.repos[0].checkout, join(folder, gitFolder))
    for (const name of ['first', 'second']) git(one, join(folder, gitFolder), 'worktree', 'add', '-q', '-b', name, join(folder, name))
  }
  writeFileSync(join(beside, '.git'), 'gitdir: ./.bare\n')
  const ofIt = (path: string, cwd: string) => {
    writeFileSync(join(one.mapDir, 'estate.json'), JSON.stringify({ contextCentral: 1, name: 'acme', repos: [{ name: 'lib', path }] }))
    assert.equal(run(['signpost'], withEnv(one, one.hub)).code, 0)
    return shown(cwd)
  }

  for (const folder of [inside, beside]) {
    const [second, name] = [join(folder, 'second'), relative(one.base, folder)]
    assert.equal(ofIt(`../${name}`, second), `work tree: ${second}, of the repository at ${folder}`)
    assert.equal(ofIt(`../${name}/first`, second), `work tree: ${second}, of the checkout at ${join(folder, 'first')}`)
    git(one, second, 'sparse-checkout', 'set', 'docs')
    assert.equal(ofIt(`../${name}`, second), `work tree: ${second}, of the repository at ${folder}`)
  }
})

test('doctor in a work tree that holds a map of its own, kept in git, names no draft of another work tree', () => {
  const one = checkout({ '.context-central/estate.json': { contextCentral: 1, name: 'solo', repos: [{ name: 'solo', path: '.' }] } })
  tree(one.base)
  const [next, third] = [workTree(one, join(one.base, 'next'), 'work/next'), workTree(one, join(one.base, 'third'), 'work/third')]
  mkdirSync(join(third, '.context-central/concepts'))
  writeFileSync(join(third, '.context-central/concepts/limits.md'), '# Limits\n')

  assert.match(run(['doctor'], { cwd: next, env: one.env }).stdout, /^ok   worktrees$/m)
})

test("doctor in a work tree of such a repo names the drafts that wait in a work tree of the map's own repository, and a map that does not read in a work tree of the repo takes nothing from the line", () => {
  const one = made({ only: ['web'], files: { 'hub/.gitignore': '.context-central/\n.worktrees/\n' } })
  const [{ trees }] = one.repos
  for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-q', '-m', 'first'], ['worktree', 'add', '-q', '-b', 'work/next', join(one.base, 'hub-next')]]) git(one, one.hub, ...args)
  const next = join(one.base, 'hub-next')
  draft(one, next, 'concepts/limits.md')
  writeFileSync(join(next, '.context-central/concepts/limits.md'), '# Limits\n')
  mkdirSync(join(trees[0], '.context-central'))
  writeFileSync(join(trees[0], '.context-central/estate.json'), '{ "contextCentral": 1, "name": ')
  git(one, trees[0], 'add', '-f', '.context-central/estate.json')

  for (const cwd of [one.hub, trees[1]]) assert.ok(lines(doctorIn(one, cwd).stdout).includes(`\nFIX  worktrees: 1 draft waits in ${next}; run context-central take there\n`), cwd)
})

test("doctor names the drafts that wait in the work trees of the repos outside, from the map's folder as from such a work tree, and not those of a repo that answers to another map", () => {
  const one = made({ only: ['web', 'api', 'bare', 'sub'], files: { 'other/.context-central/estate.json': { contextCentral: 1, name: 'other', repos: [{ name: 'api', path: '../far/api' }] } } })
  const [web, api, bare, sub] = one.repos
  signpost(one, api.checkout, join(one.base, 'other/.context-central'))
  const roots = [web.trees[1], bare.checkout, sub.trees[2], api.trees[1]]
  for (const root of roots) {
    draft(one, root, 'concepts/limits.md')
    writeFileSync(join(root, '.context-central/concepts/limits.md'), '# Limits\n')
  }
  draft(one, web.trees[0], STATE)
  const line = (cwd: string) => doctorIn(one, cwd).stdout.split('\n').find(said => / worktrees/.test(said))

  const expected = `FIX  worktrees: ${[...roots.slice(0, 3)].sort().map(root => `1 draft waits in ${root}`).join('; ')}; run context-central take there`
  for (const cwd of [one.hub, web.checkout, web.trees[1]]) assert.equal(line(cwd), expected, cwd)
  for (const gone of [web.trees[0], web.trees[2]]) rmSync(gone, { recursive: true })
  assert.equal(line(one.hub), expected)
  for (const root of roots.slice(0, 3)) take(one, root)
  assert.equal(line(one.hub), 'ok   worktrees')
})
