import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { ACME_CONFIG, ACME_SHOT, EXE_NAMES, NEEDS_STAND_IN, SOLO_CONFIG, SOLO_STATE, acme, checkout, disposable, makeTree, notOnWindows, onlyOnWindows, run, solo, spawned, workTree } from './helpers.mts'
import type { Checkout, Env, Json, Result, TreeFiles } from './helpers.mts'

const tree = disposable()

function sandbox(stubs: Record<string, string> = {}, homeFiles: TreeFiles = {}) {
  const bin = tree(makeTree(Object.fromEntries(Object.entries(stubs).map(([name, body]) => [name, `#!/bin/sh\n${body}\n`]))))
  for (const name of Object.keys(stubs)) chmodSync(join(bin, name), 0o755)
  const home = tree(makeTree({ '.keep': '', ...homeFiles }))
  return { PATH: bin, HOME: home }
}

const doctor = (root: string, env: Env = sandbox(), ...flags: string[]) => run(['doctor', ...flags], { cwd: root, env })

function realGit() {
  const home = tree(makeTree({ gitconfig: '' }))
  return { PATH: process.env.PATH, HOME: home, GIT_CONFIG_GLOBAL: join(home, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' }
}

const NOT_CHECKED = 'git is not on the PATH, so this was not checked'
const WITHOUT_GIT = ['signposts', 'git', 'notes', 'evidence', 'worktrees', 'proof', 'standards'].map(row => `note ${row}: ${NOT_CHECKED}`)

const GIT_IGNORING_WEB_ONLY = 'case "$*" in *rev-parse*) echo true ;; *"check-ignore -q web") exit 0 ;; *) exit 1 ;; esac'
const GIT_IGNORING_BOTH = 'case "$*" in *rev-parse*) echo true ;; *) exit 0 ;; esac'
const GH_PRESENT = 'exit 0'
const GH_ACTIVE_ACME_BOT = `/bin/cat <<'OUT'
github.com
  ✓ Logged in to github.com account someone-else (keyring)
  - Active account: false
  ✓ Logged in to github.com account acme-bot (keyring)
  - Active account: true
OUT`
const GH_ACTIVE_SOMEONE_ELSE = `/bin/cat <<'OUT'
github.com
  ✓ Logged in to github.com account someone-else (keyring)
  - Active account: true
  ✓ Logged in to github.com account acme-bot (keyring)
  - Active account: false
OUT`
const GH_HOLDS_ACME_BOT = `if [ "$1 $2" = "auth token" ]; then echo word-for-the-pinned-account; exit 0; fi
${GH_ACTIVE_SOMEONE_ELSE}`
const GH_WITH_THE_NETWORK_CUT = `if [ "$1 $2" = "auth token" ]; then echo word-for-the-pinned-account; exit 0; fi
/bin/cat <<'OUT'
github.com
  X Failed to log in to github.com account acme-bot (keyring)
  - Active account: true
OUT
exit 1`
const RUN_AS_ACME_BOT = 'start a gh command of your own with GH_TOKEN=$(gh auth token --user acme-bot) in front of it, and that command alone runs as acme-bot'
const signInAs = (account: string) => `sign ${account} in with gh auth login; that makes it the active account, and gh auth switch --user someone-else puts someone-else back`
const GH_BEFORE_ACCOUNT_SWITCHING = `/bin/cat <<'OUT' >&2
github.com
  ✓ Logged in to github.com as acme-bot (oauth_token)
OUT`
const GIT_OUTSIDE_A_REPOSITORY = 'echo "fatal: not a git repository" >&2; exit 128'
const NO_TRACKER = { tracker: { type: 'none', keyPatterns: [] } }
const GITHUB = { ...NO_TRACKER, codeHost: { type: 'github' } }
const GITHUB_AS_BOT = { ...NO_TRACKER, codeHost: { type: 'github', ghUser: 'acme-bot' } }
const BY_A_SERVER = { connections: { desk: { holds: 'tickets', server: 'issues' } } }
const connectionsLine = (result: Result) => result.stdout.split('\n').find(line => line.includes('connections'))
const LEGACY = { legacyHooks: ['old-resolver.mjs'] }
const commandHook = (command: string) => ({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command }] }] } })
const LEGACY_HOOK = commandHook('node ~/tools/old-resolver.mjs resolve')
const legacyHookOf = (root: string) => commandHook(`node ${root}/bin/old-resolver.mjs --hook`)
const BACKSLASHES = onlyOnWindows('only Windows reads a backslash in a hook command as a separator')
const hooksLine = (result: Result) => result.stdout.split('\n').find(line => line.includes('hooks'))
const olderHookIn = (file: string) => `FIX  hooks: an older hook (old-resolver.mjs) for this estate is still set in ${file}; remove it so prompts are not resolved twice`
const OTHER_HOOK = { hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'node ~/tools/remind.mjs' }] }] } }

test('with no git on the PATH the seven rows that ask git each say as a note that they were not checked, and doctor exits 0', () => {
  const root = tree(acme({}, BY_A_SERVER))

  const result = doctor(root)

  assert.equal(result.stdout, ['ok   node', 'ok   config', 'ok   hub', 'ok   lint', 'ok   links', 'ok   repos', ...WITHOUT_GIT, 'ok   hooks', 'ok   copies', 'ok   connections', ''].join('\n'))
  assert.equal(result.code, 0)
})

test('with no git on the PATH a row that needs a fix still makes doctor exit 1', () => {
  const root = tree(acme({ 'CLAUDE.md': '# Acme\n' }, { ...BY_A_SERVER, hub: 'HUB.md' }))

  const result = doctor(root)

  assert.equal(result.code, 1)
  assert.deepEqual(result.stdout.split('\n').filter(line => !line.startsWith('ok')), ['FIX  hub: HUB.md does not exist; write it, or point "hub" in estate.json at the file that is there', 'FIX  lint: 1 error; run context-central lint', ...WITHOUT_GIT, ''])
})

test('a healthy map passes every check', () => {
  const root = tree(acme({}, BY_A_SERVER))

  const result = doctor(root, realGit())

  assert.equal(result.stdout, ['ok   node', 'ok   config', 'ok   hub', 'ok   lint', 'ok   links', 'ok   repos', 'ok   signposts', 'ok   git', 'ok   notes', 'ok   evidence', 'ok   worktrees', 'ok   proof', 'ok   standards', 'ok   hooks', 'ok   copies', 'ok   connections', ''].join('\n'))
  assert.equal(result.code, 0)
})

test('a config this version cannot read is the fix, and the checks that need it are not run', () => {
  const root = tree(acme({}, { contextCentral: 2 }))

  const result = doctor(root)

  assert.match(result.stdout, /^ok {3}node\nFIX {2}config: .*"contextCentral" is 2; this version reads 1\n$/)
  assert.equal(result.code, 1)
})

test('an answer on committing evidence that is not true or false is the config fix', () => {
  const root = tree(acme({}, { evidence: { commit: 'yes' } }))

  const result = doctor(root)

  assert.equal(result.stdout, `ok   node\nFIX  config: ${join(root, 'estate.json')}: "evidence.commit" must be true or false\n`)
  assert.equal(result.code, 1)
})

test("a template for the reading that is not there, or is a folder, is the config fix, since every new research would be refused, and one that is there is fine", () => {
  const missing: TreeFiles[] = [{}, { 'templates/reading.md/x.md': '# x\n' }]

  for (const files of missing) {
    const root = tree(acme(files, { readingTemplate: 'templates/reading.md' }))

    const result = doctor(root)

    assert.equal(result.stdout.split('\n')[1], `FIX  config: the reading's template templates/reading.md cannot be read, so research new is refused; write that file, or take "readingTemplate" out of estate.json`)
    assert.equal(result.code, 1)
  }
  assert.equal(doctor(tree(acme({ 'templates/reading.md': '# Ours\n' }, { readingTemplate: 'templates/reading.md' }))).stdout.split('\n')[1], 'ok   config')
})

const unreadable = (template: string) => `FIX  config: the reading's template ${template} cannot be read, so research new is refused; write that file, or take "readingTemplate" out of estate.json`
const LONG_TEMPLATE = `templates/${'y'.repeat(300)}.md`

