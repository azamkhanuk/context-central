import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { LOCK, NEEDS_STAND_IN, SOLO_CONFIG, SOLO_FILES, acme, checkout, disposable, git, makeTree, notOnWindows, run, solo, standIns, together, workTree } from './helpers.mts'
import type { Checkout, Env, Json, TreeFiles } from './helpers.mts'

type Run = { repo: string, check: string, exit: number, commit: string, branch: string | null, dirty: boolean, date: string, system: string }

const tree = disposable()

const RECORD = 'work/PROJ-12/proof.jsonl'
const SYSTEM = `${process.platform} ${process.arch}`
const PASSED = ['PROJ-12', '--check', './check.sh', '--exit', '0']
const NO_ANSWER = (folder: string) => `context-central proof: git gave no answer in ${folder}, so nothing was recorded\n`
const ROOT_LAYOUT = {
  'estate.json': { contextCentral: 1, name: 'solo', repos: [{ name: 'solo', path: '.', checks: ['./check.sh'] }] },
  'CLAUDE.md': '# Solo\n',
  'glossary.md': '# Glossary\n',
  'src/app.js': 'export {}\n',
  'work/PROJ-12/STATE.md': '---\nitem: PROJ-12\ntitle: Rate limit the gateway\nstatus: active\n---\n# PROJ-12: Rate limit the gateway\n',
}

const CHECKED = { checks: ['./check.sh'] }
const API_PASSED = ['PROJ-12', '--repo', 'api', '--check', './check.sh', '--exit', '0']

function mapBesideAClone(repos: Json[] = [{ name: 'api', path: '../clone', ...CHECKED }, { name: 'linked', ...CHECKED }, { name: 'web' }]) {
  const map = { 'map/estate.json': { contextCentral: 1, name: 'acme', repos }, 'map/web/README.md': '# web\n', 'map/work/PROJ-12/STATE.md': ROOT_LAYOUT['work/PROJ-12/STATE.md'] }
  const one = made(checkout({ 'src/app.js': 'export {}\n' }, 'clone', map))
  const root = join(one.base, 'map')
  symlinkSync(one.main, join(root, 'linked'), 'junction')
  return { ...one, root }
}

const A_FOLDER_NOBODY_WRITES = process.getuid?.() === 0 ? { skip: 'root writes to a folder whatever its mode' } : notOnWindows('a folder is made read-only by its mode, which Windows does not hold a write to')

const made = (one: Checkout) => (tree(one.base), one)

function soloWithAMapGitDoesNotIgnore() {
  const one = made(checkout({ 'CLAUDE.md': '# Solo\n', 'src/app.js': 'export {}\n' }))
  for (const [path, content] of Object.entries(SOLO_FILES).filter(([path]) => path.startsWith('.context-central/'))) {
    mkdirSync(dirname(join(one.main, path)), { recursive: true })
    writeFileSync(join(one.main, path), typeof content === 'string' ? content : `${JSON.stringify(content)}\n`)
  }
  return one
}
const proof = (one: Pick<Checkout, 'env'>, cwd: string, ...args: string[]) => run(['proof', ...args], { cwd, env: one.env })
const headOf = (one: Checkout, dir = one.main) => git(one, dir, 'rev-parse', 'HEAD').stdout.trim()
const mapOf = (one: Checkout) => join(one.main, '.context-central')
const text = (...path: string[]) => readFileSync(join(...path), 'utf8')
const runsIn = (...path: string[]) => text(...path).trimEnd().split('\n').map(line => JSON.parse(line) as Run)
const aRun = (commit: string, more: Partial<Run> = {}): Run => ({ repo: 'solo', check: './check.sh', exit: 0, commit, branch: 'main', dirty: false, date: '2026-01-15', system: SYSTEM, ...more })

test('a run of a recorded check is written to the proof record of the item, with the commit, the branch, the day and the system that the command read', () => {
  const one = made(solo())

  const result = proof(one, one.main, ...PASSED)

  assert.deepEqual(result, { code: 0, stdout: `recorded: solo "./check.sh" exit 0 at ${headOf(one).slice(0, 7)} on main\n`, stderr: '' })
  assert.equal(text(mapOf(one), RECORD), `${JSON.stringify(aRun(headOf(one)))}\n`)
})

test('a run that came back red is recorded with what the check exited with, and a second run is a second line', () => {
  const one = made(solo())

  proof(one, one.main, ...PASSED)
  const result = proof(one, join(one.main, 'src'), 'proj-12', '--check', './check.sh', '--exit', '3')

  assert.deepEqual(result, { code: 0, stdout: `recorded: solo "./check.sh" exit 3 at ${headOf(one).slice(0, 7)} on main\n`, stderr: '' })
  assert.deepEqual(runsIn(mapOf(one), RECORD), [aRun(headOf(one)), aRun(headOf(one), { exit: 3 })])
})

