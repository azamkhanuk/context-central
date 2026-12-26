import { spawnSync } from 'node:child_process'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { noteWarnings } from '../citations.mts'
import { listed, notRunningAs, pinnedAccount, pinnedToken, reachOf, readAs, whyNotStarted } from '../connections.mts'
import { draftsOf, waitingIn } from '../drafts.mts'
import { PluginError } from '../errors.mts'
import { CONFIG_FILE, INNER_DIR, loadEstate, whyNoMap } from '../estate.mts'
import { graphEstate } from '../graph.mts'
import { copilotInstalls } from '../host.mts'
import { lintEstate } from '../lint.mts'
import { claudeConfigDir, onPath } from '../machine.mts'
import { folderAt, hubPath, inFlight, listWorkItems } from '../nodes.mts'
import { presetNamed } from '../presets.mts'
import { readingTemplateOf } from '../research.mts'
import { unproven } from '../proof.mts'
import { mainToLeadTo, notYetIn, reposOutside, sameMapIn, standingOf } from '../signpost.mts'
import { PLUGIN, PLUGIN_ID, evidenceIgnoreRule } from '../templates.mts'
import { plural } from '../text.mts'
import { checkoutOf, gitIgnores, holds, linkedTreesOf, linkedWorkTree, mainCheckoutOf, placeOf, realPathOf, workTreesOf } from '../worktree.mts'
import type { Env, Io } from '../cli.mts'
import type { Connection } from '../connections.mts'
import type { Estate, Repo } from '../estate.mts'
import type { Standing } from '../signpost.mts'
import type { WorkTree } from '../worktree.mts'

interface Result {
  check: string
  ok: boolean
  fix: string | null
  note: string | null
}

interface Note {
  note: string
}

interface Install {
  scope?: unknown
  projectPath?: unknown
}

type Finding = string | Note | null | undefined

export const summary = 'Check the set-up: node, config, hub, lint, links, repos, signposts, git, notes, evidence, worktrees, proof, standards, hooks, copies, connections'

const MIN_NODE = [24, 3]
const HOME_SPELLINGS = ['$HOME', '${HOME}', '~']
// Elsewhere a backslash in a hook command is an escape, not a separator.
const oneSeparator = sep === '\\' ? (text: string) => text.replaceAll('\\', '/') : (text: string) => text
const NONE_RECORDED = 'none is recorded; the plugin works without one, and one is recommended so that a session can read the ticket or the pull request behind the work'
const CATCH_ALL = ['/*', '*', '/**', '**']
const ESTATE_CHECKS = { hub, lint, links, repos, signposts, git, notes, evidence, worktrees, proof, standards, hooks, copies, connections }
const ASK_GIT = ['signposts', 'git', 'notes', 'evidence', 'worktrees', 'proof', 'standards']
const NO_GIT = { note: 'git is not on the PATH, so this was not checked' }
const PLAIN_REMOTES = [/^(?:https?|ssh|git):\/\/(?:(?!-)[\w.~%+-]+@)?[A-Za-z0-9][A-Za-z0-9.-]*(?::\d+)?\/[\w.~/%+-]+$/, /^(?:(?!-)[\w.~%+-]+@)?[A-Za-z0-9][A-Za-z0-9.-]*:(?!\/\/)[\w.~/%+-]+$/]
const PLAIN_PATH = /^[A-Za-z0-9._][A-Za-z0-9._/-]*$/

export function run(args: string[], io: Io) {
  const { values } = parseArgs({ args, options: { json: { type: 'boolean' } } })
  const results = checks(io)
  io.out(values.json ? JSON.stringify(results, null, 2) : results.map(describe).join('\n'))
  return results.every(result => result.ok) ? 0 : 1
}

function checks(io: Io) {
  const { estate, fix } = load(io)
  const first = [result('node', node(io.nodeVersion)), result('config', fix ?? (estate && readingTemplate(estate)))]
  if (!estate) return first
  const unasked = onPath('git', io.env) ? [] : ASK_GIT
  return [...first, ...Object.entries(ESTATE_CHECKS).map(([name, check]) => result(name, unasked.includes(name) ? NO_GIT : check(estate, io)))]
}

