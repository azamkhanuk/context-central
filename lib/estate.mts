import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { isObject, list, patterns, skillName, strings, text } from './checks.mts'
import { connectionsOfOldMap, readConnections, unaskedOn } from './connections.mts'
import { ConfigError, PluginError } from './errors.mts'
import { inTheEstate, outsideRepoAt, registeredIn } from './registered.mts'
import { withoutBom } from './text.mts'
import { checkoutOf, gitTracks, holds, inMain, inTree, linkedWorkTree, mayHoldSetting, placeOf, realPathOf, settingOf } from './worktree.mts'
import type { Fail } from './checks.mts'
import type { Env, Io } from './cli.mts'
import type { Connection, Connections } from './connections.mts'
import type { Registered } from './registered.mts'
import type { Checkout, WorkTree } from './worktree.mts'

export const CONFIG_FILE = 'estate.json'
export const INNER_DIR = '.context-central'

export const DEFAULT_NODE_DIRS = ['repos', 'areas', 'concepts', 'edges', 'decisions', 'docs', 'standards', 'log', 'work']

export const CONFIG_MARKER = '"contextCentral"'

export const NODE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

const STANDARDS_DIR = 'standards'

const SCHEMA = 1
const DEFAULT_BUDGETS = {
  hubLines: 200,
  stateChars: 10000,
  indexChars: 2000,
  nodeBytes: 20000,
  resolveMax: 6,
  hookTextChars: 600,
  resumeNoticeTokens: 100000,
  evidenceBytes: 1024 * 1024,
  researchQuickRounds: 1,
  researchQuickAgents: 2,
  researchStandardRounds: 3,
  researchStandardAgents: 3,
  researchDeepRounds: 6,
  researchDeepAgents: 5,
  researchSheetBytes: 16000,
  researchStableDays: 30,
  researchMovingDays: 7,
}

export type Layout = 'root' | 'inner'

export const STEPS = ['research', 'prep', 'design', 'implement'] as const

export type Step = (typeof STEPS)[number]

export type Budgets = typeof DEFAULT_BUDGETS

export interface Repo {
  name: string
  path: string
  role?: unknown
  remote?: unknown
  standards?: string[]
  checks?: string[]
  steps?: Partial<Record<Step, string>>
}

export interface Tracker {
  type: string
  keyPatterns: string[]
}

export interface EvidenceSettings {
  commit: boolean
}

export type WriteRules = string | unknown[] | Record<string, unknown>

export interface Settings {
  contextCentral: number
  name: string
  title: string
  hub: string
  nodeDirs: string[]
  notNodes: string[]
  leftAlone: string[]
  workDir: string
  researchDir: string
  deepDirs: string[]
  deepPatterns: string[]
  legacyHooks: string[]
  repos: Repo[]
  tracker: Tracker
  connections: Connections
  evidence: EvidenceSettings
  budgets: Budgets
  codeHost?: unknown
  writeRules?: WriteRules
  glossary?: string
  researchSkill?: string
  readingTemplate?: string
}

type WrittenRepo = Pick<Repo, 'name'> & Partial<Pick<Repo, 'path' | 'role'>> & { standards?: unknown; checks?: unknown; steps?: unknown }

interface WrittenSettings {
  contextCentral: number
  name: string
  title?: unknown
  hub?: unknown
  nodeDirs?: unknown
  notNodes?: unknown
  leftAlone?: unknown
  workDir?: unknown
  researchDir?: unknown
  deepDirs?: unknown
  deepPatterns?: unknown
  legacyHooks?: unknown
  repos?: unknown
  tracker?: { type?: string; keyPatterns?: unknown }
  connections?: unknown
  sources?: unknown
  evidence?: { commit?: unknown } | null
  budgets?: Partial<Budgets>
  codeHost?: unknown
  writeRules?: WriteRules
  glossary?: unknown
  researchSkill?: unknown
  readingTemplate?: unknown
}

export interface StandardsFile {
  rel: string
  path: string
  state: 'file' | 'folder' | 'missing'
  note: boolean
}

export interface MapLocation {
  layout: Layout
  configPath: string
  estateRoot: string
  mapDir: string
  bySignpost: boolean
  workTree: WorkTree | null
  outside: Checkout | null
}

type Found = Omit<MapLocation, 'workTree' | 'outside'>

