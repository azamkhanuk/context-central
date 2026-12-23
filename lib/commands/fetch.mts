import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { FETCH_WORDS, PULL_REQUESTS, REFERENCE, TICKETS, chosenAmong, kindOf, listed, notRunningAs, parametersOf, pinnedAccount, pinnedToken, referenceOf, ticketOf, whyNotStarted } from '../connections.mts'
import { PluginError, UsageError } from '../errors.mts'
import { repoAt, repoFolder, requireEstate } from '../estate.mts'
import { locked, writeWhole } from '../lock.mts'
import { howItFailed } from '../machine.mts'
import { findWorkItem, folderAt, folderToSaveIn, makeFolder, nextSourceNumber } from '../nodes.mts'
import { PAGE, PAGE_NAME_CHARS, addressOf, laidPage, mediaOf, readPage } from '../page.mts'
import { presetNamed } from '../presets.mts'
import { requireResearch } from '../research.mts'
import { formatBytes, localDate } from '../text.mts'
import type { Env, Io } from '../cli.mts'
import type { Connection } from '../connections.mts'
import type { Estate, Repo } from '../estate.mts'
import type { WorkItem } from '../nodes.mts'
import type { InARepository, Laid, Preset, Reading } from '../presets.mts'
import type { Research } from '../research.mts'

interface Asked {
  reference: string
  repo: string | undefined
}

interface Place {
  repo: string | null | undefined
  cwd: string
}

interface Flags {
  item?: string
  research?: string
  repo?: string
  connection?: string
  check?: boolean
}

export const summary = 'Read a ticket or a pull request through its connection, or a page of the web at its address, and save it in full: fetch ticket|pr <reference> --item <item>, or fetch page <address> --item <item>; --research <name> saves into a research that has no item, and --check tries the read and saves nothing'

const USAGE = 'expected: fetch ticket|pr <reference> --item <item> [--connection <name>] [--repo <repo>], or fetch page <address> --item <item>, or --research <name> in place of --item to save into a research that has no item, or --check to try the read and save nothing'
const ONE_WORD = /^[^\s\p{Cc}]+$/u
const WORDS: Record<string, { word: string; label: string }> = { [TICKETS]: { word: 'ticket', label: 'Ticket' }, [PULL_REQUESTS]: { word: 'pr', label: 'Pull request' } }

export function run(args: string[], io: Io) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { item: { type: 'string' }, research: { type: 'string' }, repo: { type: 'string' }, connection: { type: 'string' }, check: { type: 'boolean' } },
  })
  const [typed, given] = positionals
  const places = [values.item !== undefined, values.research !== undefined, Boolean(values.check)].filter(Boolean)
  if (positionals.length > 2 || places.length !== 1) throw new UsageError(USAGE)
  if (typed === PAGE) return page(given, values, io)
  const kind = Object.hasOwn(FETCH_WORDS, typed ?? '') ? FETCH_WORDS[typed] : null
  const readsItsOwn = kind === TICKETS && values.item !== undefined
  if (!kind || (!given && !readsItsOwn)) throw new UsageError(USAGE)
  if ([given, values.repo].some(value => value !== undefined && !REFERENCE.test(value))) throw new UsageError('a reference and a repo are each one word that does not start with a dash')
  const { estate, item, sourcesRel } = placeOf(values, 'its ticket or pull request', io)
  const asked = { reference: given ?? ownTicket(estate, item), repo: values.repo }
  const connection = chosen(estate, kind, typed, asked, values.connection, io)
  const place = placeOfRead(estate, connection, asked, io)
  const { preset, reading } = readingOf(connection, kind, asked.reference, place)
  const printed = started(preset, reading, connection, place, io)
  const { day } = localDate(io.env)
  const laid = laidOut(preset, reading, printed, day) ?? asPrinted(connection, kind, asked, printed, day)
  if (!sourcesRel) return io.out(`ok: connection ${connection.name} read ${WORDS[kind].word} ${laid.id} (${formatBytes(Buffer.byteLength(printed))})`)
  kept(estate, sourcesRel, typed, safe(laid.id), laid, day, io)
}

function page(typed: string | undefined, values: Flags, io: Io) {
  if (!typed || values.connection !== undefined || values.repo !== undefined) throw new UsageError(USAGE)
  const { estate, sourcesRel } = placeOf(values, 'a page for it', io)
  const read = readPage(addressOf(typed), io)
  const { day } = localDate(io.env)
  const laid = laidPage(read, day)
  if (!sourcesRel) return io.out(`ok: page ${laid.id} read (${formatBytes(Buffer.byteLength(read.text))}, ${mediaOf(read.kind)})`)
  kept(estate, sourcesRel, PAGE, safe(laid.id).slice(0, PAGE_NAME_CHARS).replace(/-+$/, ''), laid, day, io)
}