test('a run made while a file of the repo is changed, or a new one is there, is marked as made on changes that were not committed', () => {
  const one = made(solo())

  writeFileSync(join(one.main, 'src/app.js'), 'export const changed = true\n')
  const changed = proof(one, one.main, ...PASSED)
  git(one, one.main, 'checkout', '-q', '--', 'src/app.js')
  writeFileSync(join(one.main, 'src/new.js'), 'export {}\n')
  const added = proof(one, one.main, ...PASSED)

  assert.equal(changed.stdout, `recorded: solo "./check.sh" exit 0 at ${headOf(one).slice(0, 7)} on main, with changes not committed\n`)
  assert.equal(added.stdout, changed.stdout)
  assert.deepEqual(runsIn(mapOf(one), RECORD).map(held => held.dirty), [true, true])
})

test('the map and the hub are not changes that were not committed, where the map sits in the repo and git neither tracks nor ignores it', () => {
  const one = soloWithAMapGitDoesNotIgnore()
  writeFileSync(join(one.main, 'CLAUDE.md'), '# Solo\n\nA rule.\n')

  proof(one, one.main, ...PASSED)
  proof(one, one.main, ...PASSED)

  assert.match(git(one, one.main, 'status', '--porcelain').stdout, /^\?\? \.context-central\/$/m)
  assert.deepEqual(runsIn(mapOf(one), RECORD).map(held => held.dirty), [false, false])
})

test('in the root layout the node folders, the settings, the glossary and the hub are the map, and a file of the code beside them is not', () => {
  const one = made(checkout(ROOT_LAYOUT))

  proof(one, one.main, ...PASSED)
  for (const file of ['work/PROJ-12/STATE.md', 'estate.json', 'glossary.md', 'CLAUDE.md']) writeFileSync(join(one.main, file), `${text(one.main, file)}\n`)
  mkdirSync(join(one.main, 'docs'))
  writeFileSync(join(one.main, 'docs/note.md'), '# A note\n')
  proof(one, one.main, ...PASSED)
  writeFileSync(join(one.main, 'README.md'), '# Solo\n')
  proof(one, one.main, ...PASSED)

  assert.deepEqual(runsIn(one.main, RECORD).map(held => held.dirty), [false, false, true])
})

test('a run on a detached HEAD has no branch', () => {
  const one = made(solo())
  git(one, one.main, 'checkout', '-q', '--detach')

  const result = proof(one, one.main, ...PASSED)

  assert.equal(result.stdout, `recorded: solo "./check.sh" exit 0 at ${headOf(one).slice(0, 7)} on no branch\n`)
  assert.deepEqual(runsIn(mapOf(one), RECORD), [aRun(headOf(one), { branch: null })])
})

test('a run from a git work tree goes straight into the map of the main checkout, with the commit and the branch of the work tree, and leaves no draft', () => {
  const one = made(solo())
  const linked = workTree(one, join(one.base, 'tree'))
  writeFileSync(join(linked, 'src/app.js'), 'export const limited = true\n')
  git(one, linked, 'commit', '-q', '-am', 'second')

  const result = proof(one, linked, ...PASSED)

  assert.notEqual(headOf(one, linked), headOf(one))
  assert.deepEqual(result, { code: 0, stdout: `recorded: solo "./check.sh" exit 0 at ${headOf(one, linked).slice(0, 7)} on work/limit\n`, stderr: '' })
  assert.deepEqual(runsIn(mapOf(one), RECORD), [aRun(headOf(one, linked), { branch: 'work/limit' })])
  assert.equal(existsSync(join(linked, '.context-central')), false)
})

test('a draft that waits in a git work tree is not a change that was not committed', () => {
  const one = soloWithAMapGitDoesNotIgnore()
  const linked = workTree(one, join(one.base, 'tree'))
  run(['draft', 'work/PROJ-12/STATE.md'], { cwd: linked, env: one.env })

  proof(one, linked, ...PASSED)

  assert.match(git(one, linked, 'status', '--porcelain').stdout, /^\?\? \.context-central\/$/m)
  assert.deepEqual(runsIn(mapOf(one), RECORD).map(held => held.dirty), [false])
})

test('twenty runs recorded at the same moment are all in the record, each on a line of its own', async () => {
  const one = made(solo())

  const results = await together(Array.from({ length: 20 }, (_, exit) => ({ args: ['proof', 'PROJ-12', '--check', './check.sh', '--exit', String(exit)], options: { cwd: one.main, env: one.env } })))

  assert.deepEqual(results.map(result => result.code), Array(20).fill(0))
  assert.deepEqual(runsIn(mapOf(one), RECORD).map(held => held.exit).sort((a, b) => a - b), Array.from({ length: 20 }, (_, exit) => exit))
})

test('a line of the record that is no run is kept as it is, and the new run goes after it on a line of its own', () => {
  const held = 'not a run\n{"repo":"solo"}'
  const one = made(solo({ [`.context-central/${RECORD}`]: held }))

  proof(one, one.main, ...PASSED)

  assert.equal(text(mapOf(one), RECORD), `${held}\n${JSON.stringify(aRun(headOf(one)))}\n`)
})

