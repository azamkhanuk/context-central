import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { PluginError, UsageError } from '../errors.mts'
import { repoAt, repoFolder, reposNamed, requireEstate } from '../estate.mts'
import { findWorkItem } from '../nodes.mts'
import { noAnswerIn, recordRun } from '../proof.mts'
import { checkoutAround, hasOtherWorkTrees, sameFolderIn } from '../worktree.mts'
import type { Io } from '../cli.mts'
import type { Estate, Repo } from '../estate.mts'

export const summary = 'Record what a recorded check exited with, for a work item: proof <item> [--repo <name> [--folder <folder>]] --check "<check>" --exit <code>'

const WHOLE_NUMBER = /^\d+$/

export function run(args: string[], io: Io) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { repo: { type: 'string' }, folder: { type: 'string' }, check: { type: 'string' }, exit: { type: 'string' } } })
  const folderAlone = values.folder !== undefined && values.repo === undefined
  if (positionals.length !== 1 || values.check === undefined || values.exit === undefined || folderAlone) throw new UsageError('expected: proof <item> [--repo <name> [--folder <folder>]] --check "<check>" --exit <code>')
  if (!WHOLE_NUMBER.test(values.exit) || !Number.isSafeInteger(Number(values.exit))) throw new UsageError('--exit takes what the check exited with, a whole number of 0 or more')
  const estate = requireEstate(io)
  const item = findWorkItem(estate, positionals[0])
  if (!item) throw new PluginError(`no work item "${positionals[0]}"`)
  const repo = values.repo === undefined ? repoAround(estate, io.cwd) : reposNamed(estate, values.repo)[0]
  const recorded = repo.checks ?? []
  if (!recorded.includes(values.check)) throw new PluginError(`repo ${repo.name} records no check "${values.check}". Its checks: ${recorded.map(check => `"${check}"`).join(', ') || 'none'}`)
  const made = recordRun(estate, item, repo, folderOfRun(estate, { repo, named: values.repo !== undefined, given: values.folder }, io), values.check, Number(values.exit), io.env)
  io.out(`recorded: ${made.repo} "${made.check}" exit ${made.exit} at ${made.commit.slice(0, 7)} on ${made.branch ?? 'no branch'}${made.dirty ? ', with changes not committed' : ''}`)
}

function folderOfRun(estate: Estate, { repo, named, given }: { repo: Repo, named: boolean, given: string | undefined }, io: Io) {
  const folder = repoFolder(estate, repo)
  const runInRepo = repoAt(estate, io.cwd)?.name === repo.name
  if (given === undefined && runInRepo && checkoutAround(io.cwd)?.root === checkoutAround(folder)?.root) return folder
  const there = resolve(io.cwd, given ?? '.')
  const same = given !== undefined || runInRepo ? sameFolderIn(there, folder, io.env) : null
  if (same) return same
  if (given !== undefined) throw new PluginError(`${there} is in no git work tree of repo ${repo.name}, or git gave no answer there, so nothing was recorded`)
  const others = named && hasOtherWorkTrees(folder, io.env)
  if (others === null) throw noAnswerIn(folder)
  if (others) throw new PluginError(`repo ${repo.name} has other git work trees than ${folder}, and nothing says which the check ran in; name that folder with --folder`)
  return folder
}

function repoAround(estate: Estate, dir: string) {
  const repo = repoAt(estate, dir)
  if (repo) return repo
  const checked = estate.config.repos.filter(({ checks = [] }) => checks.length > 0).map(({ name }) => name)
  throw new PluginError(`${dir} is in no registered repo, so there is no recorded check to record; run this from the repo's folder, or name the repo with --repo${checked.length > 0 ? `: ${checked.join(', ')}` : ''}`)
}
