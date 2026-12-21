import { spawnSync } from 'node:child_process'
import { isIP } from 'node:net'
import { PluginError } from './errors.mts'
import { isOnlyAScript, onPath } from './machine.mts'
import { plural } from './text.mts'
import type { Io } from './cli.mts'
import type { Laid } from './presets.mts'

export interface Address {
  href: string
  host: string
  id: string
}

export interface PageRead {
  address: Address
  kind: string
  text: string
}

interface Answer {
  status: string
  kind: string
  moved: string
  page: Buffer
}

export const PAGE = 'page'
export const PAGE_NAME_CHARS = 80

const PROGRAM = 'curl'
const LIMIT = 1024 * 1024
const LIMIT_SAID = '1 MB'
const AFTER_THE_PAGE = 4096
const SECONDS = 30
const MOVES = 3
const ACCEPT = 'Accept: text/markdown, text/plain;q=0.9, text/html;q=0.8, */*;q=0.1'
const WRITE_OUT = '\\n%{http_code}\\n%{content_type}\\n%{redirect_url}\\n'
const LINES_AFTER_THE_PAGE = 4
const FOUND = '200'
const MOVED = ['301', '302', '303', '307', '308']
const NOT_SAID = 'not said'
const ONE_WORD = /^[^\s\p{Cc}]+$/u
const TYPED_CHARS = 80
const KIND_CHARS = 100
const LINE_END = 0x0a
const TEXT_OF_ANOTHER_NAME = /^(?:application\/(?:json|xml)|.+\+(?:json|xml))$/
const THIS_MACHINE = /^localhost[46]?(?:\.localdomain[46]?)?$/
const CHARACTER_SET = /;\s*charset\s*=\s*"?([^";\s]+)/i
const UTF_8 = ['utf-8', 'utf8', 'us-ascii', 'ascii']

export function addressOf(typed: string): Address {
  if (!ONE_WORD.test(typed)) throw new PluginError('an address is one word, with no space in it')
  const url = URL.canParse(typed) ? new URL(typed) : null
  if (!url || url.protocol !== 'https:') throw new PluginError(`fetch page reads an https address, and "${typed.slice(0, TYPED_CHARS)}" is not one`)
  const host = url.hostname
  const name = host.replace(/^\.+|\.+$/g, '')
  if (url.username || url.password) throw new PluginError(`"${host}" is given with a user name or a password, which fetch page does not send`)
  if (THIS_MACHINE.test(name) || name.endsWith('.localhost')) throw new PluginError(`"${host}" is this machine, which fetch page does not read`)
  if (isIP(name) !== 0 || host.startsWith('[')) throw new PluginError(`"${host}" is a number and not a named host`)
  if (!name.includes('.')) throw new PluginError(`"${host}" has no dot in its name, so it is a host of a network of your own, which fetch page does not read`)
  url.hash = ''
  return { href: url.href, host, id: `${host}${url.pathname.replace(/\/+$/, '')}` }
}

export function readPage(first: Address, io: Io): PageRead {
  return followed(first, first, MOVES, io)
}

export function laidPage({ address, kind, text }: PageRead, day: string): Laid {
  const head = [`# Page ${address.id}`, [`Address: ${address.href}`, `Kind: ${kind}`, `Fetched: ${day}`].map(fact => `- ${fact}`).join('\n')]
  const body = text.replace(/\r\n/g, '\n').trimEnd()
  return { id: address.id, digest: `Page ${address.id}: ${mediaOf(kind)}, ${plural(body.split('\n').length, 'line')}`, text: [...head, body].join('\n\n').concat('\n') }
}

export function mediaOf(kind: string) {
  return kind.split(';')[0].trim().toLowerCase()
}

function followed(first: Address, at: Address, movesLeft: number, io: Io): PageRead {
  const answer = answerOf(at, io)
  if (!MOVED.includes(answer.status) || answer.moved === '') return pageOf(at, answer)
  const next = movedTo(first, answer.moved)
  if (movesLeft === 0) throw new PluginError(`the page at ${first.id} moved more than ${MOVES} times`)
  return followed(first, next, movesLeft - 1, io)
}