test('a check the repo does not record is refused with the checks it does record, and nothing is written', () => {
  const one = made(solo())
  const none = made(solo({ '.context-central/estate.json': { ...SOLO_CONFIG, repos: [{ name: 'solo', path: '.' }] } }))

  assert.deepEqual(proof(one, one.main, 'PROJ-12', '--check', 'npm test', '--exit', '0'), { code: 1, stdout: '', stderr: 'context-central proof: repo solo records no check "npm test". Its checks: "./check.sh"\n' })
  assert.deepEqual(proof(none, none.main, ...PASSED), { code: 1, stdout: '', stderr: 'context-central proof: repo solo records no check "./check.sh". Its checks: none\n' })
  assert.equal(existsSync(join(mapOf(one), RECORD)), false)
})

test('an item that is not there, a folder in no registered repo and a folder no map covers are each refused', () => {
  const one = made(solo())
  const estate = tree(acme())
  const bare = tree(makeTree({}))

  assert.deepEqual(proof(one, one.main, 'PROJ-99', '--check', './check.sh', '--exit', '0'), { code: 1, stdout: '', stderr: 'context-central proof: no work item "PROJ-99"\n' })
  assert.deepEqual(run(['proof', ...PASSED], { cwd: estate }), { code: 1, stdout: '', stderr: `context-central proof: ${estate} is in no registered repo, so there is no recorded check to record; run this from the repo's folder, or name the repo with --repo\n` })
  assert.equal(run(['proof', ...PASSED], { cwd: bare }).code, 1)
  assert.match(run(['proof', ...PASSED], { cwd: bare }).stderr, /^context-central proof: no context map found from /)
})

test("a run is recorded from the map's folder for a repo named with --repo, one registered beside the map as one that a link in the map leads to, with the commit, the branch and the changes of that repo", () => {
  const one = mapBesideAClone()

  const beside = proof(one, one.root, ...API_PASSED)
  git(one, one.main, 'checkout', '-q', '-b', 'work/limit')
  writeFileSync(join(one.main, 'src/app.js'), 'export const changed = true\n')
  const linked = proof(one, one.root, 'PROJ-12', '--repo', 'linked', '--check', './check.sh', '--exit', '1')

  assert.deepEqual(beside, { code: 0, stdout: `recorded: api "./check.sh" exit 0 at ${headOf(one).slice(0, 7)} on main\n`, stderr: '' })
  assert.deepEqual(linked, { code: 0, stdout: `recorded: linked "./check.sh" exit 1 at ${headOf(one).slice(0, 7)} on work/limit, with changes not committed\n`, stderr: '' })
  assert.deepEqual(runsIn(one.root, RECORD), [aRun(headOf(one), { repo: 'api' }), aRun(headOf(one), { repo: 'linked', exit: 1, branch: 'work/limit', dirty: true })])
})

test('a repo named with --repo is the one recorded, whichever repo the command is run in', () => {
  const one = mapBesideAClone()

  assert.equal(proof(one, join(one.root, 'web'), ...API_PASSED).code, 0)

  assert.deepEqual(runsIn(one.root, RECORD).map(({ repo }) => repo), ['api'])
})

test('a run in a git work tree of a repo beside the map, or behind a link, is recorded at the commit and the branch of that work tree with --folder, given whole or from the folder of the command, and any folder below it', () => {
  const one = mapBesideAClone()
  const inside = workTree(one, join(one.main, '.worktrees', 'limit'))
  git(one, inside, 'commit', '-q', '--allow-empty', '-m', 'second')
  mkdirSync(join(inside, 'src', 'deep'))
  const line = (repo: string, more = '') => `recorded: ${repo} "./check.sh" exit 0 at ${headOf(one, inside).slice(0, 7)} on work/limit${more}\n`

  for (const repo of ['api', 'linked']) {
    for (const folder of [inside, join(inside, 'src', 'deep'), '../clone/.worktrees/limit', 'linked/.worktrees/limit']) {
      assert.deepEqual(proof(one, one.root, 'PROJ-12', '--repo', repo, '--folder', folder, '--check', './check.sh', '--exit', '0'), { code: 0, stdout: line(repo), stderr: '' }, `${repo} ${folder}`)
    }
  }
  writeFileSync(join(inside, 'src/new.js'), '')
  assert.equal(proof(one, one.root, ...API_PASSED, '--folder', inside).stdout, line('api', ', with changes not committed'))
  assert.notEqual(headOf(one, inside), headOf(one))
})