function result(check: string, finding: Finding): Result {
  if (finding && typeof finding === 'object') return { check, ok: true, fix: null, note: finding.note }
  return { check, ok: !finding, fix: finding ?? null, note: null }
}

function describe({ check, ok, fix, note }: Result) {
  if (!ok) return `FIX  ${check}: ${fix}`
  return note ? `note ${check}: ${note}` : `ok   ${check}`
}

function load(io: Io): { estate?: Estate; fix?: string } {
  try {
    const estate = loadEstate(io.cwd, io.env)
    return estate ? { estate } : { fix: whyNoMap(io.cwd, io.env, command => command).join('; ') }
  } catch (error) {
    if (!(error instanceof PluginError)) throw error
    return { fix: error.message }
  }
}

function node(version: string) {
  const [major, minor] = version.split('.').map(Number)
  if (major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1])) return null
  return `this is Node ${version}; install Node ${MIN_NODE.join('.')} or later`
}

function readingTemplate(estate: Estate) {
  if (readingTemplateOf(estate) !== null) return null
  return `the reading's template ${estate.config.readingTemplate} cannot be read, so research new is refused; write that file, or take "readingTemplate" out of estate.json`
}

function hub(estate: Estate) {
  if (statSync(hubPath(estate), { throwIfNoEntry: false })?.isFile()) return null
  return `${estate.config.hub} does not exist; write it, or point "hub" in estate.json at the file that is there`
}

function lint(estate: Estate, io: Io) {
  const errors = lintEstate(estate, io.env).filter(found => found.level === 'ERROR')
  return errors.length === 0 ? null : `${plural(errors.length, 'error')}; run context-central lint`
}

function links(estate: Estate) {
  const { broken } = graphEstate(estate)
  return broken.length === 0 ? null : `${plural(broken.length, 'broken link')}; run context-central graph`
}

function repos(estate: Estate) {
  const missing = estate.config.repos.filter(repo => !repoExists(estate, repo))
  if (missing.length === 0) return null
  const cloned = missing.filter(repo => plainRemote(repo.remote) && PLAIN_PATH.test(repo.path))
  const byHand = missing.filter(repo => !cloned.includes(repo))
  const said = [
    ...(cloned.length > 0 ? [`from ${estate.estateRoot} run ${cloned.map(repo => `git clone ${plainRemote(repo.remote)} ${repo.path}`).join(', then ')}`] : []),
    ...missing.filter(repo => repo.remote !== undefined && !plainRemote(repo.remote)).map(repo => `the remote recorded for ${repo.name} is not one plain address`),
    ...(byHand.length > 0 ? [cloned.length > 0 ? `clone ${byHand.map(repo => repo.path).join(', ')} there` : 'clone there'] : []),
  ]
  return `no folder at ${missing.map(repo => repo.path).join(', ')}; ${said.join('; ')}, or take the entry out of estate.json`
}

function plainRemote(remote: unknown) {
  return typeof remote === 'string' && PLAIN_REMOTES.some(form => form.test(remote)) ? remote : null
}

function signposts(given: Estate, io: Io) {
  const main = mainToLeadTo(given, io.env)
  const estate = main === null ? given : readable(() => sameMapIn(main, given, io.env))
  if (!estate) return reposOutside(given).length === 0 ? null : { note: `this map lies in a git work tree, and the main checkout, ${main}, holds no map that reads, so no signpost can lead there yet` }
  const found = reposOutside(estate).map(repo => ({ name: repo.name, standing: standingOf(estate, repo, io.env) }))
  const without = found.flatMap(({ name, standing }) => whyNotFound(standing).map(why => `${name} (${why})`))
  const fixes = [
    ...(without.length > 0 ? [`no map is found from ${without.join(', ')}; run context-central signpost`] : []),
    ...found.flatMap(({ name, standing }) => whyUnread(standing).map(why => `no map is found from ${name}, since ${why}; run git status in that repo, which says why`)),
  ]
  if (fixes.length > 0) return fixes.join('; ')
  const yetToCome = notYetIn(estate, reposOutside(given))
  const notes = [
    ...found.flatMap(({ name, standing }) => whatAnswers(name, standing).map(what => `${name} ${what}`)),
    ...yetToCome.map(({ name }) => `${name} is not registered yet by the map of the main checkout, ${estate.mapDir}, which its signpost would lead to`),
  ]
  return notes.length > 0 ? { note: notes.join('; ') } : null
}

