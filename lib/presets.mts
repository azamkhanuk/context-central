import { readdirSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export type Entry = Record<string, unknown>

export interface Asked {
  reference: string
  id: string
  // null: the folder the program is started in says which.
  repo?: string | null
  entry: Entry
}

export interface Laid {
  id: string
  digest: string
  text: string
}

export interface Reading {
  args: string[]
  layout?: (printed: string, day: string) => Laid
}

export interface InARepository {
  isBare: (reference: string) => boolean
  at: (address: string, entry: Entry) => string | null
  form: string
}

export interface Kind {
  references: (entry: Entry) => string[]
  read?: (asked: Asked) => Reading
  inARepository?: InARepository
}

export interface Account {
  user: string
  active: boolean
}

export interface Accounts {
  args: string[]
  read: (printed: string, entry?: Entry) => Account[]
  token?: (wanted: string, entry: Entry) => { args: string[]; variable: string }
  runAs: (wanted: string, entry: Entry) => string
  signIn: (wanted: string, entry: Entry, active: string[]) => string
}

export interface OnOldMaps {
  accountKey?: string
  unasked?: boolean
}

export interface PresetBody {
  program: string
  hint?: string
  takes?: Record<string, string>
  kinds: Record<string, Kind>
  remote?: (address: string) => Entry | null
  accounts?: Accounts
  onOldMaps?: OnOldMaps
}

export interface Preset extends PresetBody {
  name: string
}

const HERE = fileURLToPath(import.meta.url)
const PLACE = join(dirname(HERE), 'presets')
const EXTENSION = extname(HERE)

export const PRESETS: Preset[] = await Promise.all(files().map(load))

export function presetNamed(name: unknown) {
  return PRESETS.find(preset => preset.name === name) ?? null
}

function files() {
  try {
    return readdirSync(PLACE)
      .filter(file => file.endsWith(EXTENSION))
      .sort()
  } catch {
    return []
  }
}

async function load(file: string): Promise<Preset> {
  const { default: body } = (await import(pathToFileURL(join(PLACE, file)).href)) as { default: PresetBody }
  return { ...body, name: file.slice(0, -EXTENSION.length) }
}
