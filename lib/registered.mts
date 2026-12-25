import { join, relative, resolve } from 'node:path'
import { checkoutOf, holds, placeOf, sameRepository } from './worktree.mts'
import type { Repo } from './estate.mts'
import type { Checkout } from './worktree.mts'

export interface Registered {
  repo: Repo
  checkout: Checkout
  folder: string
  outside: boolean
}

export function registeredIn(estateRoot: string, repos: Repo[], here: Checkout): Registered[] {
  const root = placeOf(estateRoot)
  const own = placeOf(here.root)
  return repos
    .flatMap(repo => {
      const place = placeOf(resolve(estateRoot, repo.path))
      const checkout = checkoutOf(place)
      if (!checkout || !sameRepository(checkout, here)) return []
      const way = relative(checkout.root, place)
      return [{ repo, checkout, folder: join(here.root, way), outside: !holds(root, place), way }]
    })
    .sort((a, b) => Number(b.checkout.root === own) - Number(a.checkout.root === own) || b.way.length - a.way.length || Number(a.checkout.linked) - Number(b.checkout.linked))
}

export function outsideRepoAt(estateRoot: string, repos: Repo[], dir: string): Registered | null {
  const place = placeOf(resolve(dir))
  const here = checkoutOf(place)
  if (!here || inTheEstate(estateRoot, place, here)) return null
  const found = registeredIn(estateRoot, repos, here).find(({ folder }) => holds(folder, place))
  return found?.outside ? found : null
}

export function liesOutside(estateRoot: string, repo: Repo) {
  return !holds(placeOf(estateRoot), placeOf(resolve(estateRoot, repo.path)))
}

export function inTheEstate(estateRoot: string, place: string, here: Checkout) {
  const root = placeOf(estateRoot)
  const estates = checkoutOf(root)
  return estates !== null && sameRepository(here, estates) && holds(root, join(estates.root, relative(here.root, place)))
}
