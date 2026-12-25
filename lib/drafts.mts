import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, posix, relative, sep } from 'node:path'
import { ConfigError, PluginError } from './errors.mts'
import { CONFIG_FILE, DRAFT_RECORD, INNER_DIR, validateConfig } from './estate.mts'
import { glossaryPath, glossaryRepo } from './glossary.mts'
import { copyWhole, locked } from './lock.mts'
import { makeFolder } from './nodes.mts'
import { researchTaken } from './research.mts'
import { withoutBom } from './text.mts'
import { holds, trackedUnder } from './worktree.mts'
import type { Env } from './cli.mts'
import type { Estate } from './estate.mts'
import type { WorkTree } from './worktree.mts'

export interface Taken {
  took: string[]
  kept: { rel: string; why: string }[]
}

export interface Drafts {
  dir: string
  tracked: ReadonlySet<string>
  keptOut: boolean
}

type Drafted = { [rel: string]: string }

type Verdict = 'took' | 'same' | { kept: string }

const IN_THE_MAP = '.in-the-map'
const GIT_IGNORE = '.gitignore'
const EVERYTHING = '*\n'
const NONE_TRACKED: ReadonlySet<string> = new Set()

// Git and the disk may spell one name in two forms of Unicode, so a tracked name is matched in one.
const composed = (name: string) => name.normalize('NFC')

export function draftsDir(estate: Estate, tree: WorkTree | null = estate.workTree) {
  const { layout, mapDir } = estate
  if (tree && isOutside(estate, tree)) return join(tree.root, INNER_DIR)
  return tree && layout === 'inner' && mapDir !== tree.main && holds(tree.main, mapDir) ? join(tree.root, relative(tree.main, mapDir)) : null
}

function isOutside({ outside, workTree }: Estate, tree: WorkTree) {
  return outside !== null && tree === workTree
}

export function draftsOf(estate: Estate, env: Env, tree: WorkTree | null = estate.workTree): Drafts | null {
  const dir = draftsDir(estate, tree)
  if (!dir || !tree) return null
  const tracked = trackedIn(tree, dir, env)
  if (!tracked) throw new PluginError(`git gave no answer in ${tree.root}, so a draft there cannot be told from a file git tracks; run git status there to see why`)
  return { dir, tracked, keptOut: isOutside(estate, tree) }
}

export function inMap(estate: Estate, dir: string | null, given: string) {
  const folder = isAbsolute(given) ? [dir, estate.mapDir].find(held => held !== null && holds(held, given)) : estate.mapDir
  if (!folder || given.split(/[\\/]/).includes('..')) return null
  const rel = posix.normalize((isAbsolute(given) ? relative(folder, given) : given).split(sep).join('/'))
  return isMapFile(estate, rel) && !statSync(join(estate.mapDir, rel), { throwIfNoEntry: false })?.isDirectory() ? rel : null
}

export function mapFiles(estate: Estate) {
  const { nodeDirs, workDir, researchDir } = estate.config
  const research = researchTaken(estate) ? [] : [researchDir]
  return { files: [CONFIG_FILE, ...ownGlossary(estate)], folders: [...new Set([...nodeDirs, workDir, ...research].map(dir => dir.replace(/\/+$/, '')))] }
}

export function drafted(estate: Estate, drafts: Drafts | null, rel: string, from: string) {
  const ours = join(estate.mapDir, rel)
  if (!drafts) return ours
  if (isFile(drafts.dir)) throw new PluginError(`${drafts.dir} is a file, not a folder, so no draft can be made there`)
  const draft = join(drafts.dir, rel)
  if (drafts.tracked.has(composed(rel))) return draft
  const record = readRecord(drafts.dir)
  const unedited = untouched(draft, record[rel])
  if (!isFile(ours) && unedited) forget(drafts, record, rel, from)
  if (drafts.keptOut) keepOutOfGit(drafts.dir, rel)
  if (!isFile(ours)) {
    makeFolder(drafts.dir, posix.dirname(rel))
    return draft
  }
  if (!statSync(draft, { throwIfNoEntry: false }) || (unedited && hashOf(ours) !== record[rel])) copyIn(drafts.dir, record, rel, ours)
  return draft
}