function whyNotFound(standing: Standing) {
  if (standing.is === 'none') return ['no signpost']
  if (standing.is !== 'astray' || standing.signpost.leadsTo === null) return []
  return [`its signpost leads to ${standing.signpost.leadsTo}: ${standing.signpost.passedOver}`]
}

function whyUnread(standing: Standing) {
  return standing.is === 'astray' && standing.signpost.leadsTo === null ? [standing.signpost.passedOver] : []
}

function whatAnswers(name: string, standing: Standing) {
  if (standing.is === 'no repository') return ['is in no git checkout, so no map is found from its folder']
  if (standing.is !== 'elsewhere') return []
  const { map, bySignpost, covers } = standing
  if (covers) return [`answers to another map, ${map}`]
  if (!bySignpost) return [`is given nothing, since another map, ${map}, is found from its folder first and does not cover it`]
  return [`is given nothing, since the signpost of its repository leads to another map, ${map}, which does not cover it; context-central signpost ${name} moves it here`]
}

function git(estate: Estate, io: Io) {
  if (estate.layout !== 'root') return null
  const ask = (args: string[]) => spawnSync('git', args, { cwd: estate.estateRoot, env: io.env, encoding: 'utf8' })
  if (ask(['rev-parse', '--is-inside-work-tree']).stdout?.trim() !== 'true') return null
  const checkouts = estate.config.repos.filter(repo => repo.path !== '.' && holds(estate.estateRoot, resolve(estate.estateRoot, repo.path)) && repoExists(estate, repo))
  const exposed = checkouts.filter(repo => ask(['check-ignore', '-q', repo.path]).status !== 0).map(repo => repo.path)
  if (exposed.length === 0) return null
  return `${exposed.join(', ')} ${exposed.length === 1 ? 'is' : 'are'} not ignored; git add there could stage a checkout; add an allowlist .gitignore`
}

function notes(estate: Estate, io: Io) {
  const ask = (args: string[]) => spawnSync('git', args, { cwd: estate.mapDir, env: io.env, encoding: 'utf8' })
  if (ask(['rev-parse', '--is-inside-work-tree']).stdout?.trim() !== 'true') return null
  const rule = (rel: string) => /^.*?:\d+:(.*)$/.exec((ask(['check-ignore', '-v', rel]).stdout ?? '').split('\t')[0])?.[1] ?? '!'
  if (!rule(CONFIG_FILE).startsWith('!')) return null
  const left = estate.config.nodeDirs
    .map(dir => dir.replace(/\/+$/, ''))
    .filter(dir => folderAt(join(estate.mapDir, dir)) && CATCH_ALL.includes(rule(dir)))
  if (left.length === 0) return null
  return `git ignores ${left.map(dir => `${dir}/`).join(', ')} while it keeps the rest of the map, so notes there are never committed; allow ${left.length === 1 ? 'it' : 'them'} in the map's .gitignore`
}

function evidence(estate: Estate, io: Io) {
  const files = listWorkItems(estate).flatMap(item => item.evidence.files.map(file => file.rel))
  if (files.length === 0) return null
  const ask = (args: string[], input?: string) => spawnSync('git', args, { cwd: estate.mapDir, env: io.env, encoding: 'utf8', input })
  if (ask(['rev-parse', '--is-inside-work-tree']).stdout?.trim() !== 'true') return null
  const ignoredWith = (flags: string[]) => new Set((ask(['check-ignore', ...flags, '-z', '--stdin'], files.join('\0')).stdout ?? '').split('\0'))
  const ignoredByGit = ignoredWith([])
  if (estate.config.evidence.commit) return committedYetIgnored(files, ignoredByGit)
  return keptOutYetNotIgnored(files, ignoredByGit, () => ignoredWith(['--no-index']), estate.config.workDir)
}

