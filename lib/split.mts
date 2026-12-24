import { isUtf8 } from 'node:buffer'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { PluginError, UsageError } from './errors.mts'
import { locked, writeTogether } from './lock.mts'
import { parseLinks } from './nodes.mts'
import { LOG_FILE, endUnder, pageNamed, readResearch, relOf, requireResearch } from './research.mts'
import { pageTemplate } from './templates.mts'
import { endingOf, fenced, joined } from './text.mts'
import type { Estate } from './estate.mts'
import type { Research, Unread } from './research.mts'

export interface Span {
  from: number
  to: number
}

export interface Split {
  page: string
  moved: Span[]
  count: number
  passedOver: Span[]
  sheet: { bytes: number; pages: number }
}

interface Written {
  rel: string
  ending: string
  lines: string[]
  bare: string[]
}

interface Listing {
  at: number
  line: string
  replaces: boolean
}

const A_FACT_OR_A_RANGE = /^F(\d{1,15})(?:-F(\d{1,15}))?$/
const FACTS = /^## Facts\s*$/
const A_PART = /^#{1,2}\s/
const A_LIST_LINE = /^[-*+] /
const OPENS_A_PART_OR_A_POINT = /^(?:#{1,6}|[-*+])[ \t]/
const SOME_FACTS = String.raw`F\d+(?: to F\d+)?`
const LISTED = new RegExp(String.raw`^(- \[[^\]]*\]\([^()\s]*\): )${SOME_FACTS}(?:(?:, | and )${SOME_FACTS})*(, (?!(?:and )?F\d)\S.*)$`)
const NOT_MOVED = 'so nothing was moved'

export function askedFacts(words: string[]): Span[] {
  return words.map(word => {
    const [, from, to = from] = A_FACT_OR_A_RANGE.exec(word) ?? []
    if (from === undefined || Number(to) < Number(from)) throw new UsageError(`"${word}" is no fact: expected a number, F7, or a range that runs upwards, F7-F12`)
    return { from: Number(from), to: Number(to) }
  })
}

export function numbered(spans: Span[]) {
  return joined(spans.flatMap(({ from, to }) => (to - from > 1 ? [`F${from} to F${to}`] : from === to ? [`F${from}`] : [`F${from}`, `F${to}`])))
}

export function splitFacts(estate: Estate, name: string, subject: string, asked: Span[]): Split {
  const file = pageNamed(subject)
  return locked(estate.mapDir, () => {
    const research = requireResearch(estate, name)
    try {
      return move(estate, research, file, subject, asked)
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException
      if (error instanceof PluginError || !code) throw error
      throw new PluginError(`${research.dirRel} could not be read or written (${code}), ${NOT_MOVED}`)
    }
  })
}

function move(estate: Estate, research: Research, file: string, subject: string, asked: Span[]): Split {
  const { dirRel, title, pages } = research
  const rel = `${dirRel}/${file}`
  const path = join(estate.mapDir, dirRel, file)
  const isThere = pages.some(page => page.rel === rel)
  const sheet = written(research.sheet.rel, textOf(research.sheet.rel, research.sheet.path))
  const page = written(rel, isThere ? textOf(rel, path) : pageTemplate(title, inWords(subject)).replaceAll('\n', sheet.ending))
  const { stands, superseded, unread } = readResearch(research)
  const every: Unread[] = [...stands, ...superseded, ...unread]
  const onSheet = every.filter(fact => fact.rel === sheet.rel)
  const onPage = every.filter(fact => fact.rel === rel)
  const going = onSheet.filter(fact => asked.some(span => covers(span, fact.number))).sort((a, b) => a.line - b.line)

  refuseMissing(sheet.rel, asked, every)
  const broken = unread.find(line => going.includes(line))
  if (broken) throw new PluginError(`${sheet.rel} has a line that opens as F${broken.number} and does not read as a fact (line ${broken.line}), ${NOT_MOVED}`)
  refuseTwice(dirRel, going, every)
  const moved = going.map(({ line, number }) => ({ number, from: line - 1, to: endUnder(sheet.bare, line - 1) }))
  const open = moved.find(({ from, to }) => endsInAFence(sheet.bare.slice(from, to)))
  if (open) throw new PluginError(`${sheet.rel} has a code fence under F${open.number} that is not closed under it, ${NOT_MOVED}`)
  for (const { to } of moved) refuseRunOn(sheet, to)
  const listing = listingOf(sheet, onSheet, rel, numbered(runsOf([...onPage, ...going].map(fact => fact.number))), subject)
  if (!isThere) refuseTaken(rel, path)
  const at = onPage.length === 0 ? page.lines.length : endUnder(page.bare, Math.max(...onPage.map(fact => fact.line)) - 1)
  if (endsInAFence(page.bare.slice(0, at))) throw new PluginError(`${rel} has a code fence that is not closed above where the facts would go, ${NOT_MOVED}`)
  refuseRunOn(page, at)

  const facts = moved.flatMap(({ from, to }) => sheet.lines.slice(from, to))
  const left = withListing(sheet, moved, listing)
  writeTogether([
    { path, text: withFacts(page, at, facts, onPage.length === 0) },
    { path: research.sheet.path, text: left },
  ])
  const numbers = going.map(fact => fact.number)
  return { page: rel, moved: runsOf(numbers), count: going.length, passedOver: without(asked, numbers), sheet: { bytes: Buffer.byteLength(left), pages: pages.length + (isThere ? 0 : 1) } }
}

function refuseMissing(sheetRel: string, asked: Span[], every: Unread[]) {
  const missing = asked.filter(span => !every.some(fact => fact.rel === sheetRel && covers(span, fact.number)))
  if (missing.length === 0) return
  const elsewhere = every.filter(fact => missing.some(span => covers(span, fact.number)))
  const places = [...new Set(elsewhere.map(fact => fact.rel))].map(rel => {
    const file = posix.basename(rel)
    return { spans: runsOf(elsewhere.filter(fact => fact.rel === rel).map(fact => fact.number)), where: file === LOG_FILE ? `in ${file}` : `on ${file}` }
  })
  const nowhere = without(missing, elsewhere.map(fact => fact.number))
  const said = [...places, ...(nowhere.length > 0 ? [{ spans: nowhere, where: 'nowhere in this research' }] : [])].map(({ spans, where }) => `${numbered(spans)} ${spans.length === 1 && spans[0].from === spans[0].to ? 'is' : 'are'} ${where}`)
  throw new PluginError(`${sheetRel} does not hold ${numbered(merged(missing))}, ${NOT_MOVED}: ${joined(said)}`)
}

function refuseTwice(dirRel: string, going: Unread[], every: Unread[]) {
  for (const { number } of going) {
    const places = every.filter(fact => fact.number === number).map(({ rel, line }) => `${posix.relative(dirRel, rel)}:${line}`)
    if (places.length > 1) throw new PluginError(`${dirRel} uses F${number} more than once (${joined(places)}), ${NOT_MOVED}`)
  }
}

function listingOf(sheet: Written, onSheet: Unread[], rel: string, numbers: string, subject: string): Listing {
  const { bare } = sheet
  const file = posix.basename(rel)
  const inAFence = fenced(bare)
  const heading = bare.findIndex((line, index) => !inAFence[index] && FACTS.test(line))
  if (heading === -1) throw new PluginError(`${sheet.rel} has no "## Facts" heading to list a page under, ${NOT_MOVED}`)
  const below = bare.findIndex((line, index) => index > heading && !inAFence[index] && A_PART.test(line))
  const inAFact = (index: number) => onSheet.some(({ line }) => line - 1 <= index && index < endUnder(bare, line - 1))
  const part = bare.flatMap((line, index) => (index > heading && (below === -1 || index < below) && !inAFence[index] && !inAFact(index) ? [{ line, index }] : []))
  const forPage = part.filter(({ line }) => parseLinks(LISTED.exec(line)?.[1] ?? line).some(link => relOf(sheet.rel, link) === rel))
  const howItReads = `it has to read - [${file}](${file}): F1 to F5 and F8, on ${inWords(subject)}`
  if (forPage.length > 1) throw new PluginError(`${sheet.rel} has more than one line for ${file} (${joined(forPage.map(({ index }) => String(index + 1)))}), ${NOT_MOVED}: it has to have one, and ${howItReads}`)
  const [held] = forPage
  if (held) {
    const [, link, words] = LISTED.exec(held.line) ?? []
    if (link === undefined) throw new PluginError(`${sheet.rel}:${held.index + 1} is the line for ${file} in another form, ${NOT_MOVED}: ${howItReads}`)
    return { at: held.index, line: link + numbers + words, replaces: true }
  }
  const last = part.findLast(({ line }) => LISTED.test(line))
  const at = last ? endUnder(bare, last.index) : heading + (bare[heading + 1]?.trim() === '' ? 2 : 1)
  if (last) refuseRunOn(sheet, at)
  return { at, line: `- [${file}](${file}): ${numbers}, on ${inWords(subject)}`, replaces: false }
}

function withListing({ lines, bare, ending }: Written, cuts: Span[], listing: Listing) {
  const kept: string[] = []
  let cut = false
  let listed = false
  for (let index = 0; index <= lines.length; index += 1) {
    if (index === listing.at) {
      kept.splice(-1, 1, ...closed(kept.slice(-1), ending))
      kept.push(listing.line + (listing.replaces ? lines[index].slice(bare[index].length) : ending))
      listed = !listing.replaces
      if (listing.replaces) continue
    }
    if (index === lines.length) break
    if (cuts.some(({ from, to }) => from <= index && index < to)) {
      cut = true
      continue
    }
    const isBlank = bare[index].trim() === ''
    const isSecondBlank = cut && isBlank && kept.at(-1)?.trim() === ''
    cut = false
    if (isSecondBlank) continue
    if (listed && !isBlank && !A_LIST_LINE.test(bare[index])) kept.push(ending)
    listed = false
    kept.push(lines[index])
  }
  return kept.join('')
}

function withFacts({ lines, bare, ending }: Written, at: number, facts: string[], first: boolean) {
  const apart = first && at > 0 && bare[at - 1].trim() !== '' ? [ending] : []
  return [...closed(lines.slice(0, at), ending), ...apart, ...closed(facts, ending), ...lines.slice(at)].join('')
}

function refuseTaken(rel: string, path: string) {
  const held = lstatSync(path, { throwIfNoEntry: false })
  if (held?.isFile()) readFileSync(path)
  if (held || readdirSync(dirname(path)).some(name => name.toLowerCase() === posix.basename(rel))) throw new PluginError(`${rel} is there and is no page of this research, ${NOT_MOVED}`)
}

function refuseRunOn({ rel, bare }: Written, end: number) {
  const next = bare[end] ?? ''
  if (next.trim() === '' || OPENS_A_PART_OR_A_POINT.test(next)) return
  throw new PluginError(`${rel}:${end + 1} stands straight under the line above with no indent, ${NOT_MOVED}: indent it where it goes on from that line, or put a blank line between the two`)
}

function textOf(rel: string, path: string) {
  const bytes = readFileSync(path)
  if (!isUtf8(bytes)) throw new PluginError(`${rel} is not UTF-8 text, ${NOT_MOVED}`)
  return bytes.toString('utf8')
}

function inWords(subject: string) {
  return subject.replaceAll('-', ' ')
}

function written(rel: string, text: string): Written {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? []
  return { rel, ending: endingOf(text), lines, bare: lines.map(line => line.replace(/\r?\n$/, '')) }
}

function closed(lines: string[], ending: string) {
  return lines.map(line => (line.endsWith('\n') ? line : line + ending))
}

function endsInAFence(lines: string[]) {
  return fenced([...lines, '']).at(-1) === true
}

function covers({ from, to }: Span, number: number) {
  return from <= number && number <= to
}

function runsOf(numbers: number[]) {
  return merged(numbers.map(number => ({ from: number, to: number })))
}

function merged(spans: Span[]) {
  const runs: Span[] = []
  for (const { from, to } of [...spans].sort((a, b) => a.from - b.from)) {
    const last = runs.at(-1)
    if (last && from <= last.to + 1) last.to = Math.max(last.to, to)
    else runs.push({ from, to })
  }
  return runs
}

function without(spans: Span[], numbers: number[]) {
  return merged(spans).flatMap(span => {
    const left: Span[] = []
    let from = span.from
    for (const { from: first, to: last } of runsOf(numbers.filter(number => covers(span, number)))) {
      if (first > from) left.push({ from, to: first - 1 })
      from = last + 1
    }
    return from <= span.to ? [...left, { from, to: span.to }] : left
  })
}