export function waitingIn(estate: Estate, dir: string, tracked: ReadonlySet<string> = NONE_TRACKED) {
  const record = readRecord(dir)
  return draftsIn(dir, tracked).filter(rel => !sameAsOurs(estate, dir, rel) && !untouched(join(dir, rel), record[rel]))
}

export function take(estate: Estate, drafts: Drafts, over: string[], from: string): Taken {
  const { dir, tracked } = drafts
  const waiting = draftsIn(dir, tracked)
  const unmet = over.find(rel => !waiting.includes(rel))
  if (unmet) throw new PluginError(`no draft of ${unmet} waits here`)
  const taken: Taken = { took: [], kept: [] }
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return taken
  return locked(estate.mapDir, () => {
    const record = readRecord(dir)
    forgetCopies(dir, from)
    for (const rel of waiting) {
      const verdict = settle(estate, dir, rel, record[rel], over.includes(rel))
      if (typeof verdict === 'object') {
        taken.kept.push({ rel, why: verdict.kept })
        continue
      }
      const refused = unremoved(join(dir, rel))
      if (refused) taken.kept.push({ rel, why: `it is in the map, and its draft could not be removed (${refused}); remove it by hand` })
      else if (verdict === 'took') taken.took.push(rel)
    }
    tidy(drafts, Object.fromEntries(Object.entries(record).filter(([rel]) => isFile(join(dir, rel)))), from)
    return taken
  })
}

export function awaitsTaking(estate: Estate, env: Env, rel: string) {
  const dir = draftsDir(estate)
  if (!dir || !estate.workTree) return false
  return waitingIn(estate, dir, trackedIn(estate.workTree, dir, env) ?? NONE_TRACKED).includes(rel)
}

function unremoved(path: string, remove: (path: string) => void = rmSync) {
  try {
    remove(path)
    return null
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    if (!code) throw error
    return code
  }
}

function trackedIn(tree: WorkTree, dir: string, env: Env): ReadonlySet<string> | null {
  const tracked = trackedUnder(tree.root, dir, env)
  return tracked && new Set(tracked.map(composed))
}

function copyIn(dir: string, record: Drafted, rel: string, ours: string) {
  try {
    makeFolder(dir, posix.dirname(rel))
    copyFileSync(ours, join(dir, rel))
  } catch (error) {
    throw notDrafted(rel, error)
  }
  writeRecord(dir, { ...record, [rel]: hashOf(ours) })
}

function keepOutOfGit(dir: string, rel: string) {
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, GIT_IGNORE), EVERYTHING, { flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw notDrafted(rel, error)
  }
}

function notDrafted(rel: string, error: unknown) {
  const { code } = error as NodeJS.ErrnoException
  return code ? new PluginError(`${rel} could not be drafted (${code})`) : error
}

function forget(drafts: Drafts, record: Drafted, rel: string, from: string) {
  rmSync(join(drafts.dir, rel))
  tidy(drafts, Object.fromEntries(Object.entries(record).filter(([held]) => held !== rel)), from)
}

function settle(estate: Estate, drafts: string, rel: string, base: string | undefined, forced: boolean): Verdict {
  const draft = join(drafts, rel)
  const ours = join(estate.mapDir, rel)
  const held = isFile(ours)
  if (sameAsOurs(estate, drafts, rel) || untouched(draft, base)) return 'same'
  if (!isMapFile(estate, rel)) return { kept: 'not a file of the map' }
  if (statSync(ours, { throwIfNoEntry: false })?.isDirectory()) return { kept: 'the map holds a folder at this path' }
  const fault = rel === CONFIG_FILE ? settingsFault(draft) : null
  if (fault) return { kept: fault }
  if (held && !forced && base !== hashOf(ours)) return { kept: `${base ? "the map's file changed after this was drafted" : 'the map holds this file and the draft was not made from it'}; compare it with ${toCompare(drafts, rel, ours)}, then run context-central take --over ${rel}` }
  try {
    makeFolder(estate.mapDir, posix.dirname(rel))
    copyWhole(draft, ours)
  } catch (error) {
    if (error instanceof PluginError) return { kept: error.message }
    const { code } = error as NodeJS.ErrnoException
    if (!code) throw error
    return { kept: `it could not be written into the map (${code})` }
  }
  return 'took'
}