function committedYetIgnored(files: string[], ignoredByGit: Set<string>) {
  const ignored = files.filter(rel => ignoredByGit.has(rel))
  if (ignored.length === 0) return null
  return `evidence is set to be committed and git ignores ${named(ignored)}; take out the ignore rule, or set "evidence.commit" to false in estate.json`
}

function keptOutYetNotIgnored(files: string[], ignoredByGit: Set<string>, matchedByIgnoreRule: () => Set<string>, workDir: string) {
  const notIgnored = files.filter(rel => !ignoredByGit.has(rel))
  if (notIgnored.length === 0) return null
  const matched = matchedByIgnoreRule()
  const withoutRule = notIgnored.filter(rel => !matched.has(rel))
  const fix =
    withoutRule.length > 0
      ? `git does not ignore ${named(withoutRule)}; ignore ${evidenceIgnoreRule(workDir)} in the map's .gitignore`
      : `git already tracks ${named(notIgnored)}; run git rm --cached on ${notIgnored.length === 1 ? 'it' : 'each'}`
  return `evidence is set to stay out of git and ${fix}, or set "evidence.commit" to true in estate.json`
}

function worktrees(estate: Estate, io: Io) {
  const tree = estate.outside ? null : estate.workTree
  const own = tree ? null : linkedWorkTree(estate.mapDir)
  if (own && gitIgnores(own.root, estate.configPath, io.env)) return `the map sits in a work tree, ${own.root}, and git ignores it there, so it goes when the work tree is removed; set the map up in the main checkout, ${own.main}`
  const main = own ? null : (tree?.main ?? mainCheckoutOf(estate.mapDir))
  const ofTheMap = main ? [...new Set([...workTreesOf(main), ...(tree ? [tree.root] : [])])].map(root => ({ root, count: draftsWaiting(estate, { root, main }, io.env) })) : []
  const ofReposOutside = treesOutside(estate).map(root => ({ root, count: draftsWaitingOutside(estate, root, io.env) }))
  const waiting = [...ofTheMap, ...ofReposOutside].filter(({ count }) => count > 0).sort((a, b) => (a.root < b.root ? -1 : 1))
  if (waiting.length === 0) return null
  return `${waiting.map(({ root, count }) => `${count} ${count === 1 ? 'draft waits' : 'drafts wait'} in ${root}`).join('; ')}; run context-central take there`
}

function treesOutside(estate: Estate) {
  const repositories = reposOutside(estate).flatMap(repo => checkoutOf(placeOf(resolve(estate.estateRoot, repo.path)))?.git ?? [])
  return [...new Set(repositories.flatMap(linkedTreesOf))].filter(root => folderAt(join(root, INNER_DIR)))
}

function draftsWaitingOutside(estate: Estate, root: string, env: Env) {
  return readable(() => {
    const there = loadEstate(root, env)
    return there?.workTree && there.outside && realPathOf(there.configPath) === realPathOf(estate.configPath) ? draftsWaiting(there, there.workTree, env) : null
  }) ?? 0
}

function readable<T>(read: () => T): T | null {
  try {
    return read()
  } catch (error) {
    if (!(error instanceof PluginError)) throw error
    return null
  }
}

function draftsWaiting(estate: Estate, tree: WorkTree, env: Env) {
  try {
    const drafts = draftsOf(estate, env, tree)
    return drafts && !drafts.tracked.has(CONFIG_FILE) ? waitingIn(estate, drafts.dir, drafts.tracked).length : 0
  } catch (error) {
    if (!(error instanceof PluginError)) throw error
    return 0
  }
}