test('a template for the reading that is too long a name, and on a system that has them a link loop, one nobody may read or a named pipe, is the config fix, every check is still printed, and research new is refused for each', () => {
  const odd: [template: string, made: (root: string) => void][] = [[LONG_TEMPLATE, () => undefined]]
  if (process.platform !== 'win32') {
    odd.push(['templates/loop.md', root => (symlinkSync('back.md', join(root, 'templates', 'loop.md')), symlinkSync('loop.md', join(root, 'templates', 'back.md')))])
    odd.push(['templates/shut.md', root => (writeFileSync(join(root, 'templates', 'shut.md'), '# Shut\n'), chmodSync(join(root, 'templates', 'shut.md'), 0o000))])
    odd.push(['templates/pipe.md', root => void spawned('mkfifo', [join(root, 'templates', 'pipe.md')])])
  }

  for (const [template, made] of odd) {
    const root = tree(acme({ 'templates/.keep': '' }, { readingTemplate: template }))
    made(root)

    const result = run(['doctor'], { cwd: root, env: sandbox(), timeout: 10000 })
    const refused = run(['research', 'new', 'probe'], { cwd: root, timeout: 10000 })

    assert.equal(result.stdout.split('\n')[1], unreadable(template), template)
    assert.match(result.stdout, /^note connections: /m, template)
    assert.equal(result.code, 1, template)
    assert.deepEqual(refused, { code: 1, stdout: '', stderr: `context-central research: the reading's template ${template} cannot be read\n` }, template)
  }
})

test("in a map in its own folder of a checkout, the template for the reading is read from the estate root, not from the map's folder, by doctor and by research new", () => {
  const made = checkout({ 'README.md': '# Solo\n' })
  tree(made.base)
  run(['init', '--plain'], { cwd: made.main, env: made.env })
  const settings = join(made.main, '.context-central', 'estate.json')
  writeFileSync(settings, JSON.stringify({ ...(JSON.parse(readFileSync(settings, 'utf8')) as Record<string, Json>), readingTemplate: 'templates/reading.md' }))
  mkdirSync(join(made.main, '.context-central', 'templates'))
  writeFileSync(join(made.main, '.context-central', 'templates', 'reading.md'), '# Not this one\n')
  const env = { ...realGit(), GIT_CONFIG_GLOBAL: made.env.GIT_CONFIG_GLOBAL }

  assert.equal(doctor(made.main, env).stdout.split('\n')[1], unreadable('templates/reading.md'))
  assert.equal(run(['research', 'new', 'first'], { cwd: made.main, env }).code, 1)
  mkdirSync(join(made.main, 'templates'))
  writeFileSync(join(made.main, 'templates', 'reading.md'), '# Ours\n\n## For the board\n')
  assert.equal(doctor(made.main, env).stdout.split('\n')[1], 'ok   config')
  assert.equal(run(['research', 'new', 'first'], { cwd: made.main, env }).code, 0)
  assert.equal(readFileSync(join(made.main, '.context-central', 'research', 'first', 'reading.md'), 'utf8'), '# Ours\n\n## For the board\n')
})

test('a folder with no map is told how to make one', () => {
  const root = tree(makeTree({ 'notes.md': '# Notes\n' }))

  const result = doctor(root)

  assert.match(result.stdout, /^FIX {2}config: no context map found from .*; context-central init --plain --dry-run lists what a plain map would write here, and \/context-central:onboard sets a map up$/m)
  assert.equal(result.code, 1)
})

test('a missing hub is a fix', () => {
  const root = tree(acme({}, { hub: 'START.md' }))

  const result = doctor(root)

  assert.match(result.stdout, /^FIX {2}hub: START\.md does not exist; write it, or point "hub" in estate\.json at the file that is there$/m)
  assert.equal(result.code, 1)
})

test('lint errors are counted and the lint command is named', () => {
  const state = `# PROJ-13\n${'a'.repeat(395)}`
  const root = tree(acme({ 'work/PROJ-13/STATE.md': state }, { budgets: { stateChars: 400 } }))

  const result = doctor(root)

  assert.match(result.stdout, /^FIX {2}lint: 1 error; run context-central lint$/m)
  assert.equal(result.code, 1)
})

test('lint warnings alone do not need fixing', () => {
  const root = tree(acme({ 'work/PROJ-7.md': '# PROJ-7: Old shape\n' }))

  const result = doctor(root)

  assert.match(result.stdout, /^ok {3}lint$/m)
  assert.equal(result.code, 0)
})

test('broken links are counted and the graph command is named', () => {
  const root = tree(acme({ 'repos/web.md': '# web\n\nSee [[concepts/missing]] and [[concepts/gone]].\n' }))

  const result = doctor(root)

  assert.match(result.stdout, /^FIX {2}links: 2 broken links; run context-central graph$/m)
  assert.equal(result.code, 1)
})

test('a registered repo with no folder is a fix', () => {
  const root = tree(acme({}, { repos: [...ACME_CONFIG.repos, { name: 'mobile' }, { name: 'batch', path: 'services/batch' }] }))

  const result = doctor(root)

  assert.match(result.stdout, /^FIX {2}repos: no folder at mobile, services\/batch; clone there, or take the entry out of estate\.json$/m)
  assert.equal(result.code, 1)
})

test('a checkout the map repository does not ignore is a fix', NEEDS_STAND_IN, () => {
  const root = tree(acme())

  const result = doctor(root, sandbox({ git: GIT_IGNORING_WEB_ONLY }))

  assert.match(result.stdout, /^FIX {2}git: api is not ignored; git add there could stage a checkout; add an allowlist \.gitignore$/m)
  assert.equal(result.code, 1)
})

test('checkouts the map repository ignores are fine', NEEDS_STAND_IN, () => {
  const root = tree(acme())

  const result = doctor(root, sandbox({ git: GIT_IGNORING_BOTH }))

  assert.match(result.stdout, /^ok {3}git$/m)
  assert.equal(result.code, 0)
})

test('a map inside a repository is not asked whether git ignores its repos', NEEDS_STAND_IN, () => {
  const root = tree(
    makeTree({
      '.context-central/estate.json': { contextCentral: 1, name: 'solo', repos: [{ name: 'api', path: 'packages/api' }] },
      'CLAUDE.md': '# Solo\n',
      'packages/api/README.md': '# api\n',
    }),
  )

  const result = doctor(root, sandbox({ git: GIT_IGNORING_WEB_ONLY }))

  assert.match(result.stdout, /^ok {3}git$/m)
  assert.equal(result.code, 0)
})

test('a repo that is the estate root itself is not expected to be ignored', NEEDS_STAND_IN, () => {
  const root = tree(acme({}, { repos: [{ name: 'web' }, { name: 'estate', path: '.' }] }))

  const result = doctor(root, sandbox({ git: GIT_IGNORING_WEB_ONLY }))

  assert.match(result.stdout, /^ok {3}git$/m)
  assert.equal(result.code, 0)
})

test('a repo folder that is not there is not asked about in git', NEEDS_STAND_IN, () => {
  const root = tree(acme({}, { repos: [...ACME_CONFIG.repos, { name: 'mobile' }] }))

  const result = doctor(root, sandbox({ git: GIT_IGNORING_WEB_ONLY }))

  assert.match(result.stdout, /^FIX {2}git: api is not ignored;/m)
})

test('real git is started by its bare name and asked which checkouts it ignores', () => {
  const root = tree(acme())
  const env = realGit()
  spawnSync('git', ['-C', root, 'init', '-q'], { env })

  const result = doctor(root, env)

  assert.equal(
    result.stdout.split('\n').find(line => line.includes(' git')),
    'FIX  git: web, api are not ignored; git add there could stage a checkout; add an allowlist .gitignore',
  )
  assert.equal(result.code, 1)
})

test('with no legacy hooks listed, the hooks check passes whatever the settings hold', () => {
  const root = tree(acme({ '.claude/settings.json': LEGACY_HOOK }))

  const result = doctor(root, sandbox({}, { '.claude/settings.json': legacyHookOf(root) }))

  assert.equal(hooksLine(result), 'ok   hooks')
  assert.equal(result.code, 0)
})

test('a legacy hook in the user settings that names this estate is a fix that names the file', () => {
  const root = tree(acme({}, LEGACY))
  const env = sandbox({}, { '.claude/settings.json': legacyHookOf(root) })

  const result = doctor(root, env)

  assert.equal(hooksLine(result), olderHookIn(join(env.HOME, '.claude/settings.json')))
  assert.equal(result.code, 1)
})

test('the user settings are read from the Claude config folder when one is set', () => {
  const root = tree(acme({}, LEGACY))
  const configDir = tree(makeTree({ 'settings.json': legacyHookOf(root) }))

  const result = doctor(root, { ...sandbox(), CLAUDE_CONFIG_DIR: configDir })

  assert.equal(hooksLine(result), olderHookIn(join(configDir, 'settings.json')))
})

