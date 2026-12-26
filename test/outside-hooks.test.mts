import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { HUB_TEXT, NEEDS_STAND_IN, SOLO_CONFIG, checkout, disposable, git, hook, isLinked, makeTree, mapWithReposOutside, placesOf, run, signpost, standIns, withEnv } from './helpers.mts'
import type { Env, MapWithReposOutside, Result } from './helpers.mts'

const tree = disposable()

const COPILOT = { COPILOT_PLUGIN_ROOT: '/plugins/context-central' }
const HUB = `# Acme\n\n${HUB_TEXT}`
const LEAD = 'which this host does not load by itself:'

type Started = { cwd: string, project?: string, source?: string, env?: Env }

function made(options: Parameters<typeof mapWithReposOutside>[0] = {}) {
  const one = mapWithReposOutside(options)
  tree(one.base)
  return one
}

const fire = (one: MapWithReposOutside, event: string, input: { cwd: string, [key: string]: string }, env: Env = {}) => hook(event, { session_id: 's1', ...input }, { env: { CONTEXT_CENTRAL_STATE_DIR: tree(makeTree({})), ...one.env, ...env }, timeout: 20000 })
const given = ({ stdout }: Result) => {
  const answer = JSON.parse(stdout || '{}') as { additionalContext?: string, hookSpecificOutput?: { additionalContext: string } }
  return answer.additionalContext ?? answer.hookSpecificOutput?.additionalContext ?? ''
}
const start = (one: MapWithReposOutside, { cwd, project = cwd, source = 'startup', env = {} }: Started) => given(fire(one, 'session-start', { cwd, source }, { CLAUDE_PROJECT_DIR: project, ...env }))
const ask = (one: MapWithReposOutside, { cwd, project = cwd, env = {} }: Started) => fire(one, 'user-prompt-submit', { cwd, prompt: 'pick up PROJ-12' }, { CLAUDE_PROJECT_DIR: project, ...env })
function countingGit() {
  const folder = tree(standIns({ git: `#!/bin/sh\necho "$*" >> "$0.log"\nPATH='${process.env.PATH}' exec git "$@"\n`, 'git.log': '' }))
  const log = join(folder, 'git.log')
  const started = () => {
    const asked = readFileSync(log, 'utf8').split('\n').slice(0, -1)
    writeFileSync(log, '')
    return asked
  }
  return { env: { PATH: folder }, started }
}

const hubGiven = (one: MapWithReposOutside, hub = 'CLAUDE.md') => `\n\nHub (${join(one.hub, hub)}), ${LEAD}\n${HUB}`
const lineFor = (text: string, opening: string) => text.split('\n').find(line => line.startsWith(opening))
const underTheHub = (one: MapWithReposOutside, path: string) => !relative(one.hub, path).startsWith('..')

for (const [host, env] of [['Claude Code', {}], ['Copilot', COPILOT]] as const) {
  test(`on ${host} a session started in a repo outside the estate root, or in a git work tree of it, is given the index, the line of the repo and the hub's text, and a prompt there the notes it names`, () => {
    const one = made()

    for (const { repo, checkout, folder } of one.repos.flatMap(placesOf)) {
      const text = start(one, { cwd: folder, env })
      const loadedByTheHost = host === 'Claude Code' && underTheHub(one, checkout)

      assert.equal(text.split('\n')[0], `Context map "acme": ${one.mapDir}`, folder)
      assert.equal(lineFor(text, 'Repo '), `Repo ${repo.name}: ${join(one.mapDir, 'repos', `${repo.name}.md`)}`, folder)
      assert.equal(lineFor(text, 'Work tree: ')?.startsWith(`Work tree: ${checkout}, of the `) ?? false, isLinked(repo, checkout), folder)
      assert.deepEqual([text.endsWith(hubGiven(one)), text.includes(LEAD)], [!loadedByTheHost, !loadedByTheHost], folder)
      assert.equal(given(ask(one, { cwd: folder, env })).split('\n')[0], 'Context for work item PROJ-12:', folder)
    }
  })
}

test('on Claude Code a session is given the hub by the folder it started in, and the index by the work tree it stands in', () => {
  const one = made({ only: ['web', 'bare'] })
  const [web, bare] = one.repos

  for (const cwd of [web.trees[1], bare.checkout, bare.trees[1]]) {
    const fromTheHub = start(one, { cwd, project: one.hub })
    const fromTheRepo = start(one, { cwd, project: web.checkout })
    assert.equal(lineFor(fromTheHub, 'Work tree: ')?.startsWith(`Work tree: ${cwd}, of the `), true, cwd)
    assert.equal(fromTheHub.includes(LEAD), false, cwd)
    assert.equal(fromTheRepo, fromTheHub + hubGiven(one), cwd)
  }
  const standingInTheRepo = start(one, { cwd: web.checkout, project: one.hub })
  assert.equal(standingInTheRepo, start(one, { cwd: one.hub }))
  assert.equal(standingInTheRepo.includes(LEAD), false)
})

test('on Claude Code a hook that is told no working folder answers from the project folder, a repo outside the estate root', () => {
  const one = made({ only: ['web'], trees: false })

  const text = given(hook('session-start', { session_id: 's1', source: 'startup' }, { env: { CONTEXT_CENTRAL_STATE_DIR: tree(makeTree({})), ...one.env, CLAUDE_PROJECT_DIR: one.repos[0].checkout } }))

  assert.equal(lineFor(text, 'Repo '), `Repo web: ${join(one.mapDir, 'repos/web.md')}`)
})

