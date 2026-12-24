import { readFileSync, statSync } from 'node:fs'
import { join, posix, relative, resolve as resolvePath, sep } from 'node:path'
import { PULL_REQUESTS, TICKETS, holding, isLink, listed, referenceOf, referencesIn, sameReference, writtenAsFar } from './connections.mts'
import { standardsFiles } from './estate.mts'
import { glossaryPath, glossaryTerms } from './glossary.mts'
import { fileAt, findWorkItem, hubPath, isDeep, listNodes, listWorkItems, readNode, workItemIds } from './nodes.mts'
import { findResearch, withoutResearches } from './research.mts'
import { firstHeading, formatBytes, parseFrontmatter, plural } from './text.mts'
import type { Connection, Reference } from './connections.mts'
import type { Estate } from './estate.mts'
import type { MapFile, Node, NodeRef, NodeText, WorkItem } from './nodes.mts'

export interface Pointer extends MapFile {
  why: string
}

export interface Counted {
  count: number
  bytes: number
  rel: string
  path: string
}

export type Route = 'item' | 'research' | 'pr' | 'link' | 'repo' | 'text' | 'id' | 'name' | 'term' | 'code'

export interface Resolution {
  by: Route
  key: string
  item: string | null
  name: string | null
  label: string
  pointers: Pointer[]
  more: number
  notes: Counted | null
  deep: Counted | null
  evidence: Counted | null
}

export interface Unanswered {
  text: string
  connection: string
  key: string
}

interface Profile {
  rel: string
  names: string[][]
  titled: Set<string>
  name: Set<string>
  heading: Set<string>
  prose: Map<string, number>
  all: Set<string>
}

interface Known {
  rel: string
  names: string[][]
  identifiers: string[]
  numbered: { kinds: string[][]; number: number } | null
}

interface Asked {
  word: string
  weight: number
}

interface Scored {
  rel: string
  score: number
  weighed: number
  named: boolean
  matched: string[]
}