test('a repo registered as a folder below its checkout, by its path or by a link, is looked at in the same folder of the work tree that --folder names', () => {
  const map = { 'map/estate.json': { contextCentral: 1, name: 'acme', repos: [{ name: 'api', path: '../clone/api', ...CHECKED }, { name: 'link', ...CHECKED }] }, 'map/work/PROJ-12/STATE.md': ROOT_LAYOUT['work/PROJ-12/STATE.md'] }
  const one = made(checkout({ 'api/app.js': 'export {}\n', 'web/app.js': 'export {}\n' }, 'clone', map))
  const linked = workTree(one, join(one.base, 'linked'))
  writeFileSync(join(linked, 'web/app.js'), 'export const changed = true\n')
  symlinkSync(join(one.main, 'api'), join(one.base, 'map', 'link'), 'junction')
  const recorded = (repo = 'api') => proof(one, join(one.base, 'map'), 'PROJ-12', '--repo', repo, '--folder', linked, '--check', './check.sh', '--exit', '0').stdout

  const [beside, through] = [recorded(), recorded('link')]
  writeFileSync(join(linked, 'api/app.js'), 'export const changed = true\n')

  assert.equal(beside, `recorded: api "./check.sh" exit 0 at ${headOf(one, linked).slice(0, 7)} on work/limit\n`)
  assert.equal(through, beside.replace('api', 'link'))
  assert.equal(recorded(), `recorded: api "./check.sh" exit 0 at ${headOf(one, linked).slice(0, 7)} on work/limit, with changes not committed\n`)
})

test('where a repo named with --repo has other git work trees, a run with no --folder is refused, from the map as from another repo, and a work tree whose folder is gone or was made again empty does not count', () => {
  const one = mapBesideAClone()
  const refusal = (folder: string) => ({ code: 1, stdout: '', stderr: `context-central proof: repo api has other git work trees than ${folder}, and nothing says which the check ran in; name that folder with --folder\n` })
  const beside = workTree(one, join(one.base, 'beside'))

  assert.deepEqual(proof(one, one.root, ...API_PASSED), refusal(one.main))
  assert.deepEqual(proof(one, join(one.root, 'web'), ...API_PASSED), refusal(one.main))
  assert.equal(proof(one, one.root, 'PROJ-12', '--repo', 'linked', '--check', './check.sh', '--exit', '0').code, 1)
  assert.equal(existsSync(join(one.root, RECORD)), false)
  assert.equal(proof(one, one.root, ...API_PASSED, '--folder', one.main).stdout, `recorded: api "./check.sh" exit 0 at ${headOf(one).slice(0, 7)} on main\n`)
  rmSync(beside, { recursive: true })
  assert.equal(proof(one, one.root, ...API_PASSED).stdout, `recorded: api "./check.sh" exit 0 at ${headOf(one).slice(0, 7)} on main\n`)
  mkdirSync(beside)
  assert.equal(proof(one, one.root, ...API_PASSED).code, 0)
})

test('a repo named with --repo that has other git work trees needs no --folder where the command is run in the repo itself, in its main checkout or in a work tree of it', () => {
  const one = made(solo())
  const linked = workTree(one, join(one.base, 'linked'))
  git(one, linked, 'commit', '-q', '--allow-empty', '-m', 'second')
  const passed = ['PROJ-12', '--repo', 'solo', '--check', './check.sh', '--exit', '0']

  assert.equal(proof(one, join(one.main, 'src'), ...passed).stdout, `recorded: solo "./check.sh" exit 0 at ${headOf(one).slice(0, 7)} on main\n`)
  assert.equal(proof(one, linked, ...passed).stdout, `recorded: solo "./check.sh" exit 0 at ${headOf(one, linked).slice(0, 7)} on work/limit\n`)
})

test('in a checkout that holds several repos a run with no --folder is taken in the folder of the repo named, and refused at the root and in the folder of another', () => {
  const map = { '.context-central/estate.json': { contextCentral: 1, name: 'acme', repos: [{ name: 'api', ...CHECKED }, { name: 'web', ...CHECKED }] }, '.context-central/work/PROJ-12/STATE.md': ROOT_LAYOUT['work/PROJ-12/STATE.md'] }
  const one = made(checkout({ '.gitignore': '.context-central/\n', 'api/app.js': 'export {}\n', 'web/app.js': 'export {}\n', ...map }))
  workTree(one, join(one.base, 'linked'))

  assert.deepEqual(['api', 'web', '.'].map(dir => proof(one, join(one.main, dir), ...API_PASSED).code), [0, 1, 1])
})

test('a repo registered as one of the git work trees of a clone has another in the clone itself', () => {
  const one = mapBesideAClone([{ name: 'api', path: '../beside', ...CHECKED }])
  const beside = workTree(one, join(one.base, 'beside'))

  assert.equal(proof(one, one.root, ...API_PASSED).code, 1)
  assert.equal(proof(one, one.root, ...API_PASSED, '--folder', one.main).stdout, `recorded: api "./check.sh" exit 0 at ${headOf(one).slice(0, 7)} on main\n`)
  assert.equal(proof(one, one.root, ...API_PASSED, '--folder', beside).stdout, `recorded: api "./check.sh" exit 0 at ${headOf(one, beside).slice(0, 7)} on work/limit\n`)
})