type Around = Omit<MapLocation, 'outside'>

type Leads = (here: Checkout) => Found | null

export interface Signpost {
  leadsTo: string | null
  map: Found | null
  passedOver: string | null
}

export interface Estate extends MapLocation {
  config: Settings
  oldMap: boolean
  unasked: Connection[]
}

export type Coverage = 'root' | 'inside' | 'node' | `repo:${string}`

export const SIGNPOST = 'contextcentral.map'
export const DRAFT_RECORD = '.drafted.json'
const NO_VALUE = '""'

export function findEstate(startDir: string, env: Env): MapLocation | null {
  const led = new Map<string, Found | null>()
  const leads = (here: Checkout) => {
    if (!led.has(here.git)) led.set(here.git, signpostOf(here, env)?.map ?? null)
    return led.get(here.git) ?? null
  }
  return foundWithout([], resolve(startDir), leads, env)
}

function foundWithout(drafts: string[], start: string, leads: Leads, env: Env): MapLocation | null {
  const near = mapAbove(start, drafts)
  if (near && isDraft(near, drafts, leads, env)) return foundWithout([...drafts, realPathOf(near.configPath)], start, leads, env)
  const place = placeOf(start)
  const here = checkoutOf(place)
  const around = mapAround(start, near, env)
  const beyond = around ? null : here && leads(here)
  const found = beyond ? { ...beyond, workTree: null } : around
  if (!found) return null
  return here && !standsInTheEstate(found, start, place, here) ? seenFrom(found, place, here) : { ...found, outside: null }
}

export function signpostOf(here: Checkout, env: Env): Signpost | null {
  const setting = settingOf(here, SIGNPOST, env)
  if (!setting) return null
  if ('unread' in setting) return { leadsTo: null, map: null, passedOver: `git could not read ${setting.unread}` }
  const leadsTo = setting.value || NO_VALUE
  const passedOver = (why: string) => ({ leadsTo, map: null, passedOver: why })
  if (!isAbsolute(leadsTo)) return passedOver('it names no absolute path')
  const map = mapIn(leadsTo)
  if (!map) return passedOver('no map is there')
  const repos = reposOf(map)
  if (repos && registeredIn(map.estateRoot, repos, here).length === 0) return passedOver('the map there registers no repo that leads to this repository')
  return { leadsTo, map: { ...map, bySignpost: true }, passedOver: null }
}

function standsInTheEstate({ estateRoot, workTree }: Around, start: string, place: string, here: Checkout) {
  return (workTree !== null && holds(estateRoot, inMain(workTree, start))) || inTheEstate(estateRoot, place, here)
}

function seenFrom(found: Around, place: string, here: Checkout): MapLocation {
  const lying = registeredIn(found.estateRoot, reposOf(found) ?? [], here)
  const ours = lying.find(({ folder }) => holds(folder, place)) ?? lying[0]
  if (!ours?.outside) return { ...found, outside: null }
  const registeredAt = ours.checkout.root
  const main = registeredAt === here.root ? (linkedWorkTree(here.root)?.main ?? here.git) : registeredAt
  return { ...found, outside: here, workTree: here.linked ? { root: here.root, main } : null }
}

// Settings in the drafts folder of a work tree are a draft where the map found without them registers a repo outside the estate root there.
function isDraft(near: Found, drafts: string[], leads: Leads, env: Env) {
  const tree = checkoutOf(placeOf(near.estateRoot))
  if (!tree?.linked || realPathOf(near.mapDir) !== join(tree.root, INNER_DIR) || !mayHoldDrafts(tree)) return false
  const without = foundWithout([...drafts, realPathOf(near.configPath)], tree.root, leads, env)
  if (!without || !(without.outside || isUnreadMapOf(tree, without, leads))) return false
  return gitTracks(tree.root, join(tree.root, INNER_DIR, CONFIG_FILE), env) === false
}

function isUnreadMapOf(tree: Checkout, found: MapLocation, leads: Leads) {
  const led = leads(tree)
  return reposOf(found) === null && (holdsRecord(tree) || (led !== null && realPathOf(led.configPath) === realPathOf(found.configPath)))
}

// A hook asks this, and git is not started for a map that such a work tree holds as its own.
function mayHoldDrafts(tree: Checkout) {
  return mayHoldSetting(tree, SIGNPOST) || holdsRecord(tree)
}