test("both hooks answer a session that stands in such a repo and whose project folder is a link to the map's folder", () => {
  const one = made({ only: ['web'], trees: false })
  const link = join(one.base, 'linked')
  symlinkSync(one.hub, link, 'junction')
  const session = { cwd: one.repos[0].checkout, project: link }

  assert.match(start(one, session), /^Context map "acme": /)
  assert.match(given(ask(one, session)), /^Context for work item PROJ-12:/)
})

test('a hub in the .claude folder counts from the folder above it, one in a folder of its own from that folder, and a hub with no text is not given', () => {
  const hubAt = (hub: string, text = `${HUB}\n`) => made({ only: ['web'], config: { hub }, files: { [`hub/${hub}`]: text } })
  const givenIn = (one: MapWithReposOutside, at: number) => start(one, { cwd: one.repos[0].trees[at] }).includes(LEAD)

  const [inClaudes, deeper, empty] = [hubAt('.claude/CLAUDE.md'), hubAt('docs/CLAUDE.md'), hubAt('EMPTY.md', '\n')]

  assert.deepEqual([givenIn(inClaudes, 1), givenIn(inClaudes, 2)], [true, false])
  assert.deepEqual([givenIn(deeper, 1), givenIn(deeper, 2)], [true, true])
  assert.equal(givenIn(empty, 1), false)
  rmSync(join(empty.hub, 'EMPTY.md'))
  assert.equal(givenIn(empty, 1), false)
})

test("a repo reached by a link in the map's folder is given the hub, since the host loads from the place the link leads to", () => {
  const one = made({ only: ['api'], trees: false })

  assert.equal(start(one, { cwd: join(one.hub, 'api') }).endsWith(hubGiven(one)), true)
})

test('budget counts the hub that a session started in such a repo is given, and none in a work tree below the folder of the hub', () => {
  const one = made({ only: ['web'] })
  const hubChars = (cwd: string) => (JSON.parse(run(['budget', '--json'], withEnv(one, cwd)).stdout) as { plugin: { hubChars?: number } }).plugin.hubChars

  assert.equal(hubChars(one.repos[0].checkout), HUB.length)
  assert.equal(hubChars(one.repos[0].trees[1]), HUB.length)
  assert.equal(hubChars(one.repos[0].trees[2]), undefined)
  assert.equal(hubChars(one.hub), undefined)
})

test('a session that stands in the repo of another map than the one it started in gets nothing from either, by a signpost as by a map above', () => {
  const one = made({ only: ['web'], trees: false, files: { 'other/estate.json': { contextCentral: 1, name: 'other' } } })
  const [{ checkout }] = one.repos

  for (const [cwd, project] of [[checkout, join(one.base, 'other')], [join(one.base, 'other'), checkout]]) {
    assert.equal(fire(one, 'session-start', { cwd, source: 'startup' }, { CLAUDE_PROJECT_DIR: project }).stdout, '')
    assert.equal(ask(one, { cwd, project }).stdout, '')
  }
})

test("in a repository with no signpost a hook starts no program for a map that a work tree in the map's folder holds as its own, and one for settings drafted there", NEEDS_STAND_IN, () => {
  const one = made({ only: ['web', 'api'], signposts: false })
  const [own, drafted] = one.repos.map(({ trees }) => trees[2])
  mkdirSync(join(own, '.context-central'))
  writeFileSync(join(own, '.context-central/estate.json'), JSON.stringify(SOLO_CONFIG))
  run(['draft', 'estate.json'], withEnv(one, drafted))
  const { env, started } = countingGit()
  const asked = (cwd: string) => {
    const text = given(ask(one, { cwd, env }))
    return { text: text.split('\n')[0], asked: started() }
  }

  assert.deepEqual(asked(own), { text: '', asked: [] })
  assert.deepEqual(asked(drafted), { text: 'Context for work item PROJ-12:', asked: ['ls-files --error-unmatch -- .context-central/estate.json'] })
})

test('a hook starts no program in a repository with no signpost, one for a repository with one, one more for a second folder and one more for drafted settings', NEEDS_STAND_IN, () => {
  const one = made({ only: ['web'], signposts: false })
  const [{ checkout, trees }] = one.repos
  const { env, started: logged } = countingGit()
  const started = (cwd: string, project = cwd) => {
    const { stdout } = ask(one, { cwd, project, env })
    return { answered: stdout !== '', asked: logged() }
  }
  const signpostRead = `config --file ${join(checkout, '.git/config')} --null --get contextcentral.map`

  for (const [cwd, project] of [[checkout, checkout], [trees[1], trees[1]], [trees[1], checkout], [join(checkout, 'docs'), checkout]]) assert.deepEqual(started(cwd, project), { answered: false, asked: [] }, cwd)
  assert.deepEqual(fire(one, 'session-start', { cwd: checkout, source: 'startup' }, env).stdout + logged().join(), '')

  signpost(one, checkout, one.mapDir)
  for (const cwd of [checkout, trees[1]]) assert.deepEqual(started(cwd), { answered: true, asked: [signpostRead] }, cwd)
  assert.deepEqual(started(trees[1], checkout), { answered: true, asked: [signpostRead] })
  assert.deepEqual(started(join(checkout, 'docs'), checkout), { answered: true, asked: [signpostRead, signpostRead] })
  run(['draft', 'estate.json'], withEnv(one, trees[1]))
  assert.deepEqual(started(trees[1]), { answered: true, asked: [signpostRead, 'ls-files --error-unmatch -- .context-central/estate.json'] })
})