test('the other git work trees of a repo are seen where its git folder is not named .git, and that folder is not one of them', () => {
  const one = mapBesideAClone([{ name: 'api', path: '../apart', ...CHECKED }])
  git(one, one.base, 'clone', '-q', '--separate-git-dir', join(one.base, 'api.store'), one.main, join(one.base, 'apart'))
  const refusal = (folder: string) => ({ code: 1, stdout: '', stderr: `context-central proof: repo api has other git work trees than ${folder}, and nothing says which the check ran in; name that folder with --folder\n` })

  const alone = proof(one, one.root, ...API_PASSED)
  const elsewhere = workTree(one, join(one.root, 'elsewhere'), 'work/elsewhere')
  const fromAnotherReposWorkTree = proof(one, elsewhere, ...API_PASSED)
  const beside = join(one.base, 'beside')
  git(one, join(one.base, 'apart'), 'worktree', 'add', '-q', '-b', 'work/limit', beside)
  git(one, beside, 'commit', '-q', '--allow-empty', '-m', 'second')

  assert.equal(alone.stdout, `recorded: api "./check.sh" exit 0 at ${headOf(one).slice(0, 7)} on main\n`)
  assert.deepEqual(fromAnotherReposWorkTree, alone)
  assert.deepEqual(proof(one, one.root, ...API_PASSED), refusal(join(one.base, 'apart')))
  assert.equal(proof(one, one.root, ...API_PASSED, '--folder', beside).stdout, `recorded: api "./check.sh" exit 0 at ${headOf(one, beside).slice(0, 7)} on work/limit\n`)
})

test('a run in a git work tree inside the folder of such a repo is recorded at the commit of that work tree, and one in a clone inside it as a run of the repo, but not where --repo is given and nothing says which checkout it was', () => {
  const map = { 'estate.json': { contextCentral: 1, name: 'acme', repos: [{ name: 'apart', ...CHECKED }] }, 'work/PROJ-12/STATE.md': ROOT_LAYOUT['work/PROJ-12/STATE.md'] }
  const one = made(checkout({ 'src/app.js': 'export {}\n' }, 'clone', map))
  const apart = join(one.base, 'apart')
  const inside = join(apart, '.worktrees', 'limit')
  git(one, one.base, 'clone', '-q', '--separate-git-dir', join(one.base, 'apart.store'), one.main, apart)
  git(one, apart, 'worktree', 'add', '-q', '-b', 'work/limit', inside)
  git(one, inside, 'commit', '-q', '--allow-empty', '-m', 'second')
  const passed = ['PROJ-12', '--repo', 'apart', '--check', './check.sh', '--exit', '0']

  const line = (dir: string, branch: string) => `recorded: apart "./check.sh" exit 0 at ${headOf(one, dir).slice(0, 7)} on ${branch}\n`
  writeFileSync(join(apart, '.gitignore'), '.worktrees/\nother/\n')
  git(one, apart, 'add', '.gitignore')
  git(one, apart, 'commit', '-q', '-m', 'third')
  git(one, apart, 'clone', '-q', one.main, join(apart, 'other'))

  for (const args of [PASSED, passed, [...passed, '--folder', '.']]) {
    assert.equal(proof(one, inside, ...args).stdout, line(inside, 'work/limit'))
    assert.equal(proof(one, join(apart, 'src'), ...args).stdout, line(apart, 'main'))
  }
  assert.equal(proof(one, join(apart, 'other'), ...PASSED).stdout, line(apart, 'main'))
  assert.equal(proof(one, join(apart, 'other'), ...passed).code, 1)
})

test('a repo whose checkouts are all git work trees of a bare repository is recorded in the one named, registered as one of them or as the folder that holds them', () => {
  const one = mapBesideAClone([{ name: 'api', path: '../apart/main', ...CHECKED }, { name: 'whole', path: '../apart', ...CHECKED }])
  const [apart, main, feat] = [join(one.base, 'apart'), join(one.base, 'apart', 'main'), join(one.base, 'apart', 'feat')]
  git(one, one.base, 'clone', '-q', '--bare', one.main, join(apart, '.bare'))
  writeFileSync(join(apart, '.git'), 'gitdir: ./.bare\n')
  git(one, apart, 'worktree', 'add', '-q', main, 'main')
  const alone = proof(one, one.root, ...API_PASSED)
  git(one, apart, 'worktree', 'add', '-q', '-b', 'work/limit', feat)
  git(one, feat, 'commit', '-q', '--allow-empty', '-m', 'second')
  const named = (repo: string) => proof(one, one.root, 'PROJ-12', '--repo', repo, '--folder', '../apart/feat', '--check', './check.sh', '--exit', '0').stdout

  assert.equal(alone.stdout, `recorded: api "./check.sh" exit 0 at ${headOf(one).slice(0, 7)} on main\n`)
  assert.equal(proof(one, one.root, ...API_PASSED).code, 1)
  for (const repo of ['api', 'whole']) assert.equal(named(repo), `recorded: ${repo} "./check.sh" exit 0 at ${headOf(one, feat).slice(0, 7)} on work/limit\n`)
})