function holdsRecord({ root }: Checkout) {
  return stateOf(join(root, INNER_DIR, DRAFT_RECORD)) === 'file'
}

function reposOf({ configPath }: Found) {
  try {
    return validateConfig(readWritten(configPath), configPath).repos
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error
    return null
  }
}

function mapAround(start: string, near: Found | null, env: Env): Around | null {
  const tree = linkedWorkTree(start)
  if (!tree) return near && { ...near, workTree: null }
  if (near && !holds(tree.root, near.configPath)) return { ...near, workTree: tree }
  if (near && !isCopy(tree, near.configPath, env)) return { ...near, workTree: null }
  const ours = mapAbove(inMain(tree, start))
  return ours && { ...ours, workTree: tree }
}

export function loadEstate(startDir: string, env: Env): Estate | null {
  const found = findEstate(startDir, env)
  return found && estateAt(found)
}

export function estateAt(found: MapLocation): Estate {
  const written = readWritten(found.configPath)
  const config = validateConfig(written, found.configPath)
  const { connections } = written as WrittenSettings
  return { ...found, config, oldMap: connections === undefined, unasked: unaskedOn({ connections }) }
}

export function requireEstate(io: Io) {
  const estate = loadEstate(io.cwd, io.env)
  if (!estate) throw new PluginError(asSentences(whyNoMap(io.cwd, io.env)))
  return estate
}

const quoted = (command: string) => `"${command}"`

export function whyNoMap(dir: string, env: Env, shown = quoted): string[] {
  const opening = `no context map found from ${dir}`
  const passedOver = signpostPassedOver(dir, env, shown)
  if (passedOver) return [opening, ...passedOver]
  const elsewhere = `a map that lies elsewhere may register this repository: ${shown('context-central signpost')}, run from that map's folder, has it found from here`
  return [opening, `${shown('context-central init --plain --dry-run')} lists what a plain map would write here, and /context-central:onboard sets a map up`, ...(checkoutOf(placeOf(dir)) ? [elsewhere] : [])]
}

export function signpostPassedOver(dir: string, env: Env, shown = quoted): [what: string, whatToDo: string] | null {
  const here = checkoutOf(placeOf(dir))
  if (!here) return null
  const signpost = signpostOf(here, env)
  if (!signpost?.passedOver) return null
  const { leadsTo, passedOver } = signpost
  const itsSignpost = `the signpost of the repository at ${here.root}`
  if (leadsTo === null) return [`${itsSignpost} was not followed: ${passedOver}`, `${shown('git status')}, run in that repository, says why`]
  return [
    `${itsSignpost} leads to ${leadsTo} and was not followed: ${passedOver}`,
    `${shown('context-central signpost')}, run from the folder of the map that registers that repository, writes it anew, and ${shown(`git config --local --unset-all ${SIGNPOST}`)}, run in that repository, takes it away`,
  ]
}

function asSentences([opening, ...rest]: string[]) {
  return [opening, ...rest.map(said => said[0].toUpperCase() + said.slice(1))].map(said => `${said}.`).join(' ')
}

export function coverage(estate: Estate, dir: string): Coverage | null {
  const within = coverageWithin(estate, dir)
  const outside = outsideAt(estate, dir, within)
  return outside ? `repo:${outside.name}` : within
}

function coverageWithin(estate: Estate, dir: string): Coverage | null {
  const rel = relative(estate.estateRoot, inCheckout(estate, dir))
  if (rel.startsWith('..') || isAbsolute(rel)) return null
  if (rel === '') return 'root'
  if (isLeftAlone(estate, rel)) return null
  if (estate.layout === 'inner') return 'inside'
  const repo = estate.config.repos.find(candidate => isUnder(candidate.path, rel))
  if (repo) return `repo:${repo.name}`
  return estate.config.nodeDirs.some(nodeDir => isUnder(nodeDir, rel)) ? 'node' : null
}

function outsideAt(estate: Estate, dir: string, within: Coverage | null): Repo | null {
  if (within !== null && within !== 'inside') return null
  const { estateRoot, config } = estate
  const found = outsideRepoAt(estateRoot, config.repos, dir)
  if (!found) return null
  const asRegistered = join(estateRoot, found.repo.path, relative(found.folder, placeOf(resolve(dir))))
  return [resolve(dir), asRegistered].some(path => isLeftAlone(estate, relative(estateRoot, path))) ? null : found.repo
}

