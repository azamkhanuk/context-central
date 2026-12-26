import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { howItFailed } from './machine.mts'
import type { Env } from './cli.mts'

export interface WorkTree {
  root: string
  main: string
}

export interface Checkout {
  root: string
  git: string
  linked: boolean
}

export type Setting = { value: string } | { unread: string } | null

const GIT = '.git'
const GITDIR = /^gitdir:\s*(.+?)\s*$/m
const BARE = /^\s*bare\s*=\s*true\s*$/im
const LISTED_ROOT = /^worktree (.+)$/gm
const LISTED_BARE = /^bare$/m
const GIT_TIMEOUT_MS = 5000
const GIT_ANSWER_BYTES = 256 * 1024 * 1024
const NOT_SO = 1
const PATHSPEC_SETTINGS = ['GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS']

export function linkedWorkTree(dir: string): WorkTree | null {
  const above = checkoutAbove(resolve(dir))
  const root = above?.linked ? above.dir : null
  const admin = root && adminFolder(root)
  const shared = admin && read(join(admin, 'commondir'))
  if (!root || !admin || !shared) return null
  const common = resolve(admin, shared)
  return basename(common) === GIT ? { root, main: spelledFrom(root, admin, dirname(common)) } : null
}

// A submodule and a clone whose git folder is kept apart have a .git file too, and only a linked work tree's folder names a shared one.
export function checkoutOf(dir: string): Checkout | null {
  const above = checkoutAbove(resolve(dir))
  if (!above) return null
  if (!above.linked) return { root: above.dir, git: join(above.dir, GIT), linked: false }
  const admin = adminFolder(above.dir)
  if (!admin || !entryAt(admin)) return null
  const shared = read(join(admin, 'commondir'))
  return { root: above.dir, git: shared ? resolve(admin, shared) : admin, linked: shared !== null }
}

// Null where no checkout is the main one, in a bare repository, and where git keeps no word of the place of the main one and answers with its own folder.
export function mainOf(here: Checkout, env: Env): string | null {
  const [bare, top] = asked(here.git, ['--git-dir', here.git, 'rev-parse', '--is-bare-repository', '--show-toplevel'], env).stdout?.split('\n') ?? []
  if (bare !== 'false') return null
  return linkedWorkTree(here.root)?.main ?? (realPathOf(top) === realPathOf(here.git) ? null : resolve(top))
}

export function sameRepository(one: Checkout, other: Checkout) {
  const id = idOf(one.git)
  return id !== null && id === idOf(other.git)
}

// Every hook asks this, so git is started only where the repository's own config names the section.
export function settingOf(checkout: Checkout, name: string, env: Env): Setting {
  if (!mayHoldSetting(checkout, name)) return null
  const config = configOf(checkout)
  const { status, stdout } = asked(checkout.root, ['config', '--file', config, '--null', '--get', name], env)
  if (status === 0) return { value: stdout.split('\0')[0] }
  return status === NOT_SO ? null : { unread: config }
}

export function mayHoldSetting(checkout: Checkout, name: string) {
  return read(configOf(checkout))?.toLowerCase().includes(name.split('.')[0]) ?? false
}

export function writeSetting(checkout: Checkout, name: string, value: string, env: Env) {
  const ended = asked(checkout.root, ['config', '--file', configOf(checkout), '--replace-all', name, value], env)
  return ended.status === 0 ? null : howItFailed(ended)
}

export function configOf({ git }: Checkout) {
  return join(git, 'config')
}

export function inMain(tree: WorkTree, path: string) {
  return moved(tree.root, tree.main, path)
}

export function inTree(tree: WorkTree, path: string) {
  return holds(tree.root, path) ? path : moved(tree.main, tree.root, path)
}

export function mainCheckoutOf(dir: string) {
  return checkoutAround(dir)?.main ?? null
}