test("the map's own files are no change that was not committed in the folder that --folder names, whichever checkout the command is run in", () => {
  const one = soloWithAMapGitDoesNotIgnore()
  const [first, second] = [workTree(one, join(one.base, 'first')), join(one.base, 'second')]
  git(one, one.main, 'worktree', 'add', '-q', '-b', 'work/second', second)
  for (const dir of [first, second]) run(['draft', 'work/PROJ-12/STATE.md'], { cwd: dir, env: one.env })
  const from = (cwd: string, folder: string) => proof(one, cwd, 'PROJ-12', '--repo', 'solo', '--folder', folder, '--check', './check.sh', '--exit', '0').stdout
  const line = (dir: string, branch: string) => `recorded: solo "./check.sh" exit 0 at ${headOf(one, dir).slice(0, 7)} on ${branch}\n`

  assert.equal(existsSync(join(second, '.context-central', 'work', 'PROJ-12', 'STATE.md')), true)
  for (const cwd of [one.main, first, second]) {
    assert.equal(from(cwd, one.main), line(one.main, 'main'))
    assert.equal(from(cwd, first), line(first, 'work/limit'))
    assert.equal(from(cwd, second), line(second, 'work/second'))
  }
})

test('the same holds where git tracks the map, so that each work tree answers from a copy of its own', () => {
  for (const layout of [solo({ '.gitignore': '' }), checkout(ROOT_LAYOUT)]) {
    const one = made(layout)
    const [first, second] = [workTree(one, join(one.base, 'first')), join(one.base, 'second')]
    git(one, one.main, 'worktree', 'add', '-q', '-b', 'work/second', second)
    const state = existsSync(mapOf(one)) ? join('.context-central', 'work', 'PROJ-12', 'STATE.md') : join('work', 'PROJ-12', 'STATE.md')
    const from = (cwd: string, folder: string) => proof(one, cwd, 'PROJ-12', '--repo', 'solo', '--folder', folder, '--check', './check.sh', '--exit', '0').stdout.trim()
    for (const dir of [one.main, first, second]) writeFileSync(join(dir, state), `${text(dir, state)}\nMore.\n`)

    for (const cwd of [one.main, first, second]) {
      for (const [folder, branch] of [[one.main, 'main'], [first, 'work/limit'], [second, 'work/second']]) {
        assert.equal(from(cwd, folder), `recorded: solo "./check.sh" exit 0 at ${headOf(one, folder).slice(0, 7)} on ${branch}`)
      }
    }
  }
})

test('a folder after --folder that is not there, is no checkout or is of another repository is refused, --folder with no --repo is wrong usage, and nothing is recorded', () => {
  const one = mapBesideAClone()
  const other = join(one.base, 'other')
  mkdirSync(other)
  git(one, other, 'init', '-q', '-b', 'main')
  git(one, other, 'commit', '-q', '--allow-empty', '-m', 'first')

  for (const folder of [other, join(one.root, 'web'), join(one.base, 'nowhere')]) {
    assert.deepEqual(proof(one, one.root, ...API_PASSED, '--folder', folder), { code: 1, stdout: '', stderr: `context-central proof: ${folder} is in no git work tree of repo api, or git gave no answer there, so nothing was recorded\n` })
  }
  assert.equal(proof(one, one.main, ...PASSED, '--folder', one.main).code, 2)
  assert.equal(existsSync(join(one.root, RECORD)), false)
})

test('in a linked work tree a run of a repo named with --repo is of the folder that standards says its checks run from', () => {
  const one = made(solo())
  const linked = workTree(one, join(one.base, 'linked'))
  git(one, linked, 'commit', '-q', '--allow-empty', '-m', 'second')

  const [{ root }] = JSON.parse(run(['standards', 'solo', '--json'], { cwd: linked, env: one.env }).stdout) as { root: string }[]
  const result = proof(one, linked, 'PROJ-12', '--repo', 'solo', '--check', './check.sh', '--exit', '0')

  assert.equal(root, linked)
  assert.equal(result.stdout, `recorded: solo "./check.sh" exit 0 at ${headOf(one, linked).slice(0, 7)} on work/limit\n`)
  assert.notEqual(headOf(one, linked), headOf(one))
})

test('a name after --repo that is no registered repo is refused with the repos there are, a run in no repo names those that record a check, and nothing is recorded', () => {
  const one = mapBesideAClone()
  const refusal = (name: string) => ({ code: 1, stdout: '', stderr: `context-central proof: no repo "${name}" in this estate. Its repos: api, linked, web.\n` })

  assert.deepEqual(proof(one, one.root, 'PROJ-12', '--repo', 'apy', '--check', './check.sh', '--exit', '0'), refusal('apy'))
  assert.deepEqual(proof(one, one.root, 'PROJ-12', '--repo=', '--check', './check.sh', '--exit', '0'), refusal(''))
  assert.deepEqual(proof(one, one.root, 'PROJ-12', '--repo', 'web', '--check', './check.sh', '--exit', '0'), { code: 1, stdout: '', stderr: 'context-central proof: repo web records no check "./check.sh". Its checks: none\n' })
  assert.deepEqual(proof(one, one.root, ...PASSED), { code: 1, stdout: '', stderr: `context-central proof: ${one.root} is in no registered repo, so there is no recorded check to record; run this from the repo's folder, or name the repo with --repo: api, linked\n` })
  assert.equal(existsSync(join(one.root, RECORD)), false)
})

