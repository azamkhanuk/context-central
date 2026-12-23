import { parseArgs } from 'node:util'
import { UsageError } from '../errors.mts'
import { STEPS, repoFolder, reposNamed, requireEstate, standardsFiles } from '../estate.mts'
import type { Io } from '../cli.mts'
import type { Estate, Repo, StandardsFile, Step } from '../estate.mts'

interface Recorded {
  repo: string
  root: string
  standards: StandardsFile[]
  checks: string[]
  steps: [Step, string][]
}

export const summary = "Print each repo's standards files and recorded checks: standards [<repo>] [--json]"

const MARKS = { file: '', missing: ' (missing)', folder: ' (a folder)' }
const NOTE_MARK = ' (the standards note)'

export function run(args: string[], io: Io) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { json: { type: 'boolean' } } })
  if (positionals.length > 1) throw new UsageError('expected one repo, or none for all of them')
  const estate = requireEstate(io)
  const chosen = positionals[0] === undefined ? estate.config.repos : reposNamed(estate, positionals[0])
  const recorded = chosen.map(repo => describe(estate, repo))
  if (values.json) return io.out(JSON.stringify(recorded.map(asData), null, 2))
  io.out(recorded.length > 0 ? recorded.map(render).join('\n\n') : 'This estate registers no repos.')
}

function describe(estate: Estate, repo: Repo): Recorded {
  return { repo: repo.name, root: repoFolder(estate, repo), standards: standardsFiles(estate, repo), checks: repo.checks ?? [], steps: stepsOf(repo) }
}

function stepsOf({ steps = {} }: Repo): [Step, string][] {
  return STEPS.flatMap(step => (steps[step] === undefined ? [] : [[step, steps[step]]]))
}

function asData({ standards, steps, ...rest }: Recorded) {
  return {
    ...rest,
    standards: standards.map(({ path, state, note }) => ({ path, exists: state === 'file', note })),
    ...(steps.length > 0 ? { steps: Object.fromEntries(steps) } : {}),
  }
}

function render({ repo, root, standards, checks, steps }: Recorded) {
  return [
    ...(standards.length > 0 ? [`Standards for repo ${repo}:`, ...standards.map(file => `- ${file.path}${file.note ? NOTE_MARK : MARKS[file.state]}`)] : [`No standards recorded for repo ${repo}.`]),
    ...(checks.length > 0 ? [`Checks for repo ${repo}, run from ${root}:`, ...checks.map(check => `- ${check}`)] : [`No checks recorded for repo ${repo}.`]),
    ...(steps.length > 0 ? [`Step skills for repo ${repo}:`, ...steps.map(([step, skill]) => `- ${step}: ${skill}`)] : []),
  ].join('\n')
}