function toCompare(drafts: string, rel: string, ours: string) {
  const copy = join(drafts, IN_THE_MAP, rel)
  try {
    makeFolder(drafts, posix.dirname(`${IN_THE_MAP}/${rel}`))
    copyFileSync(ours, copy)
    return `${copy}, a copy of the map's file as it now is`
  } catch (error) {
    if (!(error instanceof PluginError) && !(error as NodeJS.ErrnoException).code) throw error
    return ours
  }
}

function forgetCopies(drafts: string, from: string) {
  const copies = join(drafts, IN_THE_MAP)
  if (holds(copies, from)) return
  try {
    rmSync(copies, { recursive: true, force: true })
  } catch (error) {
    if (!(error as NodeJS.ErrnoException).code) throw error
  }
}

function settingsFault(draft: string) {
  try {
    validateConfig(JSON.parse(withoutBom(readFileSync(draft, 'utf8'))), CONFIG_FILE)
    return null
  } catch (error) {
    if (error instanceof SyntaxError) return `not valid JSON (${error.message})`
    if (!(error instanceof ConfigError)) throw error
    return error.message.replace(`${CONFIG_FILE}: `, '')
  }
}

function sameAsOurs(estate: Estate, drafts: string, rel: string) {
  const ours = join(estate.mapDir, rel)
  return isFile(ours) && readFileSync(join(drafts, rel)).equals(readFileSync(ours))
}

function untouched(draft: string, base: string | undefined) {
  return base !== undefined && isFile(draft) && hashOf(draft) === base
}

function draftsIn(dir: string, tracked: ReadonlySet<string>, below = ''): string[] {
  if (!statSync(join(dir, below), { throwIfNoEntry: false })?.isDirectory()) return []
  return readdirSync(join(dir, below), { withFileTypes: true })
    .filter(entry => !entry.name.startsWith('.'))
    .flatMap(entry => {
      const rel = below ? `${below}/${entry.name}` : entry.name
      return entry.isDirectory() ? draftsIn(dir, tracked, rel) : entry.isFile() && !tracked.has(composed(rel)) ? [rel] : []
    })
    .sort()
}

// The record and a folder that cannot be removed hold nothing of the map, so each is left for the next take.
function tidy({ dir, keptOut }: Drafts, record: Drafted, from: string) {
  if (Object.keys(record).length > 0) writeRecord(dir, record)
  else unremoved(join(dir, DRAFT_RECORD))
  prune(dir, from)
  if (!keptOut || holds(dir, from) || !holdsOurIgnoreFileAlone(dir)) return
  unremoved(join(dir, GIT_IGNORE))
  unremoved(dir, rmdirSync)
}

function holdsOurIgnoreFileAlone(dir: string) {
  const ignoreFile = join(dir, GIT_IGNORE)
  return isFile(ignoreFile) && readdirSync(dir).length === 1 && readFileSync(ignoreFile, 'utf8') === EVERYTHING
}

function prune(dir: string, from: string) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) if (entry.isDirectory() && !entry.name.startsWith('.')) prune(join(dir, entry.name), from)
  if (readdirSync(dir).length === 0 && !holds(dir, from)) unremoved(dir, rmdirSync)
}

function isMapFile(estate: Estate, rel: string) {
  const { files, folders } = mapFiles(estate)
  const hidden = rel.split('/').some(part => part.startsWith('.'))
  return files.includes(rel) || (!hidden && !rel.endsWith('/') && folders.some(folder => rel.startsWith(`${folder}/`)))
}

function ownGlossary(estate: Estate) {
  const glossary = glossaryPath(estate)
  return glossaryRepo(estate) === null && glossary !== estate.mapDir && holds(estate.mapDir, glossary) ? [relative(estate.mapDir, glossary).split(sep).join('/')] : []
}

function readRecord(drafts: string): Drafted {
  try {
    const held = JSON.parse(readFileSync(join(drafts, DRAFT_RECORD), 'utf8')) as unknown
    return held && typeof held === 'object' && !Array.isArray(held) ? (held as Drafted) : {}
  } catch {
    return {}
  }
}

function writeRecord(drafts: string, record: Drafted) {
  writeFileSync(join(drafts, DRAFT_RECORD), `${JSON.stringify(record, null, 2)}\n`)
}

function hashOf(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function isFile(path: string) {
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false
}