test("a legacy hook in the estate's own settings is a fix wherever its command points", () => {
  const root = tree(acme({ '.claude/settings.local.json': LEGACY_HOOK }, LEGACY))

  const result = doctor(root)

  assert.equal(hooksLine(result), olderHookIn(join(root, '.claude/settings.local.json')))
  assert.equal(result.code, 1)
})

test("another estate's legacy hook in the user settings is left alone", () => {
  const root = tree(acme({}, LEGACY))

  const result = doctor(root, sandbox({}, { '.claude/settings.json': LEGACY_HOOK }))

  assert.equal(hooksLine(result), 'ok   hooks')
})

test('a legacy hook for a sibling folder whose name starts with this estate root is left alone', () => {
  const root = tree(acme({}, LEGACY))

  const result = doctor(root, sandbox({}, { '.claude/settings.json': legacyHookOf(`${root}-archive`) }))

  assert.equal(hooksLine(result), 'ok   hooks')
})

test('a legacy hook that names this estate through $HOME is a fix', () => {
  const home = tree(
    makeTree({
      'estates/acme/estate.json': { ...ACME_CONFIG, ...LEGACY, repos: [] },
      'estates/acme/CLAUDE.md': '# Acme estate\n',
      '.claude/settings.json': commandHook('node "$HOME/estates/acme" --hook old-resolver.mjs'),
    }),
  )

  const result = doctor(join(home, 'estates/acme'), { ...sandbox(), HOME: home })

  assert.equal(hooksLine(result), olderHookIn(join(home, '.claude/settings.json')))
})

test('a legacy hook that names this estate with backslashes all the way is a fix', BACKSLASHES, () => {
  const root = tree(acme({}, LEGACY))
  const env = sandbox({}, { '.claude/settings.json': commandHook(`node ${root}\\bin\\old-resolver.mjs --hook`) })

  assert.equal(hooksLine(doctor(root, env)), olderHookIn(join(env.HOME, '.claude/settings.json')))
})

test('a legacy hook that names this estate with forward slashes all the way is a fix', BACKSLASHES, () => {
  const root = tree(acme({}, LEGACY))
  const env = sandbox({}, { '.claude/settings.json': commandHook(`node ${root.replaceAll('\\', '/')}/bin/old-resolver.mjs --hook`) })

  assert.equal(hooksLine(doctor(root, env)), olderHookIn(join(env.HOME, '.claude/settings.json')))
})

test('a sibling folder is left alone whichever separator the hook command uses', BACKSLASHES, () => {
  const root = tree(acme({}, LEGACY))
  const written = [`node ${root}-archive\\bin\\old-resolver.mjs --hook`, `node ${root.replaceAll('\\', '/')}-archive/bin/old-resolver.mjs --hook`]

  for (const command of written) {
    assert.equal(hooksLine(doctor(root, sandbox({}, { '.claude/settings.json': commandHook(command) }))), 'ok   hooks')
  }
})

test('hooks that are not legacy hooks, and legacy names outside a hook command, are fine', () => {
  const root = tree(acme({ '.claude/settings.json': OTHER_HOOK }, LEGACY))

  const result = doctor(root, sandbox({}, { '.claude/settings.json': { model: `${root}/old-resolver.mjs`, ...OTHER_HOOK } }))

  assert.equal(hooksLine(result), 'ok   hooks')
  assert.equal(result.code, 0)
})

const OLDER = 'context-central@context-central'
const CURRENT = 'context-central@azamkhanuk'
const copiesLine = (result: Result) => result.stdout.split('\n').find(line => /^\S+ +copies\b/.test(line))
const forPerson = (version: string) => ({ scope: 'user', installPath: `/plugins/${version}`, version })
const forFolder = (folder: string) => ({ scope: 'local', projectPath: folder, installPath: '/plugins/0.13.0', version: '0.13.0' })
const BOTH_FOR_PERSON = { [OLDER]: [forPerson('0.13.0')], [CURRENT]: [forPerson('0.15.0')] }
const personWith = (plugins: { [id: string]: Json }, enabledPlugins: { [id: string]: boolean }) =>
  sandbox({}, { '.claude/plugins/installed_plugins.json': { version: 2, plugins }, '.claude/settings.json': { enabledPlugins } })
const twoCopies = (scope: string, folder = '') =>
  `FIX  copies: the plugin loads here as ${CURRENT} and ${OLDER}, so each hook runs twice; keep the copy you use and uninstall the other, so to keep ${CURRENT}: claude plugin uninstall ${OLDER} --scope ${scope}${folder && ` (from ${folder})`}`

test('two copies of the plugin installed and enabled for the person are a fix that says how to keep one', () => {
  const root = tree(acme())

  const result = doctor(root, personWith(BOTH_FOR_PERSON, { [OLDER]: true, [CURRENT]: true }))

  assert.equal(copiesLine(result), twoCopies('user'))
  assert.equal(result.code, 1)
})

test('a copy that is installed but not enabled, or is turned off in this folder, does not load', () => {
  const offHere = tree(acme({ '.claude/settings.json': { enabledPlugins: { [OLDER]: false } } }))

  assert.equal(copiesLine(doctor(tree(acme()), personWith(BOTH_FOR_PERSON, { [CURRENT]: true }))), 'ok   copies')
  assert.equal(copiesLine(doctor(offHere, personWith(BOTH_FOR_PERSON, { [OLDER]: true, [CURRENT]: true }))), 'ok   copies')
})

test('a copy installed for this folder loads and is uninstalled at its own scope', () => {
  const root = tree(acme({ '.claude/settings.local.json': { enabledPlugins: { [OLDER]: true } } }))

  assert.equal(copiesLine(doctor(root, personWith({ [OLDER]: [forFolder(root)], [CURRENT]: [forPerson('0.15.0')] }, { [CURRENT]: true }))), twoCopies('local', root))
})

test('a copy installed for another folder does not load here', () => {
  const root = tree(acme({ '.claude/settings.local.json': { enabledPlugins: { [OLDER]: true } } }))
  const elsewhere = tree(makeTree({ '.keep': '' }))

  assert.equal(copiesLine(doctor(root, personWith({ [OLDER]: [forFolder(elsewhere)], [CURRENT]: [forPerson('0.15.0')] }, { [CURRENT]: true }))), 'ok   copies')
})

test('a copy whose project folder is gone, or is not written as text, does not load here', () => {
  const root = tree(acme({ '.claude/settings.local.json': { enabledPlugins: { [OLDER]: true } } }))
  const at = (projectPath: Json) => personWith({ [OLDER]: [{ scope: 'local', projectPath, installPath: '/plugins/0.13.0', version: '0.13.0' }], [CURRENT]: [forPerson('0.15.0')] }, { [CURRENT]: true })

  assert.equal(copiesLine(doctor(root, at(join(root, 'gone')))), 'ok   copies')
  assert.equal(copiesLine(doctor(root, at(42))), 'ok   copies')
})

const OTHER_HOST_HEAD = '// User settings belong in settings.json.\n// This file is managed automatically.\n'
const otherHostCopy = (id: string, extra: { [key: string]: Json } = {}) => ({ name: id.split('@')[0], marketplace: id.split('@')[1], version: '0.22.0', cache_path: `/plugins/${id}`, enabled: true, ...extra })
const otherHostRecord = (installedPlugins: Json) => `${OTHER_HOST_HEAD}${JSON.stringify({ firstLaunchAt: '2026-01-15T12:00:00Z', installedPlugins }, null, 2)}\n`
const onOtherHost = (installedPlugins: Json, more: TreeFiles = {}) => sandbox({}, { '.copilot/config.json': otherHostRecord(installedPlugins), ...more })
const TWO_ON_OTHER_HOST = `the plugin loads on Copilot as ${CURRENT} and ${OLDER}, so each hook runs twice there; keep the copy you use and uninstall the other, so to keep ${CURRENT}: copilot plugin uninstall ${OLDER}`

test('two copies of the plugin that Copilot holds and has on are a fix that gives its own command for the one to drop, though its record opens with comment lines', () => {
  const root = tree(acme())

  const result = doctor(root, onOtherHost([otherHostCopy('other-plugin@some-market'), otherHostCopy(OLDER), otherHostCopy(CURRENT)]))

  assert.equal(copiesLine(result), `FIX  copies: ${TWO_ON_OTHER_HOST}`)
  assert.equal(result.code, 1)
})