const KIND_RANK = ['concepts', 'edges', 'areas', 'repos', 'standards', 'decisions', 'docs']
const STANDARDS_WHY = 'standards of the repo'
const RESEARCH_WHY: [file: string, why: string][] = [
  ['brief.md', 'brief: the questions and where the run looked'],
  ['log.md', 'log: one entry a round, and the facts that were superseded'],
  ['reading.md', "reading: one person's judgement of the facts"],
  ['set-aside.md', 'set-aside list: what was judged beside the point'],
]
const MIN_ID_LENGTH = 5
const MORE_MAX = 20
const LABEL_CHARS = 80
const COMMON_SHARE = 0.4
const COMMON_FLOOR = 2
const WHOLE_WEIGHT = 8
const MIN_SCORE = 14
const MIN_WEIGHED = 12
const MIN_WORDS = 2
const NAME_SCORE = 12
const HEADING_SCORE = 6
const BODY_CAP = 4
const WORD = /\p{L}{3,}/gu
const RUN = /[\p{L}\p{N}]+/gu
const MIN_PHRASE_RUNS = 2
const UNANSWERED_MAX = 3
const DIGITS_ALONE = /^\d+$/
const NUMBERED = /^(\d+)-/
const DATED = /^\d{4}-\d{2}-\d{2}/
const A_LETTER = /\p{L}/u
const BY_WORDS: Route[] = ['text', 'id', 'name', 'term', 'code']
const BY_NODE: Route[] = ['id', 'name', 'code']
const IN_BACKTICKS = /`([^`\n]+)`/g
const WIKI_LINK = /\[\[[^\]|\n]*(?:\|([^\]\n]*))?\]\]/g
const LINK_TARGET = /\]\([^)\n]*\)|^ {0,3}\[(?!\^)[^\]\n]+\]:.*$/gm
const ADDRESS_IN_TEXT = /\b(?:[a-z][a-z\d+.-]*:\/\/|www\.|[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}\/|[\p{L}\p{N}.-]+:\d+\/)[^\s|)\]>]*/giu
const LINE_NUMBER = /:\d+(?::\d+)?$/
const WEB_ADDRESS = /:\/\/|^(?:www\.|[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}\/|[\p{L}\p{N}.-]+:\d+\/)/iu
const PATH_SEPARATOR = /[\\/]/
const CODE_PART = /[_.\d]/
const CODE_MARK = /[_/\\\d]|\p{L}\.\p{L}|\p{Ll}\p{Lu}/u
const known = new WeakMap<Estate, Known[]>()
const profiles = new WeakMap<Estate, Profile[]>()
const HEADING_LINE = /^#{1,6}\s+.*$/gm
const STOP_WORDS = new Set(
  `about after all also and any are because been before but can could did does for from get had has have her here him his how into its
  just let like make may more most need new not now off one only other our out over please put say see she should some such than that the
  their them then there these they this those too two use very want was way were what when where which who why will with would you your`.split(/\s+/),
)

export function resolveQuery(estate: Estate, query: string, { max = estate.config.budgets.resolveMax, plainWords = true, weighed = false, itemWords = false, researches = false, numberedItems = false }: { max?: number; plainWords?: boolean; weighed?: boolean; itemWords?: boolean; researches?: boolean; numberedItems?: boolean } = {}): Resolution | null {
  const research = researches ? byResearch(estate, query) : null
  if (research) return research
  if (numberAlone(estate, query)) return numberedItems || A_LETTER.test(query) ? byWholeItemName(estate, query.trim(), max) : null
  const byText = (behindTheBest: boolean) => (...asked: [Estate, string, number]) => byFreeText(...asked, { weighed, behindTheBest })
  const routes = [byWorkItem, ...(plainWords ? [byItemNameOrTitle] : []), byLink, byRepoName, ...(plainWords ? [byText(false)] : []), ...(itemWords ? [byItemWords] : []), ...(plainWords ? [byIdentifier, byNodeName, byGlossaryTerm, byOneWordIdentifier, byCodeName, byText(true)] : [])]
  for (const route of routes) {
    const found = route(estate, query, max)
    if (found) return found
  }
  return null
}

export function undelivered(found: Resolution, told: string[]): Resolution[] {
  if (!BY_NODE.includes(found.by)) return told.includes(found.key) ? [] : [found]
  const pointers = found.pointers.filter(listed => !told.includes(nodeKey([listed])))
  return pointers.length > 0 ? [{ ...found, pointers }] : []
}

export function deliveredAs(found: Resolution) {
  return BY_NODE.includes(found.by) ? found.pointers.map(listed => nodeKey([listed])) : [found.key]
}

export function formatPointers(resolution: Resolution, { absolute = false }: { absolute?: boolean } = {}) {
  const shown = (place: Pointer | Counted) => (absolute ? place.path : place.rel)
  const lines = [`Context for ${resolution.label}:`]
  for (const pointer of resolution.pointers) lines.push(`- ${shown(pointer)} (${formatBytes(pointer.bytes)}) ${pointer.why}`)
  if (resolution.more > 0) lines.push(moreLine(resolution))
  if (resolution.notes) lines.push(`Other notes of this item: ${counted(resolution.notes)} under ${shown(resolution.notes)}.`)
  if (resolution.deep) lines.push(`Deep tier: ${counted(resolution.deep)} under ${shown(resolution.deep)}, not listed one by one.`)
  if (resolution.evidence) lines.push(`Evidence: ${counted(resolution.evidence)} under ${shown(resolution.evidence)}, not listed one by one.`)
  return lines.join('\n')
}

export function isReferenceKey(key: string) {
  return key.startsWith('reference:')
}

export function unansweredIn(estate: Estate, query: string, told: string[] = []): Unanswered[] {
  const tickets = holding(listed(estate.config.connections), TICKETS)
  if (tickets.length === 0) return []
  const answering = answerer(estate, tickets, workItemIds(estate).map(id => id.toLowerCase()))
  const found = referencesIn(tickets, query)
    .filter(reference => !DIGITS_ALONE.test(reference.text) && answering(reference) === null)
    .map(({ text, connection, id }) => ({ text, connection: connection.name, key: `reference:${connection.name}:${id.toLowerCase()}` }))
  return found.filter((one, index) => !told.includes(one.key) && found.findIndex(other => other.key === one.key) === index).slice(0, UNANSWERED_MAX)
}

export function formatUnanswered({ text, connection }: Unanswered) {
  return `${text} reads as a ticket of connection ${connection}. No work item answers to it.`
}

export function pointedTo(estate: Estate, entry: NodeRef) {
  const { linked, named } = behind(estate, readNode(estate, entry))
  return [...linked, ...named]
}

function resolution({ by, key, item = null, name = null, label, pointers, more, notes = null, deep = null, evidence = null }: Pick<Resolution, 'by' | 'key' | 'label' | 'pointers' | 'more'> & Partial<Resolution>): Resolution {
  return { by, key, item, name, label, pointers, more, notes, deep, evidence }
}

function numberAlone(estate: Estate, query: string) {
  const runs = countedRuns(query)
  if (runs.length !== 1 || !DIGITS_ALONE.test(runs[0])) return false
  if (listWorkItems(estate).some(item => item.ticket && wholeWord(item.ticket).test(query))) return false
  return referencesIn([...listed(estate.config.connections), ...holding(estate.unasked, PULL_REQUESTS)], query).length === 0
}

function byWholeItemName(estate: Estate, query: string, max: number) {
  const item = findWorkItem(estate, query)
  return item && itemResolution(estate, item, 'item', max)
}

function byWorkItem(estate: Estate, query: string, max: number) {
  const item = itemNamedIn(estate, query)
  return item && itemResolution(estate, item, 'item', max)
}

function byResearch(estate: Estate, query: string) {
  const research = findResearch(estate, query.trim())
  if (!research || isAnItemsNameOrTicket(estate, query.trim())) return null
  const held = (file: string) => research.files.filter(found => found.rel === `${research.dirRel}/${file}`)
  const pointers = [
    pointer(estate, research.sheet.rel, 'fact sheet: the facts that stand, each with its sources'),
    ...research.pages.map(file => pointer(estate, file.rel, 'facts of the research, a page by subject')),
    ...RESEARCH_WHY.flatMap(([file, why]) => held(file).map(found => pointer(estate, found.rel, why))),
  ]
  const deep = research.sources.length === 0 ? null : savedIn(estate, research.sources)
  return resolution({ by: 'research', key: `research:${research.name}`, name: research.name, label: `research ${research.name}`, pointers, more: 0, deep })
}

function isAnItemsNameOrTicket(estate: Estate, asked: string) {
  if (findWorkItem(estate, asked)?.entry) return true
  const tickets = holding(listed(estate.config.connections), TICKETS)
  const reference = referenceOf(tickets, asked)
  if (reference && answerer(estate, tickets, [])(reference) !== null) return true
  return listWorkItems(estate).some(item => item.entry && item.ticket?.trim().toLowerCase() === asked.toLowerCase())
}

function byItemNameOrTitle(estate: Estate, query: string, max: number) {
  const asked = runsOf(query)
  const [first, ...others] = listWorkItems(estate)
    .filter(item => item.entry)
    .flatMap(item => [item.id, item.title, ...(item.ticket ? [item.ticket] : [])].map(runsOf).map(phrase => ({ item, at: startOf(asked, phrase), length: phrase.length })))
    .filter(found => found.at >= 0)
    .sort((a, b) => a.at - b.at || b.length - a.length)
  if (!first || others.some(other => other.at === first.at && other.length === first.length && other.item.id !== first.item.id)) return null
  return itemResolution(estate, first.item, 'item', max)
}

function startOf(asked: string[], phrase: string[]) {
  if (phrase.length < MIN_PHRASE_RUNS) return phrase.length > 0 && asked.join(' ') === phrase.join(' ') ? 0 : -1
  return asked.findIndex((_, at) => phrase.every((run, offset) => asked[at + offset] === run))
}

function runsOf(text: string): string[] {
  return text.toLowerCase().match(RUN) ?? []
}

function byLink(estate: Estate, query: string, max: number) {
  const connections = [...listed(estate.config.connections), ...holding(estate.unasked, PULL_REQUESTS)]
  const links = referencesIn(connections, query).filter(isLink)
  if (links.length === 0) return null
  const items = listWorkItems(estate).filter(candidate => candidate.entry)
  const read = new Map<string, string>()
  const textOf = (path: string) => read.get(path) ?? read.set(path, readFileSync(path, 'utf8')).get(path)!
  for (const { text, repo, connection } of links) {
    const by = connection.entry.holds === PULL_REQUESTS ? 'pr' : 'link'
    const item = items.find(candidate => mentions(candidate, text, textOf))
    const found = item ? itemResolution(estate, item, by, max) : repo ? repoResolution(estate, repo, by, max) : null
    if (found) return found
  }
  return null
}

function mentions(item: WorkItem, url: string, textOf: (path: string) => string) {
  const exact = new RegExp(`${escapeRegExp(url)}(?!\\d)`)
  return [...(item.entry ? [item.entry] : []), ...item.files].some(file => textOf(file.path).includes(url) && exact.test(textOf(file.path)))
}

function byRepoName(estate: Estate, query: string, max: number) {
  const named = estate.config.repos
    .map(repo => ({ name: repo.name, at: query.search(wholeWord(repo.name)) }))
    .filter(found => found.at >= 0)
    .sort((a, b) => a.at - b.at)
  for (const { name } of named) {
    const found = repoResolution(estate, name, 'repo', max)
    if (found) return found
  }
  return null
}

function byFreeText(estate: Estate, query: string, max: number, { weighed, behindTheBest }: { weighed: boolean; behindTheBest: boolean }) {
  const scored = scoredNotes(estate, query, weighed && !isAWholeName(estate, query))
  const passing = scored.filter(confident).map(found => pointer(estate, found.rel, `matches: ${found.matched.join(', ')}`))
  if (passing.length === 0 || (!behindTheBest && !confident(scored[0]))) return null
  const pointers = passing.slice(0, max)
  return resolution({ by: 'text', key: `text:${pointers.map(found => found.rel).join(',')}`, label: `"${brief(query)}"`, pointers, more: passing.length - pointers.length })
}

function isAWholeName(estate: Estate, query: string) {
  const asked = countedRuns(query).join(' ')
  return profiled(estate).some(note => note.names.some(name => name.join(' ') === asked))
}

function scoredNotes(estate: Estate, query: string, weighed: boolean) {
  const words = countedWords(query)
  if (words.length < MIN_WORDS) return []
  const notes = profiled(estate)
  const asked = words
    .map(word => ({ word, carrying: notes.filter(note => note.all.has(word)).length }))
    .filter(({ carrying }) => !isCommon(carrying, notes.length))
    .map(({ word, carrying }) => ({ word, weight: weighed ? weightOf(carrying, notes.length) : 1 }))
  return notes.map(note => scoreNote(note, asked)).sort((a, b) => b.weighed - a.weighed)
}

function profiled(estate: Estate) {
  const held = profiles.get(estate)
  if (held) return held
  const notes = withoutResearches(estate, listNodes(estate))
    .filter(node => !node.rel.startsWith('log/'))
    .map(profile)
  profiles.set(estate, notes)
  return notes
}

function byItemWords(estate: Estate, query: string, max: number) {
  const asked = countedWords(query)
  if (asked.length < MIN_WORDS) return null
  const holding = listWorkItems(estate).filter(item => item.entry && asked.every(word => wordsOf(`${item.id} ${item.title}`).includes(word)))
  return holding.length === 1 ? itemResolution(estate, holding[0], 'item', max) : null
}

function byIdentifier(estate: Estate, query: string, max: number) {
  if (countedRuns(query).length === 0) return null
  const asked = runsOf(query)
  return nodesFound('id', query, knownBy(estate, written => startOf(asked, written) >= 0, node => numberedIn(node, asked)), max)
}

function byOneWordIdentifier(estate: Estate, query: string, max: number) {
  const counted = countedRuns(query)
  if (counted.length !== 1) return null
  return nodesFound('id', query, knownBy(estate, written => written.join(' ') === counted[0]), max)
}

function knownBy(estate: Estate, matches: (written: string[]) => boolean, numbered: (node: Known) => string | null = () => null) {
  return knownNodes(estate).flatMap(node => {
    const identifier = node.identifiers.find(written => matches(runsOf(written))) ?? numbered(node)
    return identifier ? [pointer(estate, node.rel, `known as: ${identifier}`)] : []
  })
}

function numberedIn({ numbered }: Known, asked: string[]) {
  const kind = numbered?.kinds.find(runs => asked.some((_, at) => runs.every((run, offset) => asked[at + offset] === run) && isNumber(asked[at + runs.length], numbered.number)))
  return kind && numbered ? `${kind.join(' ')} ${numbered.number}` : null
}

function isNumber(run: string | undefined, number: number) {
  return run !== undefined && DIGITS_ALONE.test(run) && Number(run) === number
}

function byNodeName(estate: Estate, query: string, max: number) {
  const asked = countedRuns(query)
  if (asked.length === 0) return null
  const named = knownNodes(estate).filter(node => node.names.some(name => name.join(' ') === asked.join(' ')))
  return nodesFound(
    'name',
    query,
    named.map(node => pointer(estate, node.rel, `named: ${asked.join(' ')}`)),
    max,
  )
}

function byGlossaryTerm(estate: Estate, query: string) {
  const asked = countedRuns(query).join(' ')
  const found = asked ? glossaryTerms(estate).find(({ term }) => countedRuns(term).join(' ') === asked) : undefined
  if (!found) return null
  const rel = relative(estate.mapDir, glossaryPath(estate)).split(sep).join('/')
  return resolution({ by: 'term', key: `term:${found.term}`, label: `"${brief(query)}"`, pointers: [pointer(estate, rel, `defines: ${found.term}, line ${found.line}`)], more: 0 })
}

function byCodeName(estate: Estate, query: string, max: number) {
  const names = codeNamesIn(query)
  if (names.length === 0) return null
  const notes = routedNodes(estate).flatMap(mentionable)
  const said = names
    .map(name => ({ name, times: notes.map(note => timesNamed(note.text, name)) }))
    .filter(({ times }) => !isCommon(times.filter(Boolean).length, notes.length))
  const found = notes
    .map((note, at) => ({ rel: note.rel, names: said.filter(({ times }) => times[at] > 0).map(({ name }) => name), times: said.reduce((sum, { times }) => sum + times[at], 0) }))
    .filter(note => note.times > 0)
  const times = new Map(found.map(note => [note.rel, note.times]))
  return nodesFound(
    'code',
    query,
    found.map(note => pointer(estate, note.rel, `mentions: ${note.names.join(', ')}`)),
    max,
    (a, b) => times.get(b.rel)! - times.get(a.rel)! || rank(a.rel) - rank(b.rel),
  )
}

function codeNamesIn(query: string) {
  const quoted = [...query.matchAll(IN_BACKTICKS)].map(match => match[1].trim()).filter(span => CODE_MARK.test(span))
  const words = query.replace(IN_BACKTICKS, ' ').split(/\s+/).map(trimmed).filter(isCodeName)
  const names = [...quoted, ...words].map(name => name.replace(LINE_NUMBER, '')).filter(name => /\p{L}/u.test(name) && !WEB_ADDRESS.test(name)).flatMap(searchedAs)
  return names.filter((name, at) => names.findIndex(other => other.toLowerCase() === name.toLowerCase()) === at)
}

function trimmed(word: string) {
  return word.replace(/^[^\p{L}\p{N}_./\\~]+/u, '').replace(/[^\p{L}\p{N}_]+$/u, '').replace(/['’]s$/u, '')
}

function isCodeName(word: string) {
  if (word.includes('_')) return true
  const parts = partsOf(word)
  return parts.length >= 3 || (parts.length === 2 && parts.some(part => CODE_PART.test(part)))
}

function searchedAs(name: string) {
  const parts = partsOf(name)
  return parts.length < 2 ? [name] : [name, ...parts.filter(part => part.includes('_'))]
}

function partsOf(name: string) {
  return name.split(PATH_SEPARATOR).filter(Boolean)
}

function mentionable(node: Node) {
  try {
    const text = readFileSync(node.path, 'utf8').replace(WIKI_LINK, (_: string, shown?: string) => ` ${shown ?? ''} `)
    return [{ rel: node.rel, text: text.replace(LINK_TARGET, ' ').replace(ADDRESS_IN_TEXT, ' ') }]
  } catch {
    return []
  }
}

function timesNamed(text: string, name: string) {
  return text.match(new RegExp(wholeWord(name).source, 'gi'))?.length ?? 0
}

function nodesFound(by: Route, query: string, found: Pointer[], max: number, order = (a: Pointer, b: Pointer) => rank(a.rel) - rank(b.rel)) {
  if (found.length === 0) return null
  const pointers = found.sort(order).slice(0, max)
  return resolution({ by, key: nodeKey(pointers), label: `"${brief(query)}"`, pointers, more: found.length - pointers.length })
}

function nodeKey(pointers: Pointer[]) {
  return `node:${pointers.map(listed => listed.rel).join(',')}`
}

function knownNodes(estate: Estate) {
  const held = known.get(estate)
  if (held) return held
  const nodes = routedNodes(estate).flatMap(knownAs)
  known.set(estate, nodes)
  return nodes
}

function routedNodes(estate: Estate) {
  const inWork = `${estate.config.workDir}/`
  return withoutResearches(estate, listNodes(estate)).filter(node => !node.rel.startsWith('log/') && !node.rel.startsWith(inWork))
}

function knownAs(node: Node): Known[] {
  try {
    const { data, body } = parseFrontmatter(readFileSync(node.path, 'utf8'))
    const written = [data.id ?? '', ...(data.aliases ?? '').split(',')].map(one => one.trim().replace(/^[\[\s"']+|[\]\s"']+$/g, ''))
    const numbered = numberOf(node)
    return [{ rel: node.rel, names: namesOf(node, data.title, body), identifiers: written.filter(one => runsOf(one).some(run => !DIGITS_ALONE.test(run))), numbered }]
  } catch {
    return []
  }
}

function namesOf(node: Node, title: string | undefined, body: string) {
  const names = [posix.basename(node.id), title ?? firstHeading(body) ?? ''].map(countedRuns)
  return numberOf(node) ? [...names, ...names.map(withoutNumber)] : names
}

function withoutNumber(runs: string[]) {
  return DIGITS_ALONE.test(runs[0] ?? '') ? runs.slice(1) : runs
}

function numberOf(node: Node) {
  const name = posix.basename(node.rel)
  const number = DATED.test(name) ? null : NUMBERED.exec(name)
  const kind = runsOf(node.kind)
  const last = kind.at(-1)
  if (!number || last === undefined) return null
  return { kinds: [kind, [...kind.slice(0, -1), last.replace(/s$/, '')]], number: Number(number[1]) }
}

function countedRuns(text: string) {
  return runsOf(text).filter(run => /\d/.test(run) || (run.length > 2 && !STOP_WORDS.has(run)))
}

function countedWords(query: string) {
  return [...new Set(wordsOf(query))].filter(word => !STOP_WORDS.has(word))
}

function isCommon(carrying: number, total: number) {
  return carrying > COMMON_FLOOR && carrying > total * COMMON_SHARE
}

function weightOf(carrying: number, total: number) {
  return carrying <= WHOLE_WEIGHT ? 1 : Math.log((total * COMMON_SHARE) / carrying) / Math.log((total * COMMON_SHARE) / WHOLE_WEIGHT)
}

function profile(node: Node): Profile {
  const { data, body } = parseFrontmatter(readFileSync(node.path, 'utf8'))
  const name = new Set(wordsOf(posix.basename(node.id)))
  const heading = new Set(wordsOf((body.match(HEADING_LINE) ?? []).join(' ')))
  const prose = new Map<string, number>()
  for (const word of wordsOf(body.replace(HEADING_LINE, ''))) prose.set(word, (prose.get(word) ?? 0) + 1)
  return { rel: node.rel, names: namesOf(node, data.title, body), titled: new Set([...name, ...wordsOf(data.title ?? '')]), name, heading, prose, all: new Set([...name, ...heading, ...prose.keys()]) }
}

function scoreNote(note: Profile, asked: Asked[]): Scored {
  const matched = asked
    .map(({ word, weight }) => ({ word, weight, named: note.titled.has(word) || note.heading.has(word), score: (note.name.has(word) ? NAME_SCORE : 0) + (note.heading.has(word) ? HEADING_SCORE : 0) + Math.min(BODY_CAP, note.prose.get(word) ?? 0) }))
    .filter(({ score }) => score > 0)
  return {
    rel: note.rel,
    score: matched.reduce((sum, { score }) => sum + score, 0),
    weighed: matched.reduce((sum, { score, weight }) => sum + score * weight, 0),
    named: matched.some(({ named }) => named),
    matched: matched.map(({ word }) => word),
  }
}

function confident(found: Scored) {
  return found.score >= MIN_SCORE && found.weighed >= MIN_WEIGHED && found.matched.length >= MIN_WORDS && found.named
}

function wordsOf(text: string): string[] {
  return text.toLowerCase().match(WORD) ?? []
}

function brief(query: string) {
  const line = query.replace(/\s+/g, ' ').trim()
  return line.length <= LABEL_CHARS ? line : `${line.slice(0, LABEL_CHARS - 3)}...`
}

function itemNamedIn(estate: Estate, query: string) {
  for (const name of namesIn(estate, query)) {
    const item = findWorkItem(estate, name)
    if (item?.entry) return item
  }
  return null
}

function namesIn(estate: Estate, query: string) {
  const ids = workItemIds(estate).map(id => id.toLowerCase())
  const tickets = holding(listed(estate.config.connections), TICKETS)
  const answering = answerer(estate, tickets, ids)
  const keys = referencesIn(tickets, query)
    .map(reference => ({ name: answering(reference), at: reference.at }))
    .filter((found): found is { name: string; at: number } => found.name !== null)
  const plain = ids
    .filter(id => id.length >= MIN_ID_LENGTH)
    .map(id => ({ name: id, at: query.search(wholeWord(id)) }))
    .filter(found => found.at >= 0)
  const whole = ids.filter(id => id === query.trim().toLowerCase())
  return [...new Set([...whole, ...[...keys, ...plain].sort((a, b) => a.at - b.at).map(found => found.name)])]
}

function answerer(estate: Estate, tickets: Connection[], ids: string[]) {
  let own: { id: string; reference: Reference }[] | null = null
  return (reference: Reference) => {
    const written = reference.text.toLowerCase()
    if (ids.includes(written)) return written
    own ??= listWorkItems(estate)
      .filter(item => item.entry)
      .flatMap(item => {
        const ticket = referenceOf(tickets, item.ticket ?? item.id)
        return ticket ? [{ id: item.id.toLowerCase(), reference: ticket }] : []
      })
    const answers = own.filter(item => sameReference(item.reference, reference))
    return (answers.find(item => writtenAsFar(item.reference, reference)) ?? answers[0])?.id ?? null
  }
}

function itemResolution(estate: Estate, item: WorkItem, by: Route, max: number) {
  if (!item.entry) return null
  const entry = readNode(estate, item.entry)
  const specRel = `${item.dirRel}/SPEC.md`
  const designRel = `${item.dirRel}/DESIGN.md`
  const olderRel = item.older && entry.links.includes(item.older.rel) ? item.older.rel : null
  const has = (rel: string) => item.files.some(file => file.rel === rel)
  const lead = [
    pointer(estate, entry.rel, item.entry.kind === 'state' ? 'state file: where the work stands and what is next' : 'entry note of the work item'),
    ...(has(specRel) ? [pointer(estate, specRel, 'spec of the work item')] : []),
    ...(has(designRel) ? [pointer(estate, designRel, 'design of the work item')] : []),
    ...(olderRel ? [pointer(estate, olderRel, 'older entry file of the work item')] : []),
  ]
  const { linked, named } = behind(estate, entry)
  const standards = standardsOf(estate, [...linked, ...named])
  const beyondLead = linked.filter(rel => rel !== specRel && rel !== designRel && rel !== olderRel && !standards.includes(rel))
  const rest = [...beyondLead.map(rel => pointer(estate, rel, 'linked from the work item')), ...named.map(rel => pointer(estate, rel, 'named in the work item'))]
  const listed = capped(lead, rest, max)
  const pointers = withStandards(estate, listed.pointers)
  const shown = new Set(pointers.map(found => found.rel))
  return resolution({
    by,
    key: `item:${item.id}`,
    item: item.id,
    name: item.id,
    label: `work item ${item.id}`,
    pointers,
    more: listed.more + linked.filter(rel => standards.includes(rel) && !shown.has(rel)).length,
    notes: otherNotes(estate, item, listed.pointers),
    deep: deepTier(estate, item),
    evidence: evidenceOf(estate, item),
  })
}

function behind(estate: Estate, entry: NodeText) {
  const linked = linkedFrom(estate, entry)
  return { linked, named: namedRepoNotes(estate, entry.text).filter(rel => rel !== entry.rel && !linked.includes(rel)) }
}

function otherNotes(estate: Estate, item: WorkItem, pointers: Pointer[]): Counted | null {
  const listed = new Set(pointers.map(found => found.rel))
  const unlisted = item.files.filter(file => !listed.has(file.rel))
  if (unlisted.length === 0) return null
  return { count: unlisted.length, bytes: unlisted.reduce((sum, file) => sum + file.bytes, 0), rel: item.dirRel, path: join(estate.mapDir, item.dirRel) }
}

function repoResolution(estate: Estate, name: string, by: Route, max: number) {
  const rel = `repos/${name}.md`
  if (!fileAt(join(estate.mapDir, rel))) return null
  const note = readNode(estate, { id: rel.slice(0, -3), rel, path: join(estate.mapDir, rel) })
  const standards = standardsNote(estate, name)
  const first = [pointer(estate, rel, 'repo note'), ...(standards ? [pointer(estate, standards, STANDARDS_WHY)] : [])]
  const rest = linkedFrom(estate, note)
    .filter(linked => linked !== standards)
    .map(linked => pointer(estate, linked, 'linked from the repo note'))
  return resolution({ by, key: `repo:${name}`, name, label: `repo ${name}`, ...capped(first, rest, max) })
}

function standardsOf(estate: Estate, rels: string[]) {
  return rels.flatMap(rel => {
    const repo = estate.config.repos.find(candidate => rel === `repos/${candidate.name}.md`)
    const note = repo && standardsNote(estate, repo.name)
    return note ? [note] : []
  })
}

function withStandards(estate: Estate, pointers: Pointer[]) {
  const given = new Set<string>()
  return pointers.flatMap(listed => {
    const [note] = standardsOf(estate, [listed.rel])
    if (!note || given.has(note)) return [listed]
    given.add(note)
    return [listed, pointer(estate, note, STANDARDS_WHY)]
  })
}

function standardsNote(estate: Estate, name: string) {
  const repo = estate.config.repos.find(candidate => candidate.name === name)
  const note = repo && standardsFiles(estate, repo).find(file => file.note)
  return note && relative(estate.mapDir, note.path).split(sep).join('/')
}

function linkedFrom(estate: Estate, node: NodeText) {
  const hub = relative(estate.mapDir, hubPath(estate)).split(sep).join('/')
  return [...new Set(node.links)]
    .filter(rel => rel !== node.rel && rel !== hub && insideEstate(estate, rel) && !rel.startsWith('log/') && !isDeep(estate.config, rel))
    .sort((a, b) => rank(a) - rank(b))
}

function insideEstate({ estateRoot, mapDir }: Estate, rel: string) {
  const path = resolvePath(mapDir, rel)
  return path === estateRoot || path.startsWith(estateRoot + sep)
}

function rank(rel: string) {
  const kind = KIND_RANK.indexOf(rel.split('/')[0])
  return kind >= 0 ? kind : KIND_RANK.length
}

function namedRepoNotes(estate: Estate, text: string) {
  return estate.config.repos
    .filter(repo => wholeWord(repo.name).test(text))
    .map(repo => `repos/${repo.name}.md`)
    .filter(rel => fileAt(join(estate.mapDir, rel)))
}

function wholeWord(word: string) {
  return new RegExp(`(?<![\\w-])${escapeRegExp(word)}(?![\\w-])`, 'i')
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function capped(lead: Pointer[], rest: Pointer[], max: number) {
  return { pointers: [...lead, ...rest.slice(0, max)], more: Math.max(0, rest.length - max) }
}

function pointer(estate: Estate, rel: string, why: string): Pointer {
  const path = join(estate.mapDir, rel)
  return { rel, path, bytes: statSync(path).size, why }
}

function deepTier(estate: Estate, item: WorkItem): Counted | null {
  return item.deep.count === 0 ? null : savedIn(estate, item.deep.files)
}

function savedIn(estate: Estate, files: MapFile[]): Counted {
  const rel = commonDir(files.map(file => posix.dirname(file.rel)))
  return { count: files.length, bytes: files.reduce((sum, file) => sum + file.bytes, 0), rel, path: join(estate.mapDir, rel) }
}

function evidenceOf(estate: Estate, item: WorkItem): Counted | null {
  const { count, bytes, rel } = item.evidence
  return count > 0 ? { count, bytes, rel, path: join(estate.mapDir, rel) } : null
}

function commonDir(dirs: string[]) {
  const shared = dirs[0].split('/')
  for (const dir of dirs.slice(1)) {
    const parts = dir.split('/')
    let same = 0
    while (same < shared.length && shared[same] === parts[same]) same += 1
    shared.length = same
  }
  return shared.join('/')
}

function moreLine(resolution: Resolution) {
  const { by, name, more, pointers } = resolution
  const one = more === 1
  const byWords = BY_WORDS.includes(by)
  const kind = byWords ? 'matching' : 'linked'
  const rerun = byWords ? 'a higher --max' : `context-central resolve ${name} --max ${Math.max(MORE_MAX, pointers.length + more)}`
  return `${one ? `1 more ${kind} note is` : `${more} more ${kind} notes are`} not listed; ${rerun} lists ${one ? 'it' : 'them'}.`
}

function counted(group: Counted) {
  return `${plural(group.count, 'file')} (${formatBytes(group.bytes)})`
}
