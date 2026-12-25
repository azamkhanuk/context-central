import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { SIGNPOST, findEstate, signpostOf } from './estate.mts'
import { liesOutside } from './registered.mts'
import { checkoutOf, configOf, placeOf, realPathOf, writeSetting } from './worktree.mts'
import type { Env } from './cli.mts'
import type { Estate, Repo, Signpost } from './estate.mts'

export type Standing =
  | { is: 'found'; bySignpost: boolean }
  | { is: 'elsewhere'; map: string; bySignpost: boolean }
  | { is: 'none' }
  | { is: 'astray'; signpost: Signpost }
  | { is: 'no folder' }
  | { is: 'no repository' }

export function reposOutside({ estateRoot, config }: Estate) {
  return config.repos.filter(repo => liesOutside(estateRoot, repo))
}

export function standingOf(estate: Estate, repo: Repo, env: Env): Standing {
  const folder = folderOf(estate, repo)
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return { is: 'no folder' }
  const found = findEstate(folder, env)
  if (found) {
    const { configPath, mapDir, bySignpost } = found
    return realPathOf(configPath) === realPathOf(estate.configPath) ? { is: 'found', bySignpost } : { is: 'elsewhere', map: mapDir, bySignpost }
  }
  const checkout = checkoutOf(folder)
  if (!checkout) return { is: 'no repository' }
  const signpost = signpostOf(checkout, env)
  return signpost ? { is: 'astray', signpost } : { is: 'none' }
}

export function setSignpost(estate: Estate, repo: Repo, env: Env) {
  const checkout = checkoutOf(folderOf(estate, repo))!
  const map = placeOf(estate.mapDir)
  return { config: configOf(checkout), map, refused: writeSetting(checkout, SIGNPOST, map, env) }
}

function folderOf({ estateRoot }: Estate, { path }: Repo) {
  return placeOf(resolve(estateRoot, path))
}
