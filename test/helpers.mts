import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'

export const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const BIN = join(REPO, 'bin', 'context-central')

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
export type TreeFiles = Record<string, Json>
export type Env = Record<string, string | undefined>
export type Result = { code: number | null, stdout: string, stderr: string }
export type SpawnOptions = { cwd?: string, env?: Env, input?: string, timeout?: number }
export type RunOptions = { cwd?: string, env?: Env, stdin?: string, timeout?: number }
export type Skip = { skip?: string }

export const WINDOWS = process.platform === 'win32'
export const onlyOnWindows = (reason: string): Skip => (WINDOWS ? {} : { skip: reason })
export const notOnWindows = (reason: string): Skip => (WINDOWS ? { skip: reason } : {})
export const NEEDS_STAND_IN = notOnWindows('the stand-in for the tool is a shell script, which Windows cannot start')
export const EXE_NAMES = onlyOnWindows('only Windows finds a tool under a name ending in .exe or .com')

export function makeTree(files: TreeFiles): string {
  const root = withoutSymlinks(mkdtempSync(join(tmpdir(), 'context-central-test-')))
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`)
  }
  return root
}

function withoutSymlinks(path: string) {
  return realpathSync(path)
}

export function removeTree(root: string) {
  rmSync(root, { recursive: true, force: true })
}

export function disposable() {
  const trees: string[] = []
  after(() => trees.forEach(removeTree))
  return (root: string) => (trees.push(root), root)
}

const withDefaults = (env: Env) => ({ PATH: process.env.PATH, HOME: process.env.HOME, CONTEXT_CENTRAL_NOW: '2026-01-15T12:00:00Z', ...env })

export function spawned(command: string, args: string[], { cwd = undefined, env = {}, input = undefined, timeout = undefined }: SpawnOptions = {}): Result {
  const result = spawnSync(command, args, { cwd, input, timeout, encoding: 'utf8', env: withDefaults(env) })
  return { code: result.status, stdout: result.stdout, stderr: result.stderr }
}

export function run(args: string[], { cwd = undefined, env = {}, stdin = '', timeout = undefined }: RunOptions = {}): Result {
  return spawned(process.execPath, [BIN, ...args], { cwd, input: stdin, env, timeout })
}

export function together(runs: { args: string[], options?: RunOptions }[]): Promise<Result[]> {
  return Promise.all(runs.map(({ args, options = {} }) => started(args, options)).map(ended))
}

export async function fewAtATime(runs: { args: string[], options?: RunOptions }[], few = 6): Promise<Result[]> {
  return runs.length === 0 ? [] : [...(await together(runs.slice(0, few))), ...(await fewAtATime(runs.slice(few), few))]
}

export function closedReader(args: string[], options: RunOptions = {}): Promise<Result> {
  const child = started(args, options)
  child.stdout.destroy()
  return ended(child)
}

export function writtenTo(command: string, args: string[], { cwd = undefined, env = {}, input = '' }: SpawnOptions = {}): Promise<Result> {
  return ended(startedAs(command, args, { cwd, env, stdin: input }))
}

function started(args: string[], options: RunOptions) {
  return startedAs(process.execPath, [BIN, ...args], options)
}

function startedAs(command: string, args: string[], { cwd = undefined, env = {}, stdin = '' }: RunOptions) {
  const child = spawn(command, args, { cwd, env: withDefaults(env) })
  child.stdin.on('error', () => {})
  child.stdin.end(stdin)
  return child
}

function ended(child: ChildProcessWithoutNullStreams): Promise<Result> {
  return new Promise(resolve => {
    const said = { stdout: '', stderr: '' }
    child.stdout.setEncoding('utf8').on('data', (text: string) => (said.stdout += text))
    child.stderr.setEncoding('utf8').on('data', (text: string) => (said.stderr += text))
    child.on('error', error => resolve({ code: null, stdout: said.stdout, stderr: `not started: ${error.message}` }))
    child.on('close', code => resolve({ code, ...said }))
  })
}

export function hook(event: string, input: unknown, options: RunOptions = {}) {
  return run(['hook', event], { ...options, stdin: JSON.stringify(input) })
}

const DAY_MS = 24 * 60 * 60 * 1000
const TEST_CLOCK = Date.parse('2026-01-15T12:00:00Z')

export function aged(path: string, days: number) {
  const then = new Date(TEST_CLOCK - days * DAY_MS)
  utimesSync(path, then, then)
}

export const LOCK = '.context-central.lock'

export function staleLock(mapDir: string, name = LOCK) {
  const folder = join(mapDir, name)
  const then = new Date(Date.now() - 31_000)
  mkdirSync(folder)
  utimesSync(folder, then, then)
  return folder
}

export function leftByAWrite(root: string) {
  return readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(name => name.includes('.context-central.'))
}

export function pluginWith(presets: Record<string, string>) {
  const plugin = makeTree({})
  for (const folder of ['bin', 'lib']) cpSync(join(REPO, folder), join(plugin, folder), { recursive: true })
  rmSync(join(plugin, 'lib', 'presets'), { recursive: true, force: true })
  mkdirSync(join(plugin, 'lib', 'presets'))
  for (const [name, text] of Object.entries(presets)) writeFileSync(join(plugin, 'lib', 'presets', `${name}.mts`), text)
  return plugin
}

export function runIn(plugin: string, args: string[], { cwd = undefined, env = {}, stdin = '' }: RunOptions = {}): Result {
  return spawned(process.execPath, [join(plugin, 'bin', 'context-central'), ...args], { cwd, input: stdin, env })
}

export function standIns(scripts: TreeFiles) {
  const dir = makeTree(scripts)
  for (const name of Object.keys(scripts)) chmodSync(join(dir, name), 0o755)
  return dir
}

export const ACME_CONFIG = {
  contextCentral: 1,
  name: 'acme',
  title: 'Acme estate',
  repos: [
    { name: 'web', role: 'front end', baseBranch: 'main' },
    { name: 'api', role: 'back end', baseBranch: 'main' },
  ],
  leftAlone: ['scratch'],
  tracker: {
    type: 'jira',
    site: 'https://tracker.acme.example',
    projects: ['PROJ'],
    keyPatterns: ['PROJ-\\d+'],
  },
}

export const ACME_FILES = {
  'CLAUDE.md': '# Acme estate\n\n| The task is about | Go to |\n|---|---|\n| a screen | `web` |\n| a number that renders wrong | `api` |\n',
  'repos/web.md': '# web\n\nThe front end. Talks to [[repos/api]] through [[concepts/gateway]].\n',
  'repos/api.md': '# api\n\nThe back end. Rate limits are set per route.\n',
  'concepts/gateway.md': '# The gateway\n\nEvery call from web reaches api through one gateway. See [[edges/web-api]].\n',
  'edges/web-api.md': '# web to api\n\n| Path prefix | Owner | Status |\n|---|---|---|\n| /orders | api | verified |\n',
  'work/PROJ-12/STATE.md':
    '---\nitem: PROJ-12\ntitle: Rate limit the gateway\nstatus: active\n---\n# PROJ-12: Rate limit the gateway\n\n## Where it stands\n\nLimits are designed and not built. See [[concepts/gateway]] and [[repos/api]].\n\n## Next\n\nBuild the limiter in api.\n',
  'work/PROJ-12/SPEC.md': '# Spec: rate limit the gateway\n\nLimit each client to a fixed number of calls a minute.\n',
  'work/PROJ-12/notes/2026-01-10-research-rate-limits.md': '# Research: rate limits\n\nToken bucket fits.\n',
  'work/PROJ-12/sources/01-2026-01-09-PROJ-12-full-text.md': '# PROJ-12 full text\n\nThe ticket as written, in full.\n',
  'web/README.md': '# web checkout\n',
  'web/src/index.js': 'export {}\n',
  'api/README.md': '# api checkout\n',
  'scratch/notes.md': '# scratch\n',
  'elsewhere/readme.md': '# not registered\n',
}

export function acme(extraFiles: TreeFiles = {}, configOverrides: { [key: string]: Json } = {}) {
  return makeTree({ 'estate.json': { ...ACME_CONFIG, ...configOverrides }, ...ACME_FILES, ...extraFiles })
}

export type Checkout = { base: string, main: string, env: Env }

export const SOLO_STATE = 'work/PROJ-12/STATE.md'
export const SOLO_CONFIG = { contextCentral: 1, name: 'solo', repos: [{ name: 'solo', path: '.', checks: ['./check.sh'] }] }
export const SOLO_FILES = {
  '.gitignore': '.context-central/\n',
  'CLAUDE.md': '# Solo\n',
  'src/app.js': 'export {}\n',
  '.context-central/estate.json': SOLO_CONFIG,
  '.context-central/glossary.md': '# Glossary\n',
  [`.context-central/${SOLO_STATE}`]: '---\nitem: PROJ-12\ntitle: Rate limit the gateway\nstatus: active\n---\n# PROJ-12: Rate limit the gateway\n\n## Where it stands\n\nNot built.\n',
}

export function git({ env }: Pick<Checkout, 'env'>, dir: string, ...args: string[]) {
  return spawned('git', ['-C', dir, '-c', 'user.name=Acme', '-c', 'user.email=acme@example.invalid', '-c', 'commit.gpgsign=false', ...args], { env })
}

export function checkout(files: TreeFiles, at = 'solo', above: TreeFiles = {}): Checkout {
  const inside = Object.fromEntries(Object.entries(files).map(([path, content]) => [`${at}/${path}`, content]))
  const base = makeTree({ gitconfig: '', ...above, ...inside })
  const made = { base, main: join(base, at), env: { GIT_CONFIG_GLOBAL: join(base, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } }
  git(made, made.main, 'init', '-q', '-b', 'main')
  git(made, made.main, 'add', '-A')
  git(made, made.main, 'commit', '-q', '-m', 'first')
  return made
}

export function solo(extraFiles: TreeFiles = {}) {
  return checkout({ ...SOLO_FILES, ...extraFiles })
}

export function byTrueNames(made: Checkout): Checkout {
  return { ...made, base: realpathSync.native(made.base), main: realpathSync.native(made.main) }
}

export function workTree(made: Checkout, path: string, branch = 'work/limit') {
  git(made, made.main, 'worktree', 'add', '-q', path, '-b', branch)
  return path
}

export interface Outside {
  name: string
  folder: string
  checkout: string
  trees: string[]
}

export interface MapWithReposOutside {
  base: string
  hub: string
  mapDir: string
  env: Env
  repos: Outside[]
}

export const HUB_TEXT = 'Every total is rounded once, at the till.'
const RATE_LIMIT = '---\nitem: PROJ-12\ntitle: Rate limit the gateway\nstatus: active\n---\n# PROJ-12: Rate limit the gateway\n\n## Where it stands\n\nNot built.\n'
const BELOW = 'packages/app'
const REGISTERED: [name: string, path: string, checkout: string][] = [
  ['web', '../web', 'web'],
  ['api', 'api', 'far/api'],
  ['app', `../mono/${BELOW}`, 'mono'],
  ['bare', '../bare main', 'bare main'],
  ['sub', '../super/sub', 'super/sub'],
]

export function mapWithReposOutside({ layout = 'inner', only = undefined, signposts = true, trees = true, config = {}, files = {} }: { layout?: 'inner' | 'root', only?: string[], signposts?: boolean, trees?: boolean, config?: { [key: string]: Json }, files?: TreeFiles } = {}): MapWithReposOutside {
  const shapes = REGISTERED.filter(([name]) => !only || only.includes(name))
  const inMap = layout === 'inner' ? 'hub/.context-central' : 'hub'
  const base = realpathSync.native(makeTree({
    gitconfig: '[protocol "file"]\n\tallow = always\n',
    [`${inMap}/estate.json`]: { contextCentral: 1, name: 'acme', repos: shapes.map(([name, path]) => ({ name, path, checks: ['./check.sh'] })), connections: {}, ...config },
    ...Object.fromEntries(shapes.map(([name]) => [`${inMap}/repos/${name}.md`, `# ${name}\n`])),
    [`${inMap}/work/PROJ-12/STATE.md`]: RATE_LIMIT,
    'hub/CLAUDE.md': `# Acme\n\n${HUB_TEXT}\n`,
    'source/.gitignore': '.worktrees/\n',
    [`source/${BELOW}/src/app.js`]: 'export {}\n',
    'source/RULES.md': '# Rules\n',
    'source/docs/guide.md': '# Guide\n',
    ...files,
  }))
  const made = { base, env: { GIT_CONFIG_GLOBAL: join(base, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' } }
  const [hub, source] = [join(base, 'hub'), join(base, 'source')]
  const mapDir = join(base, ...inMap.split('/'))
  const first = (dir: string) => [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-q', '-m', 'first']].forEach(args => git(made, dir, ...args))
  first(source)
  const repos = shapes.map(([name, path, at]) => {
    const checkout = join(base, ...at.split('/'))
    mkdirSync(dirname(checkout), { recursive: true })
    if (name === 'bare') {
      git(made, base, 'clone', '-q', '--bare', source, join(base, 'bare.git'))
      git(made, join(base, 'bare.git'), 'worktree', 'add', '-q', checkout, 'main')
    } else if (name === 'sub') {
      first(join(base, 'super'))
      git(made, join(base, 'super'), 'submodule', 'add', '-q', source, 'sub')
    } else git(made, base, 'clone', '-q', source, checkout)
    if (name === 'api') symlinkSync(checkout, join(hub, 'api'), 'junction')
    if (signposts) git(made, checkout, 'config', '--local', 'contextcentral.map', mapDir)
    const ofIt = trees ? [join(checkout, '.worktrees', 'limit'), join(base, `${name}-limit`), join(hub, '.worktrees', name)] : []
    ofIt.forEach((tree, at) => {
      git(made, checkout, 'worktree', 'add', '-q', '-b', `work/limit-${at}`, tree)
      git(made, tree, 'commit', '-q', '--allow-empty', '-m', `limit ${at}`)
    })
    return { name, folder: name === 'app' ? join(checkout, ...BELOW.split('/')) : checkout, checkout, trees: ofIt }
  })
  return { ...made, hub, mapDir, repos }
}

export type Where = { mapDir: string, covered: string | null, workTree: { root: string, main: string } | null, drafts: string | null }
export const SIGNPOST = 'contextcentral.map'
export const withEnv = (one: MapWithReposOutside, cwd: string, env: Env = {}) => ({ cwd, env: { ...one.env, ...env } })
export const whereJson = (one: MapWithReposOutside, cwd: string, env: Env = {}) => JSON.parse(run(['where', '--json'], withEnv(one, cwd, env)).stdout) as Where
export const signpost = (one: MapWithReposOutside, dir: string, value: string) => git(one, dir, 'config', '--local', SIGNPOST, value)
export const lines = (...said: string[]) => said.map(line => `${line}\n`).join('')

export const placesOf = (repo: Outside) => [repo.checkout, ...repo.trees].map(checkout => ({ repo, checkout, folder: checkout + repo.folder.slice(repo.checkout.length) }))
export const belowIt = ({ repo, folder }: { repo: Outside, folder: string }) => join(folder, repo.name === 'app' ? 'src' : 'docs')
export const isLinked = (repo: Outside, checkout: string) => repo.name === 'bare' || checkout !== repo.checkout

export const ACME_SHOT = 'work/PROJ-12/evidence/2026-01-14-limit-reached.png'
export const INDEX_CLOSING_LINE = "A work item's state file records where it stands and what is next. context-central resolve <item> lists the notes behind it. Evidence that is not text sits in the item's evidence/ folder, named in a note."

const ACME_STATE = 'work/PROJ-12/STATE.md'
const sizeOf = (rel: keyof typeof ACME_FILES) => Buffer.byteLength(ACME_FILES[rel])

export const ACME_CONNECTIONS_LINE = 'Connections: jira holds tickets (preset jira). context-central connections says how this machine reaches each.'

export function acmeIndex(root: string) {
  return [
    `Context map "Acme estate": ${root}`,
    `Hub: ${join(root, 'CLAUDE.md')}`,
    ACME_CONNECTIONS_LINE,
    'Work in flight (1):',
    `- PROJ-12 | Rate limit the gateway | ${join(root, ACME_STATE)}`,
    INDEX_CLOSING_LINE,
  ].join('\n')
}

export function acmePointers(root: string) {
  return [
    'Context for work item PROJ-12:',
    `- ${join(root, ACME_STATE)} (${sizeOf(ACME_STATE)} B) state file: where the work stands and what is next`,
    `- ${join(root, 'work/PROJ-12/SPEC.md')} (${sizeOf('work/PROJ-12/SPEC.md')} B) spec of the work item`,
    `- ${join(root, 'concepts/gateway.md')} (${sizeOf('concepts/gateway.md')} B) linked from the work item`,
    `- ${join(root, 'repos/api.md')} (${sizeOf('repos/api.md')} B) linked from the work item`,
    `Other notes of this item: 1 file (${sizeOf('work/PROJ-12/notes/2026-01-10-research-rate-limits.md')} B) under ${join(root, 'work/PROJ-12')}.`,
    `Deep tier: 1 file (${sizeOf('work/PROJ-12/sources/01-2026-01-09-PROJ-12-full-text.md')} B) under ${join(root, 'work/PROJ-12/sources')}, not listed one by one.`,
  ].join('\n')
}
