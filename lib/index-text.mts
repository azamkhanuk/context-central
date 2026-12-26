import { existsSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { listed } from './connections.mts'
import { draftsDir, waitingIn } from './drafts.mts'
import { repoAt, standardsFiles } from './estate.mts'
import { fileAt, hubPath, inFlight, listWorkItems } from './nodes.mts'
import { rowWords, unproven } from './proof.mts'
import { whatItIsOf } from './worktree.mts'
import type { Env } from './cli.mts'
import type { Connection } from './connections.mts'
import type { Estate } from './estate.mts'

const LAST_LINE = "A work item's state file records where it stands and what is next. context-central resolve <item> lists the notes behind it. Evidence that is not text sits in the item's evidence/ folder, named in a note."
const HOW_TO_ASK = 'context-central connections says how this machine reaches each.'
const HOW_A_FILE_IS_WRITTEN = 'From here a file of the map is read and written at the path context-central draft prints for it, and context-central take puts what was written into the map.'
const CONNECTIONS_CHARS = 400

type IndexItem = ReturnType<typeof indexData>['items'][number]

export interface IndexRepo {
  name: string
  note: string
  path: string
  standards: string | null
  standardsPath: string | null
}

export function indexData(estate: Estate, env: Env, { startDir = undefined, until = undefined }: { startDir?: string; until?: number } = {}) {
  const items = listWorkItems(estate)
    .filter(inFlight)
    .map(item => ({ id: item.id, title: item.title, entry: item.entry?.rel ?? null, path: item.entry?.path ?? null, proof: rowWords(unproven(estate, item, env, until)) }))
  const connections = listed(estate.config.connections).map(({ name, entry }) => ({ name, holds: entry.holds }))
  return { title: estate.config.title, mapDir: estate.mapDir, hub: hubPath(estate), repo: repoAround(estate, startDir), connections, items }
}

export function buildIndex(estate: Estate, env: Env, { absolute = false, startDir = undefined, until = undefined }: { absolute?: boolean; startDir?: string; until?: number } = {}) {
  const { title, mapDir, hub, repo, items } = indexData(estate, env, { startDir, until })
  const head = [`Context map "${title}": ${mapDir}`, `Hub: ${hub}${existsSync(hub) ? '' : ' (missing)'}`, ...(repo ? [repoLine(repo, absolute)] : []), ...workTreeLines(estate), ...connectionsLine(listed(estate.config.connections))]
  if (items.length === 0) return [...head, 'No work in flight.'].join('\n')
  const { indexChars } = estate.config.budgets
  const rowsOf = (listed: IndexItem[]) => listed.map(item => rowOf(item, absolute))
  const withRows = (rows: string[]) => [...head, `Work in flight (${items.length}):`, ...rows, ...restRow(items.length - rows.length), LAST_LINE].join('\n')
  const whole = withRows(rowsOf(items))
  if (whole.length <= indexChars) return whole
  const kept = rowsOf(lastWrittenFirst(items)).slice(0, -1)
  while (kept.length > 0 && withRows(kept).length > indexChars) kept.pop()
  return withRows(kept)
}

function rowOf({ id, title, entry, path, proof }: IndexItem, absolute: boolean) {
  return `- ${id} | ${title} | ${(absolute ? path : entry) ?? 'no entry file'}${proof ? ` | proof: ${proof}` : ''}`
}

function lastWrittenFirst(items: IndexItem[]) {
  const at = new Map(items.map(item => [item, writtenAt(item.path)]))
  return items.toSorted((a, b) => at.get(b)! - at.get(a)!)
}

function writtenAt(path: string | null) {
  return path === null ? 0 : (statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0)
}

function repoAround(estate: Estate, startDir: string | undefined): IndexRepo | null {
  const repo = startDir === undefined ? null : repoAt(estate, startDir)
  if (!repo) return null
  const note = `repos/${repo.name}.md`
  const path = join(estate.mapDir, note)
  if (!fileAt(path)) return null
  const standards = standardsFiles(estate, repo).find(file => file.note) ?? null
  return { name: repo.name, note, path, standards: standards && relative(estate.mapDir, standards.path).split(sep).join('/'), standardsPath: standards?.path ?? null }
}

function repoLine({ name, note, path, standards, standardsPath }: IndexRepo, absolute: boolean) {
  const also = standards ? `; standards: ${absolute ? standardsPath : standards}` : ''
  return `Repo ${name}: ${absolute ? path : note}${also}`
}

function workTreeLines(estate: Estate) {
  if (!estate.workTree) return []
  const drafts = draftsDir(estate)
  const waiting = drafts ? waitingIn(estate, drafts).length : 0
  return [
    `Work tree: ${estate.workTree.root}, of ${whatItIsOf(estate.workTree)}.${drafts ? ` ${HOW_A_FILE_IS_WRITTEN}` : ''}`,
    ...(waiting > 0 ? [`Drafts not yet in the map: ${waiting}, under ${drafts}.`] : []),
  ]
}

function connectionsLine(connections: Connection[]) {
  if (connections.length === 0) return []
  const line = (describe: (connection: Connection) => string) => `Connections: ${connections.map(describe).join('; ')}. ${HOW_TO_ASK}`
  const short = ({ name, entry }: Connection) => `${name} holds ${entry.holds}`
  const fitting = [line(connection => `${short(connection)}${waysRecorded(connection)}`), line(short)].find(text => text.length <= CONNECTIONS_CHARS)
  return [fitting ?? `Connections: ${connections.length} are recorded. context-central connections lists them and says how this machine reaches each.`]
}

function waysRecorded({ entry }: Connection) {
  const ways = [
    ...(entry.preset ? [`preset ${entry.preset}`] : []),
    ...(entry.server ? [`server ${entry.server}`] : []),
    ...(entry.commands ? ['its own command'] : []),
    ...(entry.route !== undefined ? ['a route written down'] : []),
    ...(entry.account ? [`as ${entry.account}`] : []),
  ]
  return ways.length > 0 ? ` (${ways.join(', ')})` : ''
}

function restRow(hidden: number) {
  return hidden > 0 ? [`- and ${hidden} more: context-central work list`] : []
}