function isLeftAlone({ config }: Estate, rel: string) {
  return config.leftAlone.some(entry => isUnder(entry, rel))
}

function isUnder(path: string, rel: string) {
  return rel === fromPosix(path) || rel.startsWith(fromPosix(path) + sep)
}

export function repoAt(estate: Estate, dir: string): Repo | null {
  const within = coverageWithin(estate, dir)
  const outside = outsideAt(estate, dir, within)
  if (outside || !within) return outside
  const here = inCheckout(estate, dir)
  const holding = estate.config.repos.filter(repo => {
    const root = resolve(estate.estateRoot, repo.path)
    return here === root || here.startsWith(root + sep)
  })
  return holding.sort((a, b) => b.path.length - a.path.length)[0] ?? null
}

export function reposNamed({ config }: Estate, name: string) {
  const named = config.repos.filter(candidate => candidate.name === name)
  if (named.length === 0) throw new PluginError(`no repo "${name}" in this estate. Its repos: ${config.repos.map(candidate => candidate.name).join(', ') || 'none'}.`)
  return named
}

export function repoFolder(estate: Estate, repo: Repo) {
  const { estateRoot, workTree, outside } = estate
  const folder = resolve(estateRoot, repo.path)
  if (outside) return outsideHere(estate).find(one => one.repo === repo)?.folder ?? folder
  return workTree ? inTree(workTree, folder) : folder
}

// Where two checkouts of one repository are registered, this one stands for the first alone.
function outsideHere({ estateRoot, config, outside }: Estate): Registered[] {
  const lying = outside ? registeredIn(estateRoot, config.repos, outside) : []
  return lying.filter(one => one.outside && one.checkout.root === lying[0].checkout.root)
}

export function standardsFiles(estate: Estate, repo: Repo): StandardsFile[] {
  const { estateRoot, mapDir, layout, config, workTree } = estate
  const folder = join(mapDir, STANDARDS_DIR)
  const kept = config.nodeDirs.includes(STANDARDS_DIR)
  const namedAfter = (name: string) => join(folder, `${name}.md`)
  const named = namedAfter(repo.name)
  const nameable = NODE_NAME.test(repo.name)
  const byName = kept && nameable && stateOf(named) === 'file' ? [{ rel: relative(estateRoot, named).split(sep).join('/'), path: named }] : []
  const ofTheMap = (path: string) => layout === 'inner' && holds(mapDir, path)
  const outside = outsideHere(estate).map(({ repo, folder }) => ({ from: resolve(estateRoot, repo.path), to: folder }))
  const moved = (path: string) => {
    const under = outside.find(({ from }) => holds(from, path))
    return under ? join(under.to, relative(under.from, path)) : workTree ? inTree(workTree, path) : path
  }
  const here = (path: string) => (!ofTheMap(path) && stateOf(moved(path)) === 'file' ? moved(path) : path)
  const listed = (repo.standards ?? []).map(rel => ({ rel, path: here(resolve(estateRoot, rel)) }))
  const seen = new Set<string>()
  const files = [...byName, ...listed]
    .map(file => ({ ...file, state: stateOf(file.path), real: realPath(file.path) }))
    .filter(file => !seen.has(file.real) && seen.add(file.real))
  const underAnotherName = () => {
    const ofOthers = new Set(config.repos.filter(other => NODE_NAME.test(other.name)).map(other => realPath(namedAfter(other.name))))
    return files.find(file => file.state === 'file' && dirname(file.real) === realPath(folder) && !ofOthers.has(file.real))
  }
  const note = !kept ? undefined : nameable ? byName.map(file => realPath(file.path))[0] : underAnotherName()?.real
  return files.map(({ real, ...file }) => ({ ...file, note: real === note }))
}

function inCheckout({ workTree }: Estate, dir: string) {
  return workTree ? inMain(workTree, resolve(dir)) : resolve(dir)
}

function stateOf(path: string): StandardsFile['state'] {
  const stat = statSync(path, { throwIfNoEntry: false })
  if (!stat) return 'missing'
  return stat.isFile() ? 'file' : 'folder'
}

function realPath(path: string) {
  try {
    return realpathSync.native(path)
  } catch {
    return path
  }
}