export function checkoutAround(dir: string): { root: string; main: string | null } | null {
  const above = checkoutAbove(resolve(dir))
  return above && { root: above.dir, main: above.linked ? (linkedWorkTree(above.dir)?.main ?? null) : above.dir }
}

export function checkoutsUnder(dir: string) {
  return namesIn(dir)
    .filter(name => entryAt(join(dir, name))?.isDirectory() && entryAt(join(dir, name, GIT)) && !linkedWorkTree(join(dir, name)))
    .sort()
}

export function sameFolderIn(given: string, folder: string, env: Env) {
  const [common, within] = gitSays(folder, ['--git-common-dir', '--show-prefix'], env)
  const [itsCommon, root] = gitSays(given, ['--git-common-dir', '--show-toplevel'], env)
  const id = common && idOf(resolve(realPathOf(folder), common))
  return id && root && idOf(resolve(realPathOf(given), itsCommon)) === id ? resolve(root, within) : null
}

export function hasOtherWorkTrees(folder: string, env: Env): boolean | null {
  const own = gitSays(folder, ['--git-dir', '--git-common-dir'], env).map(path => idOf(resolve(realPathOf(folder), path)))
  const { status, stdout } = asked(folder, ['worktree', 'list', '--porcelain'], env)
  if (status !== 0) return null
  const linked = [...stdout.matchAll(LISTED_ROOT)].flatMap(([, root]) => adminFolder(root) ?? []).map(idOf)
  const mainIsBare = LISTED_BARE.test(stdout.split('\n\n')[0])
  return linked.some(admin => admin !== own[0]) || (own[0] !== own[1] && !mainIsBare)
}

export function workTreesOf(main: string) {
  const admins = join(main, GIT, 'worktrees')
  return namesIn(admins)
    .flatMap(name => {
      const ownGit = read(join(admins, name, 'gitdir'))
      const asGitSpellsIt = ownGit && linkedWorkTree(dirname(resolve(admins, name, ownGit)))
      const root = asGitSpellsIt && resolve(main, relative(asGitSpellsIt.main, asGitSpellsIt.root))
      return root && entryAt(root)?.isDirectory() ? [root] : []
    })
    .sort()
}

export function linkedTreesOf(git: string) {
  const admins = join(git, 'worktrees')
  return namesIn(admins).flatMap(name => {
    const ownGit = read(join(admins, name, 'gitdir'))
    const tree = ownGit && checkoutOf(dirname(resolve(admins, name, ownGit)))
    return tree ? [tree.root] : []
  })
}

// A sparse checkout has git move the word bare to config.worktree.
function isBare(here: Checkout) {
  return [configOf(here), join(here.git, 'config.worktree')].some(config => BARE.test(read(config) ?? ''))
}

export function whatItIsOf({ main }: WorkTree) {
  const here = entryAt(join(main, GIT)) ? checkoutOf(main) : null
  const isACheckout = here !== null && (here.linked || !isBare(here))
  return `the ${isACheckout ? 'checkout' : 'repository'} at ${main}`
}

export function gitTracks(dir: string, path: string, env: Env) {
  const { status } = asked(dir, ['ls-files', '--error-unmatch', '--', asGitTakesIt(dir, path)], env)
  return status === 0 ? true : status === NOT_SO ? false : null
}

export function trackedUnder(dir: string, folder: string, env: Env) {
  const within = `${asGitTakesIt(dir, folder)}/`
  const { status, stdout } = asked(dir, ['ls-files', '-z', '--', within], env)
  return status === 0 ? stdout.split('\0').filter(path => path.startsWith(within)).map(path => path.slice(within.length)) : null
}

export function trackedThere(path: string, env: Env) {
  const above = checkoutAbove(dirname(path))
  if (!above) return { root: null, tracked: false }
  const asWritten = withoutPathspecSettings(env)
  const blind = foldsCase(above.dir) || asked(above.dir, ['config', '--bool', 'core.ignorecase'], asWritten).stdout?.trim() === 'true'
  const name = asGitTakesIt(above.dir, path)
  const { status, stdout } = asked(above.dir, ['ls-files', '-z', '--', `:(literal${blind ? ',icase' : ''})${name}`], asWritten)
  return { root: above.dir, tracked: status === 0 ? stdout !== '' : null }
}