test('a repo named with --repo whose folder is missing or is no checkout is not recorded, and the command says where git gave no answer', () => {
  const one = mapBesideAClone([{ name: 'gone', path: '../nowhere', ...CHECKED }, { name: 'web', ...CHECKED }])

  assert.deepEqual(proof(one, one.root, 'PROJ-12', '--repo', 'gone', '--check', './check.sh', '--exit', '0'), { code: 1, stdout: '', stderr: NO_ANSWER(join(one.base, 'nowhere')) })
  assert.deepEqual(proof(one, one.root, 'PROJ-12', '--repo', 'web', '--check', './check.sh', '--exit', '0'), { code: 1, stdout: '', stderr: NO_ANSWER(join(one.root, 'web')) })
  assert.equal(existsSync(join(one.root, RECORD)), false)
})

test('no item, no check, no exit code or a second word is wrong usage', () => {
  const one = made(solo())

  for (const args of [[], ['--check', './check.sh', '--exit', '0'], ['PROJ-12', '--exit', '0'], ['PROJ-12', '--check', './check.sh'], ['PROJ-12', 'PROJ-13', '--check', './check.sh', '--exit', '0']]) {
    assert.deepEqual(proof(one, one.main, ...args), { code: 2, stdout: '', stderr: 'context-central proof: expected: proof <item> [--repo <name> [--folder <folder>]] --check "<check>" --exit <code>\n' }, args.join(' '))
  }
  assert.equal(existsSync(join(mapOf(one), RECORD)), false)
})

test('an exit code that is not a whole number of 0 or more is wrong usage', () => {
  const one = made(solo())

  for (const code of ['red', '1.5', '-1', '', '0x10', '1e3', ' 1', '99999999999999999999']) {
    assert.deepEqual(proof(one, one.main, 'PROJ-12', '--check', './check.sh', `--exit=${code}`), { code: 2, stdout: '', stderr: 'context-central proof: --exit takes what the check exited with, a whole number of 0 or more\n' }, code)
  }
  assert.equal(existsSync(join(mapOf(one), RECORD)), false)
})

test('with no git on the PATH, in a folder that is no checkout and in a repo with no commit yet, nothing is recorded and the command says that git gave no answer', () => {
  const one = made(solo())
  const noGit: Env = { ...one.env, PATH: tree(makeTree({})) }
  const noCheckout = tree(makeTree({ ...SOLO_FILES }))
  const noCommit = tree(makeTree({ ...SOLO_FILES }))
  git(one, noCommit, 'init', '-q', '-b', 'main')

  assert.deepEqual(proof({ env: noGit }, one.main, ...PASSED), { code: 1, stdout: '', stderr: NO_ANSWER(one.main) })
  assert.deepEqual(proof(one, noCheckout, ...PASSED), { code: 1, stdout: '', stderr: NO_ANSWER(noCheckout) })
  assert.deepEqual(proof(one, noCommit, ...PASSED), { code: 1, stdout: '', stderr: NO_ANSWER(noCommit) })
  for (const root of [one.main, noCheckout, noCommit]) assert.equal(existsSync(join(root, '.context-central', RECORD)), false, root)
})

test('a git that gives no answer in five seconds is not waited for, and nothing is recorded', NEEDS_STAND_IN, () => {
  const one = made(solo())
  const slow: Env = { ...one.env, PATH: tree(standIns({ git: '#!/bin/sh\nexec /bin/sleep 7\n' })) }

  assert.deepEqual(proof({ env: slow }, one.main, ...PASSED), { code: 1, stdout: '', stderr: NO_ANSWER(one.main) })
  assert.equal(existsSync(join(mapOf(one), RECORD)), false)
})

test('where git does not list the work trees of a repo named with --repo, nothing is recorded, and with --folder the run is', NEEDS_STAND_IN, () => {
  const one = mapBesideAClone()
  const lister = { env: { ...one.env, PATH: `${tree(standIns({ git: '#!/bin/sh\n[ "$1" = worktree ] && exit 128\nPATH="$REAL_PATH" exec git "$@"\n' }))}:${process.env.PATH}`, REAL_PATH: process.env.PATH } }

  assert.deepEqual(proof(lister, one.root, ...API_PASSED), { code: 1, stdout: '', stderr: NO_ANSWER(one.main) })
  assert.equal(existsSync(join(one.root, RECORD)), false)
  assert.equal(proof(lister, one.root, ...API_PASSED, '--folder', one.main).code, 0)
})

test('while another command holds the map the run waits five seconds, then says so and records nothing', () => {
  const one = made(solo())
  mkdirSync(join(mapOf(one), LOCK))

  const result = proof(one, one.main, ...PASSED)

  assert.deepEqual(result, { code: 1, stdout: '', stderr: 'context-central proof: the map is being written by another command, and still was after 5 seconds, so nothing was written; run this again\n' })
  assert.equal(existsSync(join(mapOf(one), RECORD)), false)
})