test('one copy on each host is no fault, and neither is a second copy that Copilot has turned off', () => {
  const root = tree(acme())
  const oneEach = onOtherHost([otherHostCopy(CURRENT)], { '.claude/plugins/installed_plugins.json': { version: 2, plugins: { [CURRENT]: [forPerson('0.22.0')] } }, '.claude/settings.json': { enabledPlugins: { [CURRENT]: true } } })

  assert.equal(copiesLine(doctor(root, oneEach)), 'ok   copies')
  assert.equal(copiesLine(doctor(root, onOtherHost([otherHostCopy(OLDER, { enabled: false }), otherHostCopy(CURRENT)]))), 'ok   copies')
})

test('two copies on each host are one fix that says both, each with its own host command', () => {
  const root = tree(acme())
  const env = onOtherHost([otherHostCopy(CURRENT), otherHostCopy(OLDER)], { '.claude/plugins/installed_plugins.json': { version: 2, plugins: BOTH_FOR_PERSON }, '.claude/settings.json': { enabledPlugins: { [OLDER]: true, [CURRENT]: true } } })

  assert.equal(copiesLine(doctor(root, env)), `${twoCopies('user')}. And ${TWO_ON_OTHER_HOST}`)
})

test("Copilot's record is read from the folder its own variable names when one is set", () => {
  const home = tree(makeTree({ 'config.json': otherHostRecord([otherHostCopy(OLDER), otherHostCopy(CURRENT)]) }))

  assert.equal(copiesLine(doctor(tree(acme()), { ...sandbox(), COPILOT_HOME: home })), `FIX  copies: ${TWO_ON_OTHER_HOST}`)
})

test("a record of Copilot's that is not JSON, holds no list, or lists a copy with no name or no folder holds no copy", () => {
  const root = tree(acme())
  const nameless: Json[] = [{ marketplace: 'elsewhere', cache_path: '/plugins/a', enabled: true }, { cache_path: '/plugins/b', enabled: true }, { name: 'context-central', marketplace: 'elsewhere' }, { name: 'context-central', marketplace: 'another', cache_path: '' }, null, 7, otherHostCopy(CURRENT)]

  for (const record of ['{ not json', '{}\n', otherHostRecord('context-central'), otherHostRecord(nameless)]) {
    assert.equal(copiesLine(doctor(root, sandbox({}, { '.copilot/config.json': record }))), 'ok   copies', record)
  }
})

test("a copy on Copilot's record that does not say whether it is on counts as on", () => {
  const unsaid = (id: string) => ({ name: id.split('@')[0], marketplace: id.split('@')[1], cache_path: `/plugins/${id}` })

  assert.equal(copiesLine(doctor(tree(acme()), onOtherHost([unsaid(OLDER), unsaid(CURRENT)]))), `FIX  copies: ${TWO_ON_OTHER_HOST}`)
})

test("a record of Copilot's that opens with a byte-order mark is read as if it had none", () => {
  const record = `\uFEFF${JSON.stringify({ installedPlugins: [otherHostCopy(OLDER), otherHostCopy(CURRENT)] })}\n`

  assert.equal(copiesLine(doctor(tree(acme()), sandbox({}, { '.copilot/config.json': record }))), `FIX  copies: ${TWO_ON_OTHER_HOST}`)
})

test('one copy that Copilot recorded twice is one copy, and no fix', () => {
  assert.equal(copiesLine(doctor(tree(acme()), onOtherHost([otherHostCopy(CURRENT), otherHostCopy(CURRENT)]))), 'ok   copies')
})

test("a copy on Copilot's record under no marketplace counts beside one from a marketplace, and is dropped by its bare name", () => {
  const bare = { name: 'context-central', cache_path: '/plugins/direct', enabled: true }

  assert.equal(
    copiesLine(doctor(tree(acme()), onOtherHost([bare, otherHostCopy(CURRENT)]))),
    `FIX  copies: the plugin loads on Copilot as ${CURRENT} and context-central, so each hook runs twice there; keep the copy you use and uninstall the other, so to keep ${CURRENT}: copilot plugin uninstall context-central`,
  )
})

test("a marketplace's name that holds a line break is no part of a copy's id, so the row for copies stays one line", () => {
  const result = doctor(tree(acme()), onOtherHost([otherHostCopy(CURRENT, { marketplace: 'two\nlines' }), otherHostCopy(CURRENT)]))

  assert.equal(result.stdout.split('\n').filter(line => line.includes('lines')).length, 0)
  assert.equal(copiesLine(result), `FIX  copies: the plugin loads on Copilot as ${CURRENT} and context-central, so each hook runs twice there; keep the copy you use and uninstall the other, so to keep ${CURRENT}: copilot plugin uninstall context-central`)
})

test('three copies on Copilot are each named, with how often each hook runs and an uninstall for every copy but the kept one', () => {
  const FORK = 'context-central@globex'

  assert.equal(
    copiesLine(doctor(tree(acme()), onOtherHost([otherHostCopy(FORK), otherHostCopy(OLDER), otherHostCopy(CURRENT)]))),
    `FIX  copies: the plugin loads on Copilot as ${CURRENT}, ${OLDER} and ${FORK}, so each hook runs 3 times there; keep the copy you use and uninstall the others, so to keep ${CURRENT}: copilot plugin uninstall ${OLDER}, then copilot plugin uninstall ${FORK}`,
  )
})

test('the install record is read from the Claude config folder when one is set', () => {
  const configDir = tree(makeTree({ 'plugins/installed_plugins.json': { version: 2, plugins: BOTH_FOR_PERSON }, 'settings.json': { enabledPlugins: { [OLDER]: true, [CURRENT]: true } } }))

  assert.equal(copiesLine(doctor(tree(acme()), { ...sandbox(), CLAUDE_CONFIG_DIR: configDir })), twoCopies('user'))
})

test('an install record that is not JSON, or holds no plugins, holds no copy', () => {
  const root = tree(acme())
  const recordOf = (record: Json) => sandbox({}, { '.claude/plugins/installed_plugins.json': record, '.claude/settings.json': { enabledPlugins: { [OLDER]: true, [CURRENT]: true } } })

  assert.equal(copiesLine(doctor(root, recordOf('{ not json'))), 'ok   copies')
  assert.equal(copiesLine(doctor(root, recordOf({ version: 2, plugins: null }))), 'ok   copies')
})

test('three copies are each named, with how often each hook runs and an uninstall for every copy but the kept one', () => {
  const FORK = 'context-central@globex'
  const env = personWith({ ...BOTH_FOR_PERSON, [FORK]: [forPerson('0.12.0')] }, { [OLDER]: true, [CURRENT]: true, [FORK]: true })

  assert.equal(
    copiesLine(doctor(tree(acme()), env)),
    `FIX  copies: the plugin loads here as ${CURRENT}, ${OLDER} and ${FORK}, so each hook runs 3 times; keep the copy you use and uninstall the others, so to keep ${CURRENT}: claude plugin uninstall ${OLDER} --scope user, then claude plugin uninstall ${FORK} --scope user`,
  )
})

test('a copy installed both for the person and for this folder is uninstalled at both scopes', () => {
  const root = tree(acme())
  const env = personWith({ [OLDER]: [forPerson('0.13.0'), forFolder(root)], [CURRENT]: [forPerson('0.15.0')] }, { [OLDER]: true, [CURRENT]: true })

  assert.equal(copiesLine(doctor(root, env)), `${twoCopies('user')}, then claude plugin uninstall ${OLDER} --scope local (from ${root})`)
})

test('installs that are not a list, and an install that is not an object, hold no copy', () => {
  const root = tree(acme())
  const enabled = { [OLDER]: true, [CURRENT]: true }

  assert.equal(copiesLine(doctor(root, personWith({ [OLDER]: 'user', [CURRENT]: [forPerson('0.15.0')] }, enabled))), 'ok   copies')
  assert.equal(copiesLine(doctor(root, personWith({ [OLDER]: [null, 'user'], [CURRENT]: [forPerson('0.15.0')] }, enabled))), 'ok   copies')
})

test('a settings file that is not JSON, or a value that is not true or false, says nothing, and the next file is read', () => {
  const root = tree(acme({ '.claude/settings.local.json': '{ not json', '.claude/settings.json': { enabledPlugins: { [OLDER]: 'yes' } } }))
  const noList = tree(acme({ '.claude/settings.json': { enabledPlugins: null } }))

  assert.equal(copiesLine(doctor(root, personWith(BOTH_FOR_PERSON, { [OLDER]: true, [CURRENT]: true }))), twoCopies('user'))
  assert.equal(copiesLine(doctor(noList, personWith(BOTH_FOR_PERSON, { [OLDER]: true, [CURRENT]: true }))), twoCopies('user'))
})

