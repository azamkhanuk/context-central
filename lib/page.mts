import { spawnSync } from 'node:child_process'
import { isIP } from 'node:net'
import { PluginError } from './errors.mts'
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
const AFTER_THE_PAGE = 4096
const SECONDS = 30
const ACCEPT = 'Accept: text/markdown, text/plain;q=0.9, text/html;q=0.8, */*;q=0.1'
const WRITE_OUT = '\\n%{http_code}\\n%{content_type}\\n%{redirect_url}\\n'
const NOT_SAID = 'not said'
const ONE_WORD = /^[^\s\p{Cc}]+$/u
const TYPED_CHARS = 80
const LINE_END = 0x0a

export function addressOf(typed: string): Address {
  if (!ONE_WORD.test(typed)) throw new PluginError('an address is one word, with no space in it')
  const url = URL.canParse(typed) ? new URL(typed) : null
  if (!url || url.protocol !== 'https:') throw new PluginError(`fetch page reads an https address, and "${typed.slice(0, TYPED_CHARS)}" is not one`)
  const host = url.hostname
  const name = host.replace(/\.+$/, '')
  if (url.username || url.password) throw new PluginError(`"${host}" is given with a user name or a password, which fetch page does not send`)
  if (name === 'localhost' || name.endsWith('.localhost')) throw new PluginError(`"${host}" is this machine, which fetch page does not read`)
  if (isIP(name) !== 0 || host.startsWith('[')) throw new PluginError(`"${host}" is a number and not a named host`)
  if (!name.includes('.')) throw new PluginError(`"${host}" has no dot in its name, so it is a host of a network of your own, which fetch page does not read`)
  url.hash = ''
  return { href: url.href, host, id: `${host}${url.pathname.replace(/\/+$/, '')}` }
}

export function readPage(first: Address, io: Io): PageRead {
  const { kind, page } = answerOf(first, io)
  return { address: first, kind: kind || NOT_SAID, text: page.toString('utf8') }
}

export function laidPage({ address, kind, text }: PageRead, day: string): Laid {
  const head = [`# Page ${address.id}`, [`Address: ${address.href}`, `Kind: ${kind}`, `Fetched: ${day}`].map(fact => `- ${fact}`).join('\n')]
  const body = text.replace(/\r\n/g, '\n').trimEnd()
  return { id: address.id, digest: `Page ${address.id}: ${mediaOf(kind)}, ${plural(body.split('\n').length, 'line')}`, text: [...head, body].join('\n\n').concat('\n') }
}

export function mediaOf(kind: string) {
  return kind.split(';')[0].trim().toLowerCase()
}

function answerOf(address: Address, io: Io): Answer {
  const result = spawnSync(PROGRAM, ['-q', '-g', '-sS', '--proto', '=https', '--max-time', String(SECONDS), '-H', ACCEPT, '-w', WRITE_OUT, address.href], { cwd: io.cwd, env: io.env, maxBuffer: LIMIT + AFTER_THE_PAGE })
  return parsed(result.stdout)
}

function parsed(printed: Buffer): Answer {
  const end = printed.length - 1
  const beforeMoved = printed.lastIndexOf(LINE_END, end - 1)
  const beforeKind = printed.lastIndexOf(LINE_END, beforeMoved - 1)
  const beforeStatus = printed.lastIndexOf(LINE_END, beforeKind - 1)
  const said = (from: number, to: number) => printed.toString('utf8', from + 1, to).trim()
  return { status: said(beforeStatus, beforeKind), kind: said(beforeKind, beforeMoved), moved: said(beforeMoved, end), page: printed.subarray(0, beforeStatus) }
}