function proof(estate: Estate, io: Io): Finding {
  const lacking = listWorkItems(estate).filter(item => inFlight(item) && unproven(estate, item, io.env).length > 0).length
  if (lacking === 0) return null
  return { note: lacking === 1 ? '1 item in flight lacks proof; context-central lint names it' : `${lacking} items in flight lack proof; context-central lint names them` }
}

function standards(estate: Estate, io: Io): Finding {
  const warned = new Set(estate.config.repos.flatMap(repo => {
    const note = noteWarnings(estate, repo, io.env)
    return note && note.said.length > 0 ? [note.rel] : []
  })).size
  if (warned === 0) return null
  return { note: warned === 1 ? '1 standards note has a warning on its citations; context-central lint names it' : `${warned} standards notes have a warning on their citations; context-central lint names them` }
}

function named(files: string[]) {
  return files.length === 1 ? files[0] : `${files[0]} and ${files.length - 1} more`
}

function hooks(estate: Estate, io: Io) {
  const home = io.env.HOME ?? homedir()
  const estateFiles = ['settings.json', 'settings.local.json'].map(name => join(estate.estateRoot, '.claude', name))
  const legacy = (file: string) => hookCommands(file).filter(command => estate.config.legacyHooks.some(name => command.includes(name)))
  const found = [
    { file: join(claudeConfigDir(io.env), 'settings.json'), counts: (command: string) => namesPath(command, estate.estateRoot, home) },
    ...estateFiles.map(file => ({ file, counts: () => true })),
  ].flatMap(({ file, counts }) => legacy(file).filter(counts).map(command => ({ file, command })))
  if (found.length === 0) return null
  const names = estate.config.legacyHooks.filter(name => found.some(({ command }) => command.includes(name)))
  const files = [...new Set(found.map(({ file }) => file))]
  return `an older hook (${names.join(', ')}) for this estate is still set in ${files.join(', ')}; remove it so prompts are not resolved twice`
}

function copies(estate: Estate, io: Io) {
  const said = [copiesOnClaudeCode(estate, io), copiesOnCopilot(io)].filter(found => found !== null)
  return said.length > 0 ? said.join('. And ') : null
}

function copiesOnCopilot(io: Io) {
  const on = copilotInstalls(io.env).filter(({ id, enabled }) => (id === PLUGIN || id.startsWith(`${PLUGIN}@`)) && enabled)
  const ids = [...new Set(on.map(({ id }) => id))].sort((a, b) => Number(b === PLUGIN_ID) - Number(a === PLUGIN_ID) || a.localeCompare(b))
  if (ids.length < 2) return null
  const [kept, ...others] = ids
  const uninstall = others.map(id => `copilot plugin uninstall ${id}`)
  return `the plugin loads on Copilot as ${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}, so each hook runs ${ids.length === 2 ? 'twice' : `${ids.length} times`} there; keep the copy you use and uninstall the ${others.length === 1 ? 'other' : 'others'}, so to keep ${kept}: ${uninstall.join(', then ')}`
}

function copiesOnClaudeCode(estate: Estate, io: Io) {
  const configDir = claudeConfigDir(io.env)
  const root = real(estate.estateRoot)
  const settings = [join(root, '.claude', 'settings.local.json'), join(root, '.claude', 'settings.json'), join(configDir, 'settings.json')].map(enabledIn)
  const loading = Object.entries(installsIn(join(configDir, 'plugins', 'installed_plugins.json')))
    .filter(([id]) => id.startsWith(`${PLUGIN}@`) && settings.map(enabled => enabled[id]).find(value => typeof value === 'boolean') === true)
    .map(([id, installs]) => ({ id, places: installs.filter(install => install.scope === 'user' || (typeof install.projectPath === 'string' && real(install.projectPath) === root)) }))
    .filter(({ places }) => places.length > 0)
    .sort((a, b) => Number(b.id === PLUGIN_ID) - Number(a.id === PLUGIN_ID) || a.id.localeCompare(b.id))
  if (loading.length < 2) return null
  const [kept, ...others] = loading
  const uninstall = others.flatMap(({ id, places }) => places.map(install => uninstallLine(id, install)))
  const ids = loading.map(({ id }) => id)
  return `the plugin loads here as ${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}, so each hook runs ${loading.length === 2 ? 'twice' : `${loading.length} times`}; keep the copy you use and uninstall the ${others.length === 1 ? 'other' : 'others'}, so to keep ${kept.id}: ${uninstall.join(', then ')}`
}