export function foldsCase(dir: string) {
  const own = idOf(join(dir, GIT))
  return own !== null && own === idOf(join(dir, GIT.toUpperCase()))
}

// A person's safe.bareRepository can keep git from looking in a bare repository, and git honours the setting given here.
export function inGitsOwnFolder(dir: string, env: Env) {
  return asked(dir, ['-c', 'safe.bareRepository=all', 'rev-parse', '--is-inside-git-dir'], env).stdout?.trim() === 'true'
}

export function gitIgnores(dir: string, path: string, env: Env) {
  return asked(dir, ['check-ignore', '-q', '--', asGitTakesIt(dir, path)], env).status === 0
}

export function holds(folder: string, path: string) {
  const within = relative(folder, resolve(path))
  return within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within)
}

function moved(from: string, to: string, path: string) {
  return holds(from, path) ? join(to, relative(from, resolve(path))) : path
}

function asGitTakesIt(dir: string, path: string) {
  return relative(dir, path).split(sep).join('/')
}

export function asked(dir: string, args: string[], env: Env, timeoutMs = GIT_TIMEOUT_MS, input?: string) {
  return spawnSync('git', args, { cwd: dir, env, encoding: 'utf8', timeout: timeoutMs, maxBuffer: GIT_ANSWER_BYTES, input })
}

export function askedBytes(dir: string, args: string[], env: Env, input: string, timeoutMs = GIT_TIMEOUT_MS) {
  return spawnSync('git', args, { cwd: dir, env, timeout: timeoutMs, maxBuffer: GIT_ANSWER_BYTES, input })
}

function checkoutAbove(start: string) {
  for (let dir = start; ; dir = dirname(dir)) {
    const entry = entryAt(join(dir, GIT))
    if (entry) return { dir, linked: entry.isFile() }
    if (dirname(dir) === dir) return null
  }
}

function gitSays(dir: string, flags: string[], env: Env) {
  const { status, stdout } = asked(dir, ['rev-parse', ...flags], env)
  return status === 0 ? stdout.split('\n').slice(0, flags.length) : []
}

export function placeOf(path: string): string {
  return entryAt(path) || dirname(path) === path ? realPathOf(path) : join(placeOf(dirname(path)), basename(path))
}

// The native call alone gives a short name of Windows, such as RUNNER~1, in full, as git does.
export function realPathOf(path: string) {
  try {
    return realpathSync.native(path)
  } catch {
    return path
  }
}

function adminFolder(root: string) {
  const named = GITDIR.exec(read(join(root, GIT)) ?? '')?.[1]
  return named ? resolve(root, named) : null
}

// Git may spell a folder another way than the session does, so the main checkout is placed by the way from the work tree to it.
function spelledFrom(root: string, admin: string, main: string) {
  const ownGit = read(join(admin, 'gitdir'))
  const placed = ownGit && resolve(root, relative(dirname(resolve(admin, ownGit)), main))
  return placed && entryAt(join(placed, GIT))?.isDirectory() ? placed : main
}

// Each of these, set in the environment, makes git read a pathspec other than as the plugin writes it.
function withoutPathspecSettings(env: Env): Env {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !PATHSPEC_SETTINGS.includes(key)))
}

function idOf(path: string) {
  try {
    const entry = statSync(path, { bigint: true, throwIfNoEntry: false })
    return entry ? `${entry.dev}:${entry.ino}` : null
  } catch {
    return null
  }
}

function entryAt(path: string) {
  try {
    return statSync(path, { throwIfNoEntry: false })
  } catch {
    return undefined
  }
}

function namesIn(dir: string) {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

function read(path: string) {
  try {
    return readFileSync(path, 'utf8').trim() || null
  } catch {
    return null
  }
}