test('nothing is recorded for an item whose folder notNodes lists', () => {
  const files: TreeFiles = { '.context-central/estate.json': { ...SOLO_CONFIG, notNodes: ['work/arch'] }, '.context-central/work/arch.md': '# arch: The archive\n', '.context-central/work/arch/kept.md': '# Kept\n' }
  const one = made(solo(files))

  const result = proof(one, one.main, 'arch', '--check', './check.sh', '--exit', '0')

  assert.deepEqual(result, { code: 1, stdout: '', stderr: 'context-central proof: work/arch is under a notNodes entry, so nothing is saved there for arch\n' })
  assert.equal(existsSync(join(mapOf(one), 'work/arch/proof.jsonl')), false)
})

test('a record the system will not let the command read is one line and exit 1', () => {
  const one = made(solo({ [`.context-central/${RECORD}/in-the-way`]: '' }))

  const result = proof(one, one.main, ...PASSED)

  assert.equal(result.code, 1)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /^context-central proof: EISDIR[^\n]*\. Set CONTEXT_CENTRAL_DEBUG=1 to see the trace\.\n$/)
})

test('neither lint nor graph has a line for the proof record, and a file of its name deeper in the item still earns the warning for a stray file', () => {
  const one = made(solo({ '.context-central/work/PROJ-12/notes/proof.jsonl': '' }))
  const noRepoRecordsACheck = { '.context-central/estate.json': { ...SOLO_CONFIG, repos: [{ name: 'solo', path: '.' }] } }
  const quiet = made(solo({ [`.context-central/${RECORD}`]: `${JSON.stringify(aRun('0'.repeat(40)))}\n`, ...noRepoRecordsACheck }))

  assert.deepEqual(run(['lint'], { cwd: quiet.main, env: quiet.env }), { code: 0, stdout: 'ok\n', stderr: '' })
  assert.doesNotMatch(run(['graph', '--strict'], { cwd: quiet.main, env: quiet.env }).stdout, /proof\.jsonl/)
  assert.equal(run(['lint'], { cwd: one.main, env: one.env }).stdout, 'WARN evidence: work/PROJ-12/notes/proof.jsonl is not Markdown and is outside work/PROJ-12/evidence/\n')
})

test('the work folder and the saved launcher are the map too in the root layout, where the work folder is no node folder', () => {
  const one = made(checkout({ ...ROOT_LAYOUT, 'estate.json': { contextCentral: 1, name: 'solo', workDir: 'items', nodeDirs: ['concepts'], repos: [{ name: 'solo', path: '.', checks: ['./check.sh'] }] }, 'items/PROJ-12/STATE.md': '---\nstatus: active\n---\n# PROJ-12\n' }))

  proof(one, one.main, ...PASSED)
  run(['wrapper', '--write'], { cwd: one.main, env: one.env })
  proof(one, one.main, ...PASSED)

  assert.match(git(one, one.main, 'status', '--porcelain').stdout, /^\?\? bin\/$/m)
  assert.deepEqual(runsIn(one.main, 'items/PROJ-12/proof.jsonl').map(held => held.dirty), [false, false])
})

test('the branch is recorded by its own name where a tag carries the same name', () => {
  const one = made(solo())
  git(one, one.main, 'tag', 'main')

  const result = proof(one, one.main, ...PASSED)

  assert.equal(result.stdout, `recorded: solo "./check.sh" exit 0 at ${headOf(one).slice(0, 7)} on main\n`)
  assert.deepEqual(runsIn(mapOf(one), RECORD), [aRun(headOf(one))])
})

test('a write the system refuses is one line and exit 1, and no part of a run is left behind', A_FOLDER_NOBODY_WRITES, () => {
  const one = made(solo())
  const folder = join(mapOf(one), 'work/PROJ-12')
  chmodSync(folder, 0o555)

  const result = proof(one, one.main, ...PASSED)
  chmodSync(folder, 0o755)

  assert.equal(result.code, 1)
  assert.match(result.stderr, /^context-central proof: EACCES[^\n]*\. Set CONTEXT_CENTRAL_DEBUG=1 to see the trace\.\n$/)
  assert.equal(existsSync(join(mapOf(one), RECORD)), false)
})

test('a new file is a change that was not committed where git is set to hide the files it does not track', () => {
  const one = made(solo())
  git(one, one.main, 'config', 'status.showUntrackedFiles', 'no')
  writeFileSync(join(one.main, 'src/new.js'), 'export {}\n')

  const added = proof(one, one.main, ...PASSED)

  assert.equal(added.stdout, `recorded: solo "./check.sh" exit 0 at ${headOf(one).slice(0, 7)} on main, with changes not committed\n`)
  assert.deepEqual(runsIn(mapOf(one), RECORD).map(held => held.dirty), [true])
})