function uninstallLine(id: string, { scope, projectPath }: Install) {
  const from = scope !== 'user' && typeof projectPath === 'string' ? ` (from ${projectPath})` : ''
  return `claude plugin uninstall ${id} --scope ${String(scope)}${from}`
}

function installsIn(file: string): { [id: string]: Install[] } {
  const plugins = jsonObject(file).plugins
  if (!plugins || typeof plugins !== 'object') return {}
  return Object.fromEntries(Object.entries(plugins).map(([id, installs]: [string, unknown]) => [id, Array.isArray(installs) ? installs.filter((install): install is Install => Boolean(install) && typeof install === 'object') : []]))
}

function enabledIn(file: string): { [id: string]: unknown } {
  const enabled = jsonObject(file).enabledPlugins
  return enabled && typeof enabled === 'object' ? (enabled as { [id: string]: unknown }) : {}
}

function jsonObject(file: string): { [key: string]: unknown } {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as { [key: string]: unknown }) : {}
  } catch {
    return {}
  }
}

function real(path: string) {
  try {
    return realpathSync.native(path)
  } catch {
    return path
  }
}

function connections(estate: Estate, io: Io): Finding {
  const found = listed(estate.config.connections)
  const pins = found.map(connection => pinFinding(connection, io.env))
  const faults = pins.flatMap(pin => (pin?.fix ? [pin.fix] : []))
  if (faults.length > 0) return faults.join('; ')
  if (found.length === 0) return { note: NONE_RECORDED }
  const notes = [...pins.flatMap(pin => (pin?.note ? [pin.note] : [])), ...found.flatMap(connection => notesOn(connection, io.env))]
  return notes.length > 0 ? { note: notes.join('; ') } : null
}

function pinFinding(connection: Connection, env: Env): { fix?: string; note?: string } | null {
  const pinned = pinnedAccount(connection, env)
  if (!pinned || pinned.runs) return null
  return pinnedToken(connection, env) ? { note: readAs(connection, pinned) } : { fix: notRunningAs(connection, pinned) }
}

function notesOn(connection: Connection, env: Env) {
  const { name, entry } = connection
  const preset = presetNamed(entry.preset)
  if (entry.preset && !preset) return [`${name} names the preset ${entry.preset}, which this version does not carry`]
  const reach = reachOf(connection, env)
  if (!preset || !reach.missing || reach.by !== 'hand' || entry.how) return []
  return [`${name} is not reached here: ${whyNotStarted(preset, env)}`]
}

function repoExists(estate: Estate, repo: Repo) {
  return statSync(join(estate.estateRoot, repo.path), { throwIfNoEntry: false })?.isDirectory() ?? false
}

function hookCommands(file: string) {
  try {
    return commandsIn((JSON.parse(readFileSync(file, 'utf8')) as { hooks?: unknown }).hooks)
  } catch {
    return []
  }
}

function commandsIn(value: unknown): string[] {
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, held]: [string, unknown]) => (key === 'command' && typeof held === 'string' ? [held] : commandsIn(held)))
}

function namesPath(command: string, estateRoot: string, homeDir: string) {
  const [path, home] = [estateRoot, homeDir].map(oneSeparator)
  const underHome = path === home || path.startsWith(`${home}/`)
  const spellings = [path, ...(underHome ? HOME_SPELLINGS.map(written => `${written}${path.slice(home.length)}`) : [])]
  return spellings.some(spelling => new RegExp(`${spelling.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[/"'\\s]|$)`).test(oneSeparator(command)))
}
