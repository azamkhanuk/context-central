import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { PluginError } from '../errors.mts'
import { reposNamed, requireEstate } from '../estate.mts'
import { onPath } from '../machine.mts'
import { mainToLeadTo, notYetIn, reposOutside, sameMapIn, setSignpost, standingOf } from '../signpost.mts'
import type { Env, Io } from '../cli.mts'
import type { Estate, Repo } from '../estate.mts'
import type { Standing } from '../signpost.mts'

interface Said {
  line: string
  refused?: boolean
}

export const summary = 'Have the map found from a registered repo that lies outside it, by a line in its git config: signpost [<repo>]...'

export function run(args: string[], io: Io) {
  const { positionals } = parseArgs({ args, allowPositionals: true, options: {} })
  const given = requireEstate(io)
  const estate = estateToLeadTo(given, io.env)
  const named = positionals.length > 0
  const yetToCome = notYetIn(estate, given.config.repos)
  const notYet: Said = { line: `nothing written, since the map of the main checkout, ${estate.mapDir}, does not register it yet` }
  const either = { ...estate, config: { ...estate.config, repos: [...estate.config.repos, ...yetToCome] } }
  const repos = named ? [...new Set(positionals)].flatMap(name => reposNamed(either, name)) : [...reposOutside(estate), ...notYetIn(estate, reposOutside(given))]
  if (repos.length === 0) return io.out(`No registered repo lies outside ${estate.estateRoot}.`)
  if (!onPath('git', io.env)) throw new PluginError('git was not found on the PATH, so no signpost was written')
  const missed = repos.filter(repo => {
    const { line, refused } = yetToCome.includes(repo) ? notYet : signposted(estate, repo, named, io.env)
    io.out(`${repo.name}: ${line}`)
    return refused || (named && standingOf(estate, repo, io.env).is !== 'found')
  })
  return missed.length > 0 ? 1 : 0
}

function estateToLeadTo(given: Estate, env: Env) {
  const main = mainToLeadTo(given, env)
  if (main === null) return given
  const estate = sameMapIn(main, given, env)
  if (!estate) throw new PluginError(`${given.mapDir} lies in a git work tree, which a signpost outlives, and the main checkout, ${main}, holds no such map yet; run context-central signpost there once it does`)
  return estate
}

function signposted(estate: Estate, repo: Repo, named: boolean, env: Env): Said {
  const standing = standingOf(estate, repo, env)
  const folder = resolve(estate.estateRoot, repo.path)
  if (standing.is === 'found') return { line: standing.bySignpost ? 'has its signpost already' : 'finds this map without one' }
  if (standing.is === 'no folder') return { line: `nothing written, since no folder is at ${folder}` }
  if (standing.is === 'no repository') return { line: `nothing written, since ${folder} is in no git checkout, whose config would hold it` }
  if (standing.is === 'elsewhere' && !standing.bySignpost) return { line: `nothing written, since another map is found from its folder first: ${standing.map}` }
  if (standing.is === 'elsewhere' && !named) return { line: `left alone, since its signpost leads to another map, ${standing.map}; context-central signpost ${repo.name} moves it here` }
  const { config, map, refused } = setSignpost(estate, repo, env)
  if (refused) return { line: `nothing written, since git could not write ${config}: ${refused}`, refused: true }
  return { line: standing.is === 'elsewhere' ? `signpost moved here from ${standing.map}` : `signpost written in ${config}, which leads to ${map}${whereItLed(standing)}` }
}

function whereItLed(standing: Standing) {
  return standing.is === 'astray' && standing.signpost.leadsTo !== null ? `; it led to ${standing.signpost.leadsTo}, and ${standing.signpost.passedOver}` : ''
}