test('a GitHub estate without gh on the path is noted, and is no fault', () => {
  const root = tree(acme({}, GITHUB))

  const result = doctor(root)

  assert.equal(connectionsLine(result), 'note connections: github is not reached here: gh is not on PATH; install the GitHub CLI and sign in with "gh auth login"')
  assert.equal(result.code, 0)
})

test('a GitHub tracker without gh on the path is noted as well', () => {
  const root = tree(acme({}, { tracker: { type: 'github' } }))

  assert.equal(connectionsLine(doctor(root)), 'note connections: github is not reached here: gh is not on PATH; install the GitHub CLI and sign in with "gh auth login"')
})

test('a GitHub estate with gh on the path is fine', NEEDS_STAND_IN, () => {
  const root = tree(acme({}, GITHUB))

  const result = doctor(root, sandbox({ gh: GH_PRESENT }))

  assert.match(result.stdout, /^ok {3}connections$/m)
  assert.equal(result.code, 0)
})

test('a GitHub estate with gh.exe on the path is fine', EXE_NAMES, () => {
  const root = tree(acme({}, GITHUB))

  const result = doctor(root, { ...sandbox(), PATH: tree(makeTree({ 'gh.exe': '' })) })

  assert.match(result.stdout, /^ok {3}connections$/m)
  assert.equal(result.code, 0)
})

test('the configured gh account being the active one is fine', NEEDS_STAND_IN, () => {
  const root = tree(acme({}, GITHUB_AS_BOT))

  const result = doctor(root, sandbox({ gh: GH_ACTIVE_ACME_BOT }))

  assert.match(result.stdout, /^ok {3}connections$/m)
  assert.equal(result.code, 0)
})

test('a pinned gh account that gh neither runs as nor holds is a fix that says how to sign it in and put the other back', NEEDS_STAND_IN, () => {
  const root = tree(acme({}, GITHUB_AS_BOT))

  const result = doctor(root, sandbox({ gh: GH_ACTIVE_SOMEONE_ELSE }))

  assert.equal(connectionsLine(result), `FIX  connections: github is pinned to acme-bot, and gh does not run as it here; ${signInAs('acme-bot')}`)
  assert.equal(result.code, 1)
})

test('a pinned gh account that gh holds while another is active is a note, and no fault', NEEDS_STAND_IN, () => {
  const root = tree(acme({}, GITHUB_AS_BOT))

  const result = doctor(root, sandbox({ gh: GH_HOLDS_ACME_BOT }))

  assert.equal(connectionsLine(result), `note connections: fetch reads github as acme-bot while someone-else is active; ${RUN_AS_ACME_BOT}`)
  assert.equal(result.code, 0)
})

test('with the network cut, gh names nobody as logged in, and the pinned account it holds is still a note', NEEDS_STAND_IN, () => {
  const root = tree(acme({}, GITHUB_AS_BOT))

  const result = doctor(root, sandbox({ gh: GH_WITH_THE_NETWORK_CUT }))

  assert.equal(connectionsLine(result), `note connections: fetch reads github as acme-bot; ${RUN_AS_ACME_BOT}`)
  assert.equal(result.code, 0)
})

test('of two connections pinned to two accounts, the one gh runs as is passed over and the one it holds is noted', NEEDS_STAND_IN, () => {
  const connections = { code: { holds: 'pull-requests', preset: 'github', account: 'acme-bot' }, issues: { holds: 'tickets', preset: 'github', account: 'someone-else' } }
  const root = tree(acme({}, { connections }))

  const result = doctor(root, sandbox({ gh: GH_HOLDS_ACME_BOT }))

  assert.equal(connectionsLine(result), `note connections: fetch reads code as acme-bot while someone-else is active; ${RUN_AS_ACME_BOT}`)
  assert.equal(result.code, 0)
})

test('two pinned accounts that gh cannot run as are one fix that names both connections', NEEDS_STAND_IN, () => {
  const connections = { code: { holds: 'pull-requests', preset: 'github', account: 'acme-deploy' }, issues: { holds: 'tickets', preset: 'github', account: 'acme-ops' } }
  const root = tree(acme({}, { connections }))

  const result = doctor(root, sandbox({ gh: GH_ACTIVE_SOMEONE_ELSE }))

  assert.equal(
    connectionsLine(result),
    `FIX  connections: code is pinned to acme-deploy, and gh does not run as it here; ${signInAs('acme-deploy')}; issues is pinned to acme-ops, and gh does not run as it here; ${signInAs('acme-ops')}`,
  )
  assert.equal(result.code, 1)
})

test('the gh account matches whatever its letter case', NEEDS_STAND_IN, () => {
  const root = tree(acme({}, { ...NO_TRACKER, codeHost: { type: 'github', ghUser: 'Acme-Bot' } }))

  const result = doctor(root, sandbox({ gh: GH_ACTIVE_ACME_BOT }))

  assert.match(result.stdout, /^ok {3}connections$/m)
})

test('a gh from before account switching, logged in as the configured account, is fine', NEEDS_STAND_IN, () => {
  const root = tree(acme({}, GITHUB_AS_BOT))

  const result = doctor(root, sandbox({ gh: GH_BEFORE_ACCOUNT_SWITCHING }))

  assert.match(result.stdout, /^ok {3}connections$/m)
})

test('a gh from before account switching, logged in as someone else, is a fix', NEEDS_STAND_IN, () => {
  const root = tree(acme({}, { codeHost: { type: 'github', ghUser: 'acme-deploy' } }))

  const result = doctor(root, sandbox({ gh: GH_BEFORE_ACCOUNT_SWITCHING }))

  assert.match(result.stdout, /^FIX {2}connections: github is pinned to acme-deploy, and gh does not run as it here; sign acme-deploy in with gh auth login;/m)
})

test('a gh account in the config is a GitHub connection even when no code host type is given', () => {
  const root = tree(acme({}, { ...NO_TRACKER, codeHost: { ghUser: 'acme-bot' } }))

  const result = doctor(root)

  assert.equal(connectionsLine(result), 'note connections: github is not reached here: gh is not on PATH; install the GitHub CLI and sign in with "gh auth login"')
  assert.equal(result.code, 0)
})

test('a map that records no connection is told that one is recommended, as a note', () => {
  const result = doctor(tree(acme({}, NO_TRACKER)))

  assert.equal(connectionsLine(result), 'note connections: none is recorded; the plugin works without one, and one is recommended so that a session can read the ticket or the pull request behind the work')
  assert.equal(result.code, 0)
})

test('a connection reached by a server, by its own command or by hand needs nothing on the path', () => {
  const connections = { desk: { holds: 'tickets', server: 'issues' }, forge: { holds: 'pull-requests', commands: { read: ['forge', 'show', '{id}'] } }, notes: { holds: 'meetings', how: 'Ask in the channel.' }, wiki: { holds: 'documents' } }

  assert.equal(connectionsLine(doctor(tree(acme({}, { connections })))), 'ok   connections')
})

test('a preset name this version does not carry is noted', () => {
  const result = doctor(tree(acme({}, { connections: { desk: { holds: 'tickets', preset: 'no-such-desk', server: 'issues' } } })))

  assert.equal(connectionsLine(result), 'note connections: desk names the preset no-such-desk, which this version does not carry')
  assert.equal(result.code, 0)
})

test('an old map whose tracker has a route written down is reached by it, and nothing is noted', () => {
  const result = doctor(tree(acme({}, { tracker: { type: 'jira', keyPatterns: ['PROJ-\\d+'], route: { via: 'the tracker server' } } })))

  assert.equal(connectionsLine(result), 'ok   connections')
})

test('an old map whose tracker has a preset and no other way is noted where its tool is missing', () => {
  const result = doctor(tree(acme()))

  assert.equal(connectionsLine(result), 'note connections: jira is not reached here: acli is not on PATH; install the Atlassian CLI and sign in with "acli jira auth login"')
  assert.equal(result.code, 0)
})

test('a registered repo path that holds a file, not a folder, is a fix', () => {
  const root = tree(acme({ mobile: 'not a checkout\n' }, { repos: [...ACME_CONFIG.repos, { name: 'mobile' }] }))

  const result = doctor(root)

  assert.match(result.stdout, /^FIX {2}repos: no folder at mobile;/m)
})

test('an estate that is not a git repository passes the git check', NEEDS_STAND_IN, () => {
  const root = tree(acme())

  const result = doctor(root, sandbox({ git: GIT_OUTSIDE_A_REPOSITORY }))

  assert.match(result.stdout, /^ok {3}git$/m)
  assert.equal(result.code, 0)
})