function movedTo(first: Address, moved: string) {
  const next = readable(moved)
  if (!next) throw new PluginError(`the page at ${first.id} has moved to "${moved.slice(0, TYPED_CHARS)}", which fetch page does not read`)
  if (next.host !== first.host) throw new PluginError(`the page at ${first.id} has moved to another host, and nothing is saved: ${next.href}`)
  return next
}

function readable(address: string) {
  try {
    return addressOf(address)
  } catch {
    return null
  }
}

function answerOf(address: Address, io: Io): Answer {
  const program = onPath(PROGRAM, io.env)
  if (!program) throw new PluginError(`a page is not read here: ${isOnlyAScript(PROGRAM, io.env) ? `${PROGRAM} is a .cmd or .bat file, which the plugin cannot start` : `${PROGRAM} is not on PATH`}`)
  const result = spawnSync(program, ['-q', '-g', '-sS', '--proto', '=https', '--max-time', String(SECONDS), '-H', ACCEPT, '-w', WRITE_OUT, address.href], { cwd: io.cwd, env: io.env, maxBuffer: LIMIT + AFTER_THE_PAGE })
  const failed = result.error as NodeJS.ErrnoException | undefined
  if (failed?.code === 'ENOBUFS') throw tooLarge(address)
  if (failed) throw new PluginError(`${PROGRAM} failed: ${failed.message}`)
  if (result.status !== 0) throw new PluginError(`${PROGRAM} failed: ${result.stderr.toString().trim().split(/\r?\n/)[0] || (result.status === null ? `ended by ${result.signal}` : `exit ${result.status}`)}`)
  return parsed(result.stdout)
}

function parsed(printed: Buffer): Answer {
  const [end, beforeMoved, beforeKind, beforeStatus] = lastLineEnds(printed)
  if (beforeStatus === undefined || end !== printed.length - 1) throw new PluginError(`${PROGRAM} failed: its answer could not be read`)
  const said = (from: number, to: number) => printed.toString('utf8', from + 1, to).replace(/\p{Cc}/gu, '').trim()
  return { status: said(beforeStatus, beforeKind), kind: said(beforeKind, beforeMoved).slice(0, KIND_CHARS), moved: said(beforeMoved, end), page: printed.subarray(0, beforeStatus) }
}

function lastLineEnds(printed: Buffer) {
  const found: number[] = []
  for (let at = printed.length - 1; at >= 0 && found.length < LINES_AFTER_THE_PAGE; at -= 1) if (printed[at] === LINE_END) found.push(at)
  return found
}

function pageOf(address: Address, { status, kind, page }: Answer): PageRead {
  if (status !== FOUND) throw new PluginError(`the site answered ${status} for ${address.id}`)
  if (page.length > LIMIT) throw tooLarge(address)
  const media = mediaOf(kind)
  if (media !== '' && !media.startsWith('text/') && !TEXT_OF_ANOTHER_NAME.test(media)) throw new PluginError(`the page at ${address.id} is ${media}, which is not text`)
  const set = CHARACTER_SET.exec(kind)?.[1].toLowerCase()
  if (set !== undefined && !UTF_8.includes(set)) throw new PluginError(`the page at ${address.id} is in ${set}, and fetch page keeps UTF-8 alone`)
  const text = decoded(page)
  if (text === null) throw new PluginError(`the page at ${address.id} is not UTF-8 text`)
  if (text.trim() === '') throw new PluginError(`the site gave an empty page for ${address.id}`)
  return { address, kind: media === '' ? NOT_SAID : kind, text }
}

function decoded(page: Buffer) {
  if (page.includes(0)) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(page)
  } catch {
    return null
  }
}

function tooLarge(address: Address) {
  return new PluginError(`the page at ${address.id} is larger than ${LIMIT_SAID}, which is the most fetch page keeps`)
}