function placeOf(values: Flags, what: string, io: Io) {
  const estate = requireEstate(io)
  const item = values.item === undefined ? null : findWorkItem(estate, values.item)
  if (values.item !== undefined && !item) throw new PluginError(`no work item "${values.item}"`)
  const research = values.research === undefined ? null : withNoItem(requireResearch(estate, values.research), what)
  const sourcesRel = item ? `${folderToSaveIn(estate, item)}/sources` : research && `${research.dirRel}/sources`
  return { estate, item, sourcesRel }
}

function kept(estate: Estate, sourcesRel: string, word: string, named: string, laid: Laid, day: string, io: Io) {
  const name = locked(estate.mapDir, () => {
    const sourcesAbs = makeFolder(estate.mapDir, sourcesRel)
    const numbered = `${nextSourceNumber(estate.mapDir, sourcesRel)}-${day}-${word}-${named}-full-text.md`
    writeWhole(join(sourcesAbs, numbered), laid.text)
    return numbered
  })
  io.out(laid.digest)
  io.out(`saved: ${sourcesRel}/${name} (${formatBytes(Buffer.byteLength(laid.text))})`)
}

function withNoItem(research: Research, what: string) {
  if (research.item) throw new PluginError(`research ${research.name} belongs to work item ${research.item}: ${what} is saved with --item ${research.item}`)
  return research
}

function ownTicket(estate: Estate, item: WorkItem | null) {
  if (!item) throw new UsageError(USAGE)
  const ticket = ticketOf(listed(estate.config.connections), item)
  if (!ticket) throw new PluginError(`${item.id} has no ticket; name the reference to read`)
  if (!REFERENCE.test(ticket)) throw new PluginError(`"${ticket}" cannot be put into a command: a reference is one word that does not start with a dash`)
  return ticket
}

function chosen(estate: Estate, kind: string, typed: string, { reference, repo }: Asked, named: string | undefined, io: Io) {
  const recorded = listed(estate.config.connections)
  if (named !== undefined) return theOneNamed([...recorded, ...estate.unasked], kind, named)
  const here = repo === undefined ? repoAt(estate, io.cwd)?.name : isRegistered(estate, repo) ? repo : repo.split('/').at(-1)
  const { one, candidates, claims } = chosenAmong({ recorded, unasked: estate.unasked, oldMap: estate.oldMap, here: here ?? null }, typed, reference)
  if (one) return one
  if (repo !== undefined && claims.length > 0) return claims[0]
  if (claims.length > 0) throw new PluginError(`more than one connection holds ${kind} that ${reference} could be: ${claims.map(claim => claim.name).join(', ')}; run this in the folder of the repo meant, or name one with --connection`)
  if (candidates.length === 0) throw new PluginError(`no connection holds ${kind}`)
  throw new PluginError(`more than one connection holds ${kind}: ${candidates.map(candidate => candidate.name).join(', ')}; name one with --connection`)
}

function theOneNamed(every: Connection[], kind: string, named: string) {
  const same = every.filter(candidate => candidate.name === named)
  const connection = same.find(candidate => candidate.entry.holds === kind) ?? same[0]
  if (!connection) throw new PluginError(`no connection "${named}"`)
  if (connection.entry.holds !== kind) throw new PluginError(`connection ${named} holds ${connection.entry.holds}, not ${kind}`)
  return connection
}

function placeOfRead(estate: Estate, connection: Connection, { reference, repo }: Asked, io: Io): Place {
  const asTyped = { repo, cwd: io.cwd }
  const numbers = kindOf(connection)?.inARepository
  if (!numbers) return asTyped
  const placed = (name: string) => placeOfRepo(estate, connection, numbers, estate.config.repos.find(registered => registered.name === name)!, io)
  if (repo !== undefined) return isRegistered(estate, repo) ? placed(repo) : asTyped
  const served = estate.oldMap ? [] : [...new Set(connection.entry.repos)]
  if (served.length === 0 || !numbers.isBare(reference)) return asTyped
  const here = repoAt(estate, io.cwd)?.name
  if (served.length === 1) return placed(served[0])
  if (here !== undefined && served.includes(here)) return placed(here)
  throw new PluginError(`connection ${connection.name} serves more than one repo (${served.join(', ')}), and ${reference} does not say which; run this in the folder of the one meant, name it with --repo, or give the reference as its link or ${numbers.form}`)
}