test('a hub path that is a folder is a fix, not a crash', () => {
  const root = tree(acme({ 'guide/readme.md': '# Guide\n' }, { hub: 'guide' }))

  const result = doctor(root)

  assert.match(result.stdout, /^FIX {2}hub: guide does not exist;/m)
  assert.match(result.stdout, /^FIX {2}lint: 1 error; run context-central lint$/m)
  assert.equal(result.stderr, '')
})

test('json lists every check with its fix and its note, and with no git on the PATH the seven rows that ask git carry that as their note', () => {
  const root = tree(acme({}, GITHUB))

  const result = doctor(root, sandbox(), '--json')

  assert.deepEqual(JSON.parse(result.stdout) as unknown, [
    { check: 'node', ok: true, fix: null, note: null },
    { check: 'config', ok: true, fix: null, note: null },
    { check: 'hub', ok: true, fix: null, note: null },
    { check: 'lint', ok: true, fix: null, note: null },
    { check: 'links', ok: true, fix: null, note: null },
    { check: 'repos', ok: true, fix: null, note: null },
    { check: 'signposts', ok: true, fix: null, note: NOT_CHECKED },
    { check: 'git', ok: true, fix: null, note: NOT_CHECKED },
    { check: 'notes', ok: true, fix: null, note: NOT_CHECKED },
    { check: 'evidence', ok: true, fix: null, note: NOT_CHECKED },
    { check: 'worktrees', ok: true, fix: null, note: NOT_CHECKED },
    { check: 'proof', ok: true, fix: null, note: NOT_CHECKED },
    { check: 'standards', ok: true, fix: null, note: NOT_CHECKED },
    { check: 'hooks', ok: true, fix: null, note: null },
    { check: 'copies', ok: true, fix: null, note: null },
    { check: 'connections', ok: true, fix: null, note: 'github is not reached here: gh is not on PATH; install the GitHub CLI and sign in with "gh auth login"' },
  ])
  assert.equal(result.code, 0)
})

const TRACE = 'work/PROJ-12/evidence/2026-01-14-trace.json'
const NO_REPOS = { repos: [] }

function repository(files: TreeFiles, config: { [key: string]: Json } = {}) {
  const root = tree(acme(files, { ...NO_REPOS, ...config }))
  const env = realGit()
  spawnSync('git', ['-C', root, 'init', '-q'], { env })
  return { root, env }
}

const evidenceLine = (result: Result) => result.stdout.split('\n').find(line => line.includes(' evidence'))

test('evidence set to stay out of git that git does not ignore is a fix naming both ways out', () => {
  const { root, env } = repository({ [ACME_SHOT]: 'x' })

  const result = doctor(root, env)

  assert.equal(
    evidenceLine(result),
    `FIX  evidence: evidence is set to stay out of git and git does not ignore ${ACME_SHOT}; ignore /work/*/evidence/ in the map's .gitignore, or set "evidence.commit" to true in estate.json`,
  )
  assert.equal(result.code, 1)
})

test('evidence set to be committed that git ignores is a fix that names the first file and counts the rest', () => {
  const { root, env } = repository({ [ACME_SHOT]: 'x', [TRACE]: 'x', 'work/PROJ-13/evidence/kept.png': 'x', '.gitignore': '/work/PROJ-12/evidence/\n' }, { evidence: { commit: true } })

  const result = doctor(root, env)

  assert.equal(
    evidenceLine(result),
    `FIX  evidence: evidence is set to be committed and git ignores ${ACME_SHOT} and 1 more; take out the ignore rule, or set "evidence.commit" to false in estate.json`,
  )
  assert.equal(result.code, 1)
})

test('evidence passes when git and the setting agree', () => {
  const kept = repository({ [ACME_SHOT]: 'x', [TRACE]: 'x' }, { evidence: { commit: true } })
  const left = repository({ [ACME_SHOT]: 'x', [TRACE]: 'x', '.gitignore': '/work/*/evidence/\n' })

  for (const { root, env } of [kept, left]) {
    const result = doctor(root, env)

    assert.equal(evidenceLine(result), 'ok   evidence')
    assert.equal(result.code, 0)
  }
})

test('evidence passes where the map is not in a git work tree, and where there is no evidence', () => {
  const outside = tree(acme({ [ACME_SHOT]: 'x' }, NO_REPOS))
  const none = repository({})

  assert.equal(evidenceLine(doctor(outside, realGit())), 'ok   evidence')
  assert.equal(evidenceLine(doctor(none.root, none.env)), 'ok   evidence')
})

test('an inner map is asked about its evidence too, and the ignore file init writes for it settles it', () => {
  const root = tree(
    makeTree({
      'answers.json': { layout: 'inner', git: true, config: { name: 'acme' } },
      '.context-central/estate.json': { contextCentral: 1, name: 'acme' },
      [`.context-central/${ACME_SHOT}`]: 'x',
    }),
  )
  const env = realGit()
  spawnSync('git', ['-C', root, 'init', '-q'], { env })

  const before = doctor(root, env)
  run(['init', '--from', 'answers.json'], { cwd: root })
  const after = doctor(root, env)

  assert.match(evidenceLine(before) ?? '', new RegExp(`^FIX  evidence: evidence is set to stay out of git and git does not ignore ${ACME_SHOT.replaceAll('.', '\\.')}; `))
  assert.equal(evidenceLine(after), 'ok   evidence')
})

test('evidence that git already tracks is a fix that says to take it out of the index, not to ignore it again', () => {
  const { root, env } = repository({ [ACME_SHOT]: 'x', [TRACE]: 'x', '.gitignore': '/work/*/evidence/\n' })
  spawnSync('git', ['-C', root, 'add', '-f', ACME_SHOT], { env })

  const result = doctor(root, env)

  assert.equal(
    evidenceLine(result),
    `FIX  evidence: evidence is set to stay out of git and git already tracks ${ACME_SHOT}; run git rm --cached on it, or set "evidence.commit" to true in estate.json`,
  )
  assert.equal(result.code, 1)
})

