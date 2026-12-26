import { statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { ConfigError } from './errors.mts'
import { SIGNPOST, coverage, estateAt, findEstate, signpostOf } from './estate.mts'
import { liesOutside } from './registered.mts'
import { checkoutOf, configOf, mainOf, placeOf, realPathOf, writeSetting } from './worktree.mts'
import type { Env } from './cli.mts'
import type { Estate, MapLocation, Repo, Signpost } from './estate.mts'

export type Standing =
  | { is: 'found'; bySignpost: boolean }
  | { is: 'elsewhere'; map: string; bySignpost: boolean; covers: boolean }
  | { is: 'none' }
  | { is: 'astray'; signpost: Signpost }
  | { is: 'no folder' }
  | { is: 'no repository' }

export function reposOutside({ estateRoot, config }: Estate) {
  return config.repos.filter(repo => liesOutside(estateRoot, repo))
}

// A signpost outlives a git work tree, so none leads to a map in one whose repository has a main checkout.
export function mainToLeadTo(estate: Estate, env: Env): string | null {
  const here = checkoutOf(placeOf(estate.estateRoot))
  return here?.linked ? mainOf(here, env) : null
}

export function sameMapIn(main: string, { estateRoot, configPath }: Estate, env: Env): Estate | null {
  const root = placeOf(estateRoot)
  const there = join(main, relative(checkoutOf(root)!.root, root), relative(estateRoot, configPath))
  const found = findEstate(dirname(there), env)
  return found && realPathOf(found.configPath) === realPathOf(there) ? estateAt(found) : null
}

export function notYetIn({ config }: Estate, repos: Repo[]) {
  return repos.filter(({ name }) => !config.repos.some(repo => repo.name === name))
}

export function standingOf(estate: Estate, repo: Repo, env: Env): Standing {
  const folder = folderOf(estate, repo)
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return { is: 'no folder' }
  const found = findEstate(folder, env)
  if (found) {
    const { configPath, mapDir, bySignpost } = found
    return realPathOf(configPath) === realPathOf(estate.configPath) ? { is: 'found', bySignpost } : { is: 'elsewhere', map: mapDir, bySignpost, covers: covers(found, folder) }
  }
  const checkout = checkoutOf(folder)
  if (!checkout) return { is: 'no repository' }
  const signpost = signpostOf(checkout, env)
  return signpost ? { is: 'astray', signpost } : { is: 'none' }
}

export function setSignpost(estate: Estate, repo: Repo, env: Env) {
  const checkout = checkoutOf(folderOf(estate, repo))!
  const map = join(placeOf(estate.estateRoot), relative(estate.estateRoot, estate.mapDir))
  return { config: configOf(checkout), map, refused: writeSetting(checkout, SIGNPOST, map, env) }
}

// A map that does not read gives its fault from the repo's folder, so the repo is not left without a word.
function covers(found: MapLocation, folder: string) {
  try {
    return coverage(estateAt(found), folder) !== null
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error
    return true
  }
}

function folderOf({ estateRoot }: Estate, { path }: Repo) {
  return placeOf(resolve(estateRoot, path))
}