function isRegistered(estate: Estate, repo: string) {
  return estate.config.repos.some(({ name }) => name === repo)
}

function placeOfRepo(estate: Estate, connection: Connection, numbers: InARepository, repo: Repo, io: Io): Place {
  const known = typeof repo.remote === 'string' ? numbers.at(repo.remote, parametersOf(connection)) : null
  if (known !== null) return { repo: known, cwd: io.cwd }
  const folder = repoFolder(estate, repo)
  if (!folderAt(folder)) throw new PluginError(`repo ${repo.name} has no remote that connection ${connection.name} can read and no folder at ${folder}; give the reference as its link or ${numbers.form}`)
  return { repo: null, cwd: folder }
}

function readingOf(connection: Connection, kind: string, reference: string, { repo }: Place) {
  const preset = presetNamed(connection.entry.preset)
  const read = kindOf(connection)?.read
  if (!preset || !read) throw new PluginError(`connection ${connection.name} is not read by fetch: it has no preset that reads ${kind}.${instead(connection)}`)
  const id = referenceOf([connection], reference)?.id ?? reference
  if (!REFERENCE.test(id)) throw new PluginError(`connection ${connection.name} reads "${id}" out of "${reference}", which cannot be put into a command: an identifier is one word that does not start with a dash`)
  const reading = read({ reference, id, repo, entry: taken(connection) })
  const odd = reading.args.find(arg => !ONE_WORD.test(arg))
  if (odd !== undefined) throw new PluginError(`connection ${connection.name} gives the command "${odd}", which is not one word`)
  return { preset, reading }
}

function taken(connection: Connection) {
  const parameters = parametersOf(connection)
  for (const [parameter, value] of Object.entries(parameters)) {
    const odd = [value].flat().find(one => typeof one === 'string' && one.startsWith('-'))
    if (odd !== undefined) throw new PluginError(`connection ${connection.name} holds "${odd}" for ${parameter}, and a parameter that starts with a dash cannot be put into a command`)
  }
  return parameters
}

function instead({ entry }: Connection) {
  if (entry.server) return ` A session reads it through the server ${entry.server}.`
  if (entry.commands) return " A session reads it with the estate's own command."
  if (entry.route !== undefined) return ' A session reads it by the route written down.'
  return entry.how ? ` By hand: ${entry.how}` : ''
}

function started(preset: Preset, reading: Reading, connection: Connection, { cwd }: Place, io: Io) {
  const result = spawnSync(preset.program, reading.args, { cwd, env: asPinned(connection, io.env), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if ((result.error as NodeJS.ErrnoException | undefined)?.['code'] === 'ENOENT') {
    throw new PluginError(`connection ${connection.name} is not read by fetch here: ${whyNotStarted(preset, io.env)}.${instead(connection)}`)
  }
  if (result.error) throw new PluginError(`${preset.program} failed: ${result.error.message}`)
  if (result.status !== 0) throw new PluginError(`${preset.program} failed: ${howItFailed(result)}`)
  return result.stdout
}

function asPinned(connection: Connection, env: Env): Env {
  const held = pinnedToken(connection, env)
  if (held) return { ...env, [held.variable]: held.token }
  const pinned = pinnedAccount(connection, env)
  if (pinned && !pinned.runs) throw new PluginError(`connection ${notRunningAs(connection, pinned)}`)
  return env
}

function laidOut(preset: Preset, reading: Reading, printed: string, day: string): Laid | null {
  if (!reading.layout) return null
  try {
    return reading.layout(printed, day)
  } catch (error) {
    throw new PluginError(`${preset.program} failed: its answer could not be read (${(error as Error).message})`)
  }
}

function asPrinted(connection: Connection, kind: string, { reference }: Asked, printed: string, day: string): Laid {
  const id = referenceOf([connection], reference)?.id ?? reference
  const head = [`# ${WORDS[kind].label} ${id}`, [`Connection: ${connection.name}`, `Reference: ${reference}`, `Fetched: ${day}`].map(fact => `- ${fact}`).join('\n')]
  return { id, digest: `${WORDS[kind].word} ${id} read through ${connection.name}`, text: [...head, printed.replace(/\r\n/g, '\n').trimEnd()].join('\n\n').concat('\n') }
}

function safe(id: string) {
  return id.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'unnamed'
}
