import { parseArgs } from 'node:util'
import { draftsDir } from '../drafts.mts'
import { coverage, requireEstate } from '../estate.mts'
import { glossaryPath, glossaryRepo } from '../glossary.mts'
import { whatItIsOf } from '../worktree.mts'
import type { Io } from '../cli.mts'

export const summary = 'Show which map covers this folder, and whether the hooks answer here'

export function run(args: string[], io: Io) {
  const { values } = parseArgs({ args, options: { json: { type: 'boolean' } } })
  const estate = requireEstate(io)
  const where = {
    name: estate.config.name,
    estateRoot: estate.estateRoot,
    mapDir: estate.mapDir,
    layout: estate.layout,
    covered: coverage(estate, io.cwd),
    glossary: glossaryPath(estate),
    glossaryRepo: glossaryRepo(estate),
    workTree: estate.workTree,
    drafts: draftsDir(estate),
  }
  if (values.json) return io.out(JSON.stringify(where, null, 2))
  io.out(`map: ${where.name} at ${where.mapDir}`)
  io.out(`estate root: ${where.estateRoot}`)
  io.out(`glossary: ${where.glossary}${where.glossaryRepo ? `, inside repo ${where.glossaryRepo}` : ''}`)
  io.out(where.covered ? `here: ${where.covered}` : 'here: not covered, so the hooks stay silent')
  if (where.workTree) io.out(`work tree: ${where.workTree.root}, of ${whatItIsOf(where.workTree)}`)
  if (where.drafts) io.out(`drafts: ${where.drafts}`)
}