function mapIn(dir: string): Found | null {
  const held = candidates(dir).find(({ configPath }) => isPluginConfig(configPath))
  return held ? { ...held, mapDir: dirname(held.configPath), bySignpost: false } : null
}

function mapAbove(start: string, drafts: string[] = []): Found | null {
  let dir = start
  for (;;) {
    const map = mapIn(dir)
    if (map && !drafts.includes(realPathOf(map.configPath))) return map
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

// One estate has one map: a folder at the map's place in a work tree that git does not track there is that work tree's drafts.
function isCopy(tree: WorkTree, configPath: string, env: Env) {
  return isPluginConfig(inMain(tree, configPath)) && gitTracks(tree.root, configPath, env) === false
}

function candidates(dir: string): Omit<Found, 'mapDir' | 'bySignpost'>[] {
  const here = join(dir, CONFIG_FILE)
  return [
    basename(dir) === INNER_DIR ? { layout: 'inner', configPath: here, estateRoot: dirname(dir) } : { layout: 'root', configPath: here, estateRoot: dir },
    { layout: 'inner', configPath: join(dir, INNER_DIR, CONFIG_FILE), estateRoot: dir },
  ]
}

// Other tools write files named estate.json; only one carrying the marker is a map.
function isPluginConfig(path: string) {
  if (!existsSync(path)) return false
  try {
    return readFileSync(path, 'utf8').includes(CONFIG_MARKER)
  } catch {
    return false
  }
}

function readWritten(path: string): unknown {
  try {
    return JSON.parse(withoutBom(readFileSync(path, 'utf8')))
  } catch (error) {
    throw new ConfigError(`${path}: not valid JSON (${(error as Error).message})`)
  }
}

export function validateConfig(raw: unknown, label: string) {
  return normalise(raw as WrittenSettings | null, message => {
    throw new ConfigError(`${label}: ${message}`)
  })
}

function normalise(raw: WrittenSettings | null, fail: Fail): Settings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('the config must be a JSON object')
  if (raw.contextCentral !== SCHEMA) fail(`"contextCentral" is ${JSON.stringify(raw.contextCentral)}; this version reads ${SCHEMA}`)
  if (typeof raw.name !== 'string' || !raw.name) fail('"name" must be a non-empty string')
  const tracker = raw.connections === undefined ? (raw.tracker ?? {}) : {}
  const keyPatterns = patterns(tracker.keyPatterns ?? [], 'tracker.keyPatterns', fail)
  const repos = list(raw.repos ?? [], 'repos', fail).map(repo => normaliseRepo(repo as string | WrittenRepo | null, fail))
  const workDir = text(raw.workDir ?? 'work', 'workDir', fail)
  const deepDirs = strings(raw.deepDirs ?? ['sources'], 'deepDirs', fail)
  return {
    ...raw,
    title: text(raw.title ?? raw.name, 'title', fail),
    hub: text(raw.hub ?? 'CLAUDE.md', 'hub', fail),
    nodeDirs: strings(raw.nodeDirs ?? DEFAULT_NODE_DIRS, 'nodeDirs', fail),
    notNodes: strings(raw.notNodes ?? [], 'notNodes', fail).map(entry => entry.replace(/\/+$/, '')),
    leftAlone: strings(raw.leftAlone ?? [], 'leftAlone', fail),
    workDir,
    researchDir: raw.researchDir === undefined ? 'research' : researchFolder(raw.researchDir, workDir, deepDirs, fail),
    deepDirs,
    deepPatterns: strings(raw.deepPatterns ?? ['*-full-text.md'], 'deepPatterns', fail),
    legacyHooks: strings(raw.legacyHooks ?? [], 'legacyHooks', fail),
    repos,
    tracker: { type: 'none', ...tracker, keyPatterns },
    connections: raw.connections === undefined ? connectionsOfOldMap(raw, keyPatterns) : readConnections(raw.connections, repos.map(repo => repo.name), fail),
    evidence: evidence(raw.evidence, fail),
    budgets: { ...DEFAULT_BUDGETS, ...(raw.budgets ?? {}) },
    glossary: raw.glossary === undefined ? undefined : pathsInEstate([text(raw.glossary, 'glossary', fail)], 'glossary', fail)[0],
    researchSkill: raw.researchSkill === undefined ? undefined : skillName(raw.researchSkill, 'researchSkill', fail),
    readingTemplate: raw.readingTemplate === undefined ? undefined : pathsInEstate([text(raw.readingTemplate, 'readingTemplate', fail)], 'readingTemplate', fail)[0],
  }
}

function researchFolder(value: unknown, workDir: string, deepDirs: string[], fail: Fail) {
  const written = text(value, 'researchDir', fail)
  const dir = written.replace(/\/+$/, '')
  const parts = dir.split('/')
  const lower = dir.toLowerCase()
  const deep = deepDirs.find(kept => parts.some(part => part.toLowerCase() === kept.toLowerCase()))
  if (/^([/\\]|[A-Za-z]:)/.test(written) || dir.includes('\\') || parts.some(part => part === '' || part === '.' || part === '..')) fail(`"researchDir" is "${written}"; it names a folder counted from the map's folder, with forward slashes and no ".."`)
  if (parts.some(part => part.startsWith('.') || part === 'node_modules')) fail(`"researchDir" is "${written}"; the map never lists a folder whose name opens with a dot, nor node_modules`)
  if ([workDir.replace(/\/+$/, '').toLowerCase(), 'log'].some(kept => lower === kept || lower.startsWith(`${kept}/`))) fail(`"researchDir" is "${written}"; research's folder is not the work folder or the log, nor a folder inside one of them`)
  if (deep !== undefined) fail(`"researchDir" is "${written}"; the map keeps a folder named ${deep} for the deep tier, so nothing under it is read as a note`)
  return dir
}

function normaliseRepo(repo: string | WrittenRepo | null, fail: Fail): Repo {
  const entry = typeof repo === 'string' ? { name: repo } : repo
  if (!entry || typeof entry.name !== 'string' || !entry.name) fail('each entry in "repos" needs a "name"')
  if (!oneLine(entry.name)) fail('each entry in "repos" needs a "name" on one line')
  const inRepo: Fail = message => fail(`repo "${entry.name}": ${message}`)
  if (entry.path !== undefined && (typeof entry.path !== 'string' || !oneLine(entry.path))) inRepo('"path" must be one line of text')
  return {
    path: entry.name,
    ...entry,
    standards: entry.standards === undefined ? undefined : pathsInEstate(entry.standards, 'standards', inRepo),
    checks: entry.checks === undefined ? undefined : singleLines(entry.checks, 'checks', inRepo),
    steps: entry.steps === undefined ? undefined : namedSteps(stepSkills(entry.steps, inRepo)),
  }
}

function stepSkills(value: unknown, fail: Fail): Partial<Record<Step, string>> {
  if (!isObject(value)) fail('"steps" must be an object naming a skill for research, prep, design or implement')
  const named: Partial<Record<Step, string>> = {}
  for (const [key, skill] of Object.entries(value)) {
    if (!isStep(key)) fail(`"steps" names "${key}"; a step there is research, prep, design or implement`)
    named[key] = skillName(skill, `steps.${key}`, fail)
  }
  return named
}

function namedSteps(steps: Partial<Record<Step, string>>) {
  return Object.keys(steps).length > 0 ? steps : undefined
}

function isStep(key: string): key is Step {
  return (STEPS as readonly string[]).includes(key)
}

function singleLines(value: unknown, name: string, fail: Fail) {
  const items = strings(value, name, fail)
  if (!items.every(oneLine)) fail(`each entry in "${name}" must be one line of text`)
  return items
}

function oneLine(text: string) {
  return text.trim() !== '' && !/[\u0000-\u0008\u000a-\u001f\u007f\u0085\u2028\u2029]/.test(text)
}

function pathsInEstate(value: unknown, name: string, fail: Fail) {
  const paths = singleLines(value, name, fail)
  const outside = paths.find(path => /^([/\\]|[A-Za-z]:)/.test(path) || path.includes('\\') || path.split('/').includes('..'))
  if (outside !== undefined) fail(`"${name}" holds "${outside}"; a path there is counted from the estate root, with forward slashes and no ".."`)
  return paths
}

function evidence(value: { commit?: unknown } | null = {}, fail: Fail): EvidenceSettings {
  const commit = value?.commit === undefined ? false : value.commit
  if (value === null || typeof value !== 'object' || Array.isArray(value) || typeof commit !== 'boolean') fail('"evidence.commit" must be true or false')
  return { ...value, commit }
}

function fromPosix(path: string) {
  return path.split('/').join(sep)
}