test('tracked evidence with no ignore rule is first told to ignore the folder, and several tracked files are counted', () => {
  const unruled = repository({ [ACME_SHOT]: 'x' })
  const ruled = repository({ [ACME_SHOT]: 'x', [TRACE]: 'x', '.gitignore': '/work/*/evidence/\n' })
  spawnSync('git', ['-C', unruled.root, 'add', '-f', ACME_SHOT], { env: unruled.env })
  spawnSync('git', ['-C', ruled.root, 'add', '-f', ACME_SHOT, TRACE], { env: ruled.env })

  assert.match(evidenceLine(doctor(unruled.root, unruled.env)) ?? '', /git does not ignore work\/PROJ-12\/evidence\/2026-01-14-limit-reached\.png; ignore \/work\/\*\/evidence\/ in the map's \.gitignore/)
  assert.equal(
    evidenceLine(doctor(ruled.root, ruled.env)),
    `FIX  evidence: evidence is set to stay out of git and git already tracks ${ACME_SHOT} and 1 more; run git rm --cached on each, or set "evidence.commit" to true in estate.json`,
  )
})

const KEPT = '/*\n!/.gitignore\n!/estate.json\n!/CLAUDE.md\n!/repos/\n!/concepts/\n!/edges/\n'
const notesLine = (result: Result) => result.stdout.split('\n').find(line => line.includes(' notes'))

test('a note folder git ignores, in a map git otherwise keeps, is a fix that names the folder', () => {
  const { root, env } = repository({ '.gitignore': `${KEPT}!/work/\n`, 'standards/api.md': '# api\n' })

  const result = doctor(root, env)

  assert.equal(notesLine(result), "FIX  notes: git ignores standards/ while it keeps the rest of the map, so notes there are never committed; allow it in the map's .gitignore")
  assert.equal(result.code, 1)
})

test('several ignored note folders are named together', () => {
  const { root, env } = repository({ '.gitignore': KEPT, 'standards/api.md': '# api\n' })

  assert.equal(notesLine(doctor(root, env)), "FIX  notes: git ignores standards/, work/ while it keeps the rest of the map, so notes there are never committed; allow them in the map's .gitignore")
})

test('note folders that git keeps pass, and so does a folder the map does not have yet', () => {
  const { root, env } = repository({ '.gitignore': `${KEPT}!/work/\n` })
  const allowed = repository({ '.gitignore': `${KEPT}!/work/\n!/standards/\n`, 'standards/api.md': '# api\n' })

  assert.equal(notesLine(doctor(root, env)), 'ok   notes')
  assert.equal(notesLine(doctor(allowed.root, allowed.env)), 'ok   notes')
})

test('a map that git ignores as a whole is not asked about its note folders', () => {
  const { root, env } = repository({ '.gitignore': '/*\n', 'standards/api.md': '# api\n' })

  assert.equal(notesLine(doctor(root, env)), 'ok   notes')
})

test('a map made before standards was a kind of note, and kept in git, is told its new folder is ignored', () => {
  const answers = { layout: 'root', git: true, config: { name: 'acme', nodeDirs: ['repos', 'areas', 'concepts', 'edges', 'decisions', 'docs', 'log', 'work'] } }
  const root = tree(makeTree({ 'answers.json': answers }))
  const env = realGit()
  run(['init', '--from', 'answers.json'], { cwd: root, env })
  spawnSync('git', ['-C', root, 'init', '-q'], { env })
  const upgraded = JSON.parse(readFileSync(join(root, 'estate.json'), 'utf8')) as { [key: string]: Json }
  delete upgraded.nodeDirs
  writeFileSync(join(root, 'estate.json'), JSON.stringify(upgraded))
  run(['note', '--new', 'standards/api'], { cwd: root, env })

  assert.equal(notesLine(doctor(root, env)), "FIX  notes: git ignores standards/ while it keeps the rest of the map, so notes there are never committed; allow it in the map's .gitignore")
})

test('a note folder the map ignores by name is the estate\'s choice, not a fix', () => {
  const { root, env } = repository({ '.gitignore': '/work/\n/standards/*\n', 'standards/api.md': '# api\n' })

  assert.equal(notesLine(doctor(root, env)), 'ok   notes')
})

test('an inner map with an allow-list that leaves a note folder out is told so', () => {
  const root = tree(makeTree({
    '.context-central/estate.json': { contextCentral: 1, name: 'acme' },
    '.context-central/.gitignore': '/*\n!/.gitignore\n!/estate.json\n!/repos/\n',
    '.context-central/repos/app.md': '# app\n',
    '.context-central/standards/app.md': '# app\n',
    'CLAUDE.md': '# Acme\n',
  }))
  const env = realGit()
  spawnSync('git', ['-C', root, 'init', '-q'], { env })

  assert.equal(notesLine(doctor(root, env)), "FIX  notes: git ignores standards/ while it keeps the rest of the map, so notes there are never committed; allow it in the map's .gitignore")
})

test('a node folder named with a closing slash is printed with one', () => {
  const { root, env } = repository({ '.gitignore': KEPT, 'standards/api.md': '# api\n' }, { nodeDirs: ['repos', 'concepts', 'edges', 'standards/', 'work'] })

  assert.match(notesLine(doctor(root, env)) ?? '', /^FIX {2}notes: git ignores standards\/, work\/ while/)
})

const MAP = '.context-central'
const worktreesLine = (made: Checkout, cwd: string) => doctor(cwd, { ...made.env, PATH: process.env.PATH, HOME: made.base }).stdout.split('\n').find(line => line.includes(' worktrees'))

function soloWithWorkTree(made = solo()) {
  tree(made.base)
  return { ...made, inside: workTree(made, join(made.main, '.claude', 'worktrees', 'limit')) }
}

function writeIn(root: string, rel: string, text: string) {
  mkdirSync(dirname(join(root, MAP, rel)), { recursive: true })
  writeFileSync(join(root, MAP, rel), text)
}

function withTwoDrafts() {
  const made = soloWithWorkTree()
  writeIn(made.inside, 'work/PROJ-12/SPEC.md', '# Spec\n')
  writeIn(made.inside, 'concepts/limits.md', '# Limits\n')
  return { ...made, line: `FIX  worktrees: 2 drafts wait in ${made.inside}; run context-central take there` }
}

test('from the main checkout doctor names a work tree in which drafts wait, with how many, and exits 1', () => {
  const made = withTwoDrafts()

  assert.equal(worktreesLine(made, made.main), made.line)
  assert.equal(doctor(made.main, { ...made.env, PATH: process.env.PATH, HOME: made.base }).code, 1)
})

test('from the work tree itself doctor names it the same way', () => {
  const made = withTwoDrafts()

  assert.equal(worktreesLine(made, made.inside), made.line)
})

test('doctor names each work tree that has drafts, and says one draft waits where there is one', () => {
  const made = soloWithWorkTree()
  const second = workTree(made, join(made.base, 'solo-search'), 'work/search')
  writeIn(made.inside, 'work/PROJ-12/SPEC.md', '# Spec\n')
  writeIn(made.inside, 'concepts/limits.md', '# Limits\n')
  writeIn(second, 'concepts/search.md', '# Search\n')

  assert.equal(worktreesLine(made, made.main), `FIX  worktrees: 1 draft waits in ${second}; 2 drafts wait in ${made.inside}; run context-central take there`)
})

test('the work trees check passes for a checkout with no work tree', () => {
  const alone = solo()
  tree(alone.base)

  assert.equal(worktreesLine(alone, alone.main), 'ok   worktrees')
})

test('the work trees check passes with nothing waiting in a work tree', () => {
  const made = soloWithWorkTree()

  assert.equal(worktreesLine(made, made.main), 'ok   worktrees')
})

test("the work trees check passes where the only draft is the same as the map's file", () => {
  const made = soloWithWorkTree()
  run(['draft', SOLO_STATE], { cwd: made.inside, env: made.env })

  assert.equal(worktreesLine(made, made.main), 'ok   worktrees')
})

test('doctor says when the map itself sits in a work tree and git ignores it there', () => {
  const made = checkout({ '.gitignore': `${MAP}/\n`, 'CLAUDE.md': '# Solo\n' })
  tree(made.base)
  const inside = workTree(made, join(made.main, '.claude', 'worktrees', 'limit'))
  writeIn(inside, 'estate.json', JSON.stringify(SOLO_CONFIG))

  assert.equal(worktreesLine(made, inside), `FIX  worktrees: the map sits in a work tree, ${inside}, and git ignores it there, so it goes when the work tree is removed; set the map up in the main checkout, ${made.main}`)
})

test('a map that git tracks in a work tree passes the work trees check there', () => {
  const tracked = soloWithWorkTree(solo({ '.gitignore': 'node_modules/\n' }))

  assert.equal(worktreesLine(tracked, tracked.inside), 'ok   worktrees')
})

test("a map that git tracks, changed in a work tree's own checkout of it, is no drafts to doctor in the main checkout", () => {
  const tracked = soloWithWorkTree(solo({ '.gitignore': 'node_modules/\n' }))
  writeIn(tracked.inside, 'glossary.md', '# Glossary\n\n**Limit**: The most calls a client may make in a minute.\n')
  writeIn(tracked.inside, 'concepts/limits.md', '# Limits\n')

  assert.equal(worktreesLine(tracked, tracked.main), 'ok   worktrees')
})

test('a map in no git checkout passes the work trees check', () => {
  const outside = tree(acme())

  assert.equal(doctor(outside, realGit()).stdout.split('\n').find(line => line.includes(' worktrees')), 'ok   worktrees')
})

test('with no git on the PATH the work trees row says it was not checked, of a map that sits in a work tree as of any other', () => {
  const made = checkout({ '.gitignore': `${MAP}/\n`, 'CLAUDE.md': '# Solo\n' })
  tree(made.base)
  const inside = workTree(made, join(made.main, '.claude', 'worktrees', 'limit'))
  writeIn(inside, 'estate.json', JSON.stringify(SOLO_CONFIG))

  const result = doctor(inside, { ...made.env, PATH: tree(makeTree({})), HOME: made.base })

  assert.equal(result.stdout.split('\n').find(line => line.includes(' worktrees')), `note worktrees: ${NOT_CHECKED}`)
})

test('from inside a work tree that was moved by hand, doctor names it where drafts wait in it', () => {
  const made = solo()
  tree(made.base)
  const first = workTree(made, join(made.base, 'solo-limit'))
  const moved = join(made.base, 'elsewhere', 'solo-limit')
  mkdirSync(join(made.base, 'elsewhere'))
  renameSync(first, moved)
  writeIn(moved, 'concepts/limits.md', '# Limits\n')

  assert.equal(worktreesLine(made, moved), `FIX  worktrees: 1 draft waits in ${moved}; run context-central take there`)
})

test('doctor counts the items in flight whose proof is not whole in a note that names lint, and the note leaves its exit code at 0', () => {
  const made = solo({ '.context-central/work/PROJ-13/STATE.md': '---\nstatus: active\n---\n# PROJ-13\n' })
  tree(made.base)
  const env = { ...realGit(), ...made.env }
  const proved = (item: string) => run(['proof', item, '--check', './check.sh', '--exit', '0'], { cwd: made.main, env })
  const row = () => doctor(made.main, env).stdout.split('\n').find(line => line.includes(' proof'))
  proved('PROJ-12')
  proved('PROJ-13')

  const whole = row()
  writeFileSync(join(made.main, 'src/app.js'), 'export const limited = true\n')
  spawnSync('git', ['-C', made.main, '-c', 'user.name=Acme', '-c', 'user.email=acme@example.invalid', 'commit', '-q', '-am', 'second'], { env: { ...process.env, ...made.env } })
  const two = doctor(made.main, env)
  proved('PROJ-12')

  assert.equal(whole, 'ok   proof')
  assert.match(two.stdout, /^note proof: 2 items in flight lack proof; context-central lint names them$/m)
  assert.equal(two.code, 0)
  assert.equal(row(), 'note proof: 1 item in flight lacks proof; context-central lint names it')
})

test('doctor counts the standards notes that have a warning on their citations in a note that names lint, and the note leaves its exit code at 0', () => {
  const settings = { ...SOLO_CONFIG, repos: [{ name: 'solo', path: '.' }, { name: 'web', path: 'web' }, { name: 'docs', path: 'docs' }] }
  const made = solo({ '.context-central/estate.json': settings, 'web/page.js': 'export {}\n', 'docs/guide.md': '# Guide\n' })
  tree(made.base)
  const env = { ...realGit(), ...made.env }
  const head = spawnSync('git', ['-C', made.main, 'rev-parse', '--short', 'HEAD'], { env: { ...process.env, ...made.env }, encoding: 'utf8' }).stdout.trim()
  const noted = (repo: string, opening: string, rule: string) => writeIn(made.main, `standards/${repo}.md`, `# ${repo}\n\n${opening}\n\n## Code\n\n- ${rule}\n`)
  const row = () => doctor(made.main, env).stdout.split('\n').find(line => line.includes(' standards'))
  noted('solo', `Read at \`${head}\`.`, 'A module exports what it has, as `src/app.js:1`.')
  noted('web', `Read at \`${head}\`.`, 'A page is one module, as `web/page.js:1`.')
  noted('docs', `Read at \`${head}\`.`, 'The guide has one heading, as `docs/guide.md:1`.')

  const none = row()
  writeFileSync(join(made.main, 'src/app.js'), 'export const limited = true\n')
  spawnSync('git', ['-C', made.main, '-c', 'user.name=Acme', '-c', 'user.email=acme@example.invalid', 'commit', '-q', '-am', 'second'], { env: { ...process.env, ...made.env } })
  const one = row()
  noted('web', 'Read at no commit.', 'A page is one module, as `web/page.js:1`.')
  const two = doctor(made.main, env)

  assert.equal(none, 'ok   standards')
  assert.equal(one, 'note standards: 1 standards note has a warning on its citations; context-central lint names it')
  assert.match(two.stdout, /^note standards: 2 standards notes have a warning on their citations; context-central lint names them$/m)
  assert.match(two.stdout, /^ok {3}lint$/m)
  assert.equal(two.code, 0)
})

test('a standards note with a warning of each kind is counted once, and doctor reads a note once for its lint row and its standards row', NEEDS_STAND_IN, () => {
  const made = solo()
  tree(made.base)
  const real = process.env.PATH ?? ''
  const { PATH: counting } = sandbox({ git: `echo "$*" >> "$0.log"\nPATH='${real}' exec git "$@"` })
  const env = { ...realGit(), ...made.env, PATH: counting }
  const head = spawnSync('git', ['-C', made.main, 'rev-parse', '--short', 'HEAD'], { env: { ...process.env, ...made.env }, encoding: 'utf8' }).stdout.trim()
  writeIn(made.main, 'standards/solo.md', `# solo\n\nRead at \`${head}\`.\n\n## Code\n\n- A module exports what it has, as \`src/app.js:1\`.\n- A limit is met at its edge, as \`src/app.js:1\` at \`0123abc\`.\n`)
  writeFileSync(join(made.main, 'src/app.js'), 'export const limited = true\n')
  spawnSync('git', ['-C', made.main, '-c', 'user.name=Acme', '-c', 'user.email=acme@example.invalid', 'commit', '-q', '-am', 'second'], { env: { ...process.env, ...made.env } })

  const result = doctor(made.main, env)

  assert.match(result.stdout, /^note standards: 1 standards note has a warning on its citations; context-central lint names it$/m)
  assert.equal(readFileSync(join(counting, 'git.log'), 'utf8').split('\n').filter(line => line === 'cat-file --batch --follow-symlinks').length, 1)
})

const missing = (repos: Json[], estate = tree(acme({}, { repos: [...ACME_CONFIG.repos, ...repos] }))) => ({ estate, line: doctor(estate).stdout.split('\n').find(line => line.includes(' repos')) })

test('a repo with no folder whose entry carries a plain remote gets the line that clones it there, to be run from the estate root', () => {
  const overHttps = missing([{ name: 'mobile', remote: 'https://git.example.com/acme/mobile.git' }])
  const overSsh = missing([{ name: 'batch', path: 'services/batch', remote: 'git@git.example.com:acme/batch.git' }])

  assert.equal(overHttps.line, `FIX  repos: no folder at mobile; from ${overHttps.estate} run git clone https://git.example.com/acme/mobile.git mobile, or take the entry out of estate.json`)
  assert.equal(overSsh.line, `FIX  repos: no folder at services/batch; from ${overSsh.estate} run git clone git@git.example.com:acme/batch.git services/batch, or take the entry out of estate.json`)
  assert.equal(doctor(overHttps.estate).code, 1)
})

test('each further repo with a plain remote is one more clone in the line, and one with no remote is named after it', () => {
  const { estate, line } = missing([
    { name: 'mobile', remote: 'ssh://git@git.example.com:2222/acme/mobile.git' },
    { name: 'batch', path: 'services/batch' },
    { name: 'docs', remote: 'git://git.example.com/acme/docs.git' },
  ])

  assert.equal(line, `FIX  repos: no folder at mobile, services/batch, docs; from ${estate} run git clone ssh://git@git.example.com:2222/acme/mobile.git mobile, then git clone git://git.example.com/acme/docs.git docs; clone services/batch there, or take the entry out of estate.json`)
})

test('a remote that is not one plain address is named as unusable and never printed', () => {
  const NOT_PLAIN = [
    'https://someone:hunter2@git.example.com/acme/mobile.git',
    'https://git.example.com/acme/mobile.git; rm -rf ~',
    'https://git.example.com/acme/my mobile.git',
    "https://git.example.com/acme/mobile'.git",
    'https://git.example.com/acme/$(whoami).git',
    '--upload-pack=touch /tmp/x',
    '-oProxyCommand=x@git.example.com:acme/mobile.git',
    '../mobile.git',
    'file:///srv/git/mobile.git',
    '',
  ]

  for (const remote of NOT_PLAIN) {
    const { line } = missing([{ name: 'mobile', remote }])

    assert.equal(line, 'FIX  repos: no folder at mobile; the remote recorded for mobile is not one plain address; clone there, or take the entry out of estate.json', remote)
  }
  assert.equal(missing([{ name: 'mobile', remote: ['https://git.example.com/acme/mobile.git'] }]).line, 'FIX  repos: no folder at mobile; the remote recorded for mobile is not one plain address; clone there, or take the entry out of estate.json')
})

test('a plain remote is not put in a command where the path of its repo is not plain, and the folder is to be cloned by hand', () => {
  const { line } = missing([{ name: 'mobile', path: 'apps/my mobile', remote: 'https://git.example.com/acme/mobile.git' }])

  assert.equal(line, 'FIX  repos: no folder at apps/my mobile; clone there, or take the entry out of estate.json')
})

test('a repo whose folder is there is not told to clone, whatever its remote', () => {
  const estate = tree(acme({}, { repos: [{ name: 'web', remote: 'https://someone:hunter2@git.example.com/acme/web.git' }, { name: 'api', remote: 'https://git.example.com/acme/api.git' }] }))

  assert.match(doctor(estate).stdout, /^ok {3}repos$/m)
  assert.deepEqual((JSON.parse(run(['config', '--get', 'repos'], { cwd: estate }).stdout) as { remote: string }[]).map(repo => repo.remote), ['https://someone:hunter2@git.example.com/acme/web.git', 'https://git.example.com/acme/api.git'])
})
