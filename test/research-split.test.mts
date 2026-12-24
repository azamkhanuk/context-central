import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { acme, disposable, git, makeTree, notOnWindows, run, solo, together, workTree } from './helpers.mts'
import type { Checkout, Json, TreeFiles } from './helpers.mts'

const tree = disposable()

const NAME = 'gateway-limits'
const DIR = 'research/gateway-limits'
const SHEET = `${DIR}/index.md`
const PAGE = `${DIR}/facts-limits.md`
const LOG = `${DIR}/log.md`
const USAGE = 'expected one of: new <name> [--title <title>] [--item <item>] [--json], open <name> [--json], moved <name> [--json], split <name> <subject> <fact>..., handover <name> <folder> [--without <kind>]... [--reading]'
const HOW_IT_READS = 'it has to read - [facts-limits.md](facts-limits.md): F1 to F5 and F8, on limits'
const BY_MODE = process.getuid?.() === 0 ? { skip: 'root writes a file whatever its mode' } : notOnWindows('a file on Windows is not closed to writing by its mode in the same way')
const LINKS = notOnWindows('symlinks need a right most Windows accounts lack')

const HEAD = ['---', 'research: gateway-limits', 'title: How the gateway limits a shop', '---', '# How the gateway limits a shop', '']
const F1 = ['- **F1** `verified` A client has 100 calls a minute.', '  - Source: https://example.com/limits']
const F2 = ['- **F2** `inferred` An export has the same limit.', '  - From: F1']
const F4 = ['- **F4** `verified` `disputed` The limit is 100 calls by one source and 60 by the other.', '  - Source: https://example.com/limits: 100', '', '    The page says so twice.', '\t- Source: https://example.com/old: 60  ']
const F5 = ['- **F5** `verified` The gateway retries a failed call three times.', '  - Source: https://example.com/retries', '  - Supersedes F3, 2026-01-14: the count was raised from two.']
const F8 = ['- **F8** `verified` The limiter is one file.', '  - Source: `src/app.js:1` at `abc1234`']
const F3 = ['- **F3** `verified` The gateway retries a failed call twice.', '  - Source: https://example.com/pr/88']
const NEW_PAGE = ['# How the gateway limits a shop: limits', '', 'The facts here came from [the fact sheet](index.md) word for word, and the sheet lists their numbers.', '']

const text = (...lines: string[]) => [...lines, ''].join('\n')
const sheetOf = (...facts: string[]) => text(...HEAD, '## Facts', '', ...facts, '', '## Sources', '', '- [01-a.md](sources/01-a.md): web')
const listing = (numbers: string, words = 'on limits', file = 'facts-limits.md') => `- [${file}](${file}): ${numbers}, ${words}`
const EVERY_FORM = sheetOf(...F1, ...F2, ...F4, ...F5, ...F8)
const LOGGED = text('# The log', '', '## Round 1, 2026-01-13', '', '- Stopped: every question was answered', '', '### Superseded', '', ...F3)
const filled = (files: TreeFiles = {}, settings: { [key: string]: Json } = {}) => tree(acme({ [SHEET]: EVERY_FORM, [LOG]: LOGGED, [`${DIR}/sources/01-a.md`]: '# A\n', ...files }, settings))
const read = (root: string, rel: string) => readFileSync(join(root, rel), 'utf8')
const split = (cwd: string, ...args: string[]) => run(['research', 'split', NAME, ...args], { cwd })
const size = (content: string, limit = '16 KB') => `sheet: ${Buffer.byteLength(content)} B of ${limit}`
const said = (...lines: string[]) => ({ code: 0, stdout: text(...lines), stderr: '' })
const refused = (why: string, code = 1) => ({ code, stdout: '', stderr: `context-central research: ${why}\n` })
const made = (one: Checkout) => (tree(one.base), one)

function everyFile(root: string) {
  return Object.fromEntries(
    readdirSync(join(root, DIR), { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile())
      .map(entry => join(entry.parentPath, entry.name))
      .map(path => [path, readFileSync(path, 'latin1')]),
  )
}

function changesNothing(root: string, ...args: string[]) {
  const before = everyFile(root)
  const result = split(root, ...args)
  assert.deepEqual(everyFile(root), before, args.join(' '))
  return result
}

test('facts of every form are moved from the sheet to a new page byte for byte, and the sheet lists the page with their numbers', () => {
  const root = filled()

  const result = split(root, 'limits', 'F1-F4', 'F8')

  const sheet = sheetOf(listing('F1, F2, F4 and F8'), ...F5)
  assert.equal(read(root, PAGE), text(...NEW_PAGE, ...F1, ...F2, ...F4, ...F8))
  assert.equal(read(root, SHEET), sheet)
  assert.deepEqual(result, said(`moved 4 facts to ${PAGE}: F1, F2, F4 and F8`, 'passed over, since the sheet does not hold them: F3', `${size(sheet)}, and 1 page by subject`))
})

test('the facts are counted and listed the same before and after they are moved, and lint and graph have nothing new to say of the folder', () => {
  const one = made(solo({ [`.context-central/${SHEET}`]: EVERY_FORM, [`.context-central/${LOG}`]: LOGGED, [`.context-central/${DIR}/sources/01-a.md`]: '# A\n' }))
  const map = join(one.main, '.context-central')
  const head = git(one, one.main, 'rev-parse', '--short=7', 'HEAD').stdout.trim()
  writeFileSync(join(map, SHEET), EVERY_FORM.replace('abc1234', head))
  const asked = (...args: string[]) => run(args, { cwd: one.main, env: one.env })
  const lines = (label: string) => asked('research', 'open', NAME).stdout.split('\n').find(line => line.startsWith(label))
  const seen = () => ({ facts: lines('facts:'), rounds: lines('rounds:'), moved: asked('research', 'moved', NAME), lint: asked('lint'), graph: asked('graph').stdout.split('\n').filter(line => line.includes(DIR)) })
  const before = seen()

  assert.equal(asked('research', 'split', NAME, 'limits', 'F1-F8').code, 0)

  assert.deepEqual(seen(), before)
  assert.equal(before.facts, 'facts: 5 stand, 1 superseded; the next is F9')
  assert.equal(before.moved.stdout, 'The one fact that cites a line of a repo has not moved since the commit it was read at.\n')
  assert.deepEqual(before.lint, { code: 0, stdout: 'ok\n', stderr: '' })
  assert.deepEqual(before.graph, [`ORPHAN ${SHEET}`, `ORPHAN ${LOG}`])
  assert.ok(asked('resolve', NAME).stdout.includes('facts of the research, a page by subject'))
})

test("a subject of more than one word is written with spaces in the new page's heading, as it is on the sheet", () => {
  const root = filled()

  split(root, 'rate-limits', 'F1')

  assert.equal(read(root, `${DIR}/facts-rate-limits.md`).split('\n')[0], '# How the gateway limits a shop: rate limits')
  assert.ok(read(root, SHEET).includes('- [facts-rate-limits.md](facts-rate-limits.md): F1, on rate limits\n'))
})

test('a second split goes straight after the last fact of the page, and the words after the numbers of its line are kept', () => {
  const root = filled({ [SHEET]: sheetOf(listing('F1', 'on how much a shop may ask, and when'), ...F2, ...F4, ...F5), [PAGE]: text(...NEW_PAGE, ...F1) })

  const result = split(root, 'limits', 'F4', 'F2')

  const sheet = sheetOf(listing('F1, F2 and F4', 'on how much a shop may ask, and when'), ...F5)
  assert.equal(read(root, PAGE), text(...NEW_PAGE, ...F1, ...F2, ...F4))
  assert.equal(read(root, SHEET), sheet)
  assert.deepEqual(result, said(`moved 2 facts to ${PAGE}: F2 and F4`, `${size(sheet)}, and 1 page by subject`))
})

test('a page made by hand keeps its headings and words, and takes the facts after its last one', () => {
  const words = ['# Limits, by hand', '', 'Words of my own.', '', '## Q1', '', ...F1, '', '## What I make of it', '', 'More words.']
  const root = filled({ [SHEET]: sheetOf(listing('F1', 'by hand'), ...F2, ...F4, ...F5), [PAGE]: text(...words) })

  assert.equal(split(root, 'limits', 'F2').code, 0)

  assert.equal(read(root, PAGE), text(...words.slice(0, 6), ...F1, ...F2, ...words.slice(8)))
  assert.equal(read(root, SHEET), sheetOf(listing('F1 and F2', 'by hand'), ...F4, ...F5))
})

test('a page that holds no fact takes the facts at its end after a blank line, whatever it ends with', () => {
  for (const [page, before] of [['# Limits\n\nWords.\n', '# Limits\n\nWords.\n\n'], ['# Limits\n\nWords.', '# Limits\n\nWords.\n\n'], ['# Limits\n\n', '# Limits\n\n'], ['', '']]) {
    const root = filled({ [PAGE]: page })

    assert.equal(split(root, 'limits', 'F1').code, 0, page)

    assert.equal(read(root, PAGE), before + text(...F1))
    assert.equal(read(root, SHEET), sheetOf(listing('F1'), ...F2, ...F4, ...F5, ...F8))
  }
})

test("the sheet's line names what the page holds, so a fact that left the page since is left out of it and one that opens as a fact and does not read as one is in it", () => {
  const unread = '- **F6** verified, with no marks'
  const root = filled({ [SHEET]: sheetOf(listing('F1 to F3'), ...F4, ...F5), [PAGE]: text(...NEW_PAGE, ...F2, unread) })

  assert.equal(split(root, 'limits', 'F4', 'F5').code, 0)

  assert.equal(read(root, PAGE), text(...NEW_PAGE, ...F2, unread, ...F4, ...F5))
  assert.equal(read(root, SHEET), sheetOf(listing('F2 and F4 to F6')))
})

test('a range with no end in sight moves every fact there is, and says which numbers it passed over', () => {
  const root = filled()

  const result = split(root, 'limits', 'F1-F999999999')

  const sheet = sheetOf(listing('F1, F2, F4, F5 and F8'))
  assert.equal(read(root, SHEET), sheet)
  assert.deepEqual(result, said(`moved 5 facts to ${PAGE}: F1, F2, F4, F5 and F8`, 'passed over, since the sheet does not hold them: F3, F6, F7 and F9 to F999999999', `${size(sheet)}, and 1 page by subject`))
})

test('a fact asked for twice is moved once', () => {
  const root = filled()

  const result = split(root, 'limits', 'F1-F2', 'F2', 'F1-F2', 'F1')

  assert.equal(result.stdout.split('\n')[0], `moved 2 facts to ${PAGE}: F1 and F2`)
  assert.equal(read(root, PAGE), text(...NEW_PAGE, ...F1, ...F2))
})

test('the same line run again is refused, and says that the facts are on the page by then', () => {
  const root = filled()
  assert.equal(split(root, 'limits', 'F1-F4').code, 0)

  assert.deepEqual(changesNothing(root, 'limits', 'F1-F4'), refused(`${SHEET} does not hold F1 to F4, so nothing was moved: F1, F2 and F4 are on facts-limits.md and F3 is in log.md`))
})

test('a sheet past its size is told how large it still is, in the words of research open', () => {
  const root = filled({}, { budgets: { researchSheetBytes: 100 } })

  const result = split(root, 'limits', 'F1')

  assert.equal(result.stdout.split('\n')[1], `sheet: ${Buffer.byteLength(read(root, SHEET))} B, past 100 B: its facts go to its 1 page by subject`)
  assert.ok(run(['research', 'open', NAME], { cwd: root }).stdout.includes(`${result.stdout.split('\n')[1]}\n`))
})

test('a new page is listed after the last page there is a line for, or at the top of the facts where there is none', () => {
  const others = [listing('F20 to F22', 'on retries', 'facts-retries.md'), '  and on what follows one', listing('F23', 'on cost', 'facts-cost.md')]
  const after = filled({ [SHEET]: sheetOf(...others, ...F1, ...F2) })
  const above = filled({ [SHEET]: text(...HEAD, '## Facts', 'What was found.', '', ...F1, '', ...F2, '', '### On exports', '', ...F4) })
  const empty = filled({ [SHEET]: text(...HEAD, '## Not reached', '', ...F1, '', '## Facts', '## Sources') })
  const last = filled({ [SHEET]: text(...HEAD, ...F1, '', '## Facts').trimEnd() })

  for (const root of [after, above, empty, last]) assert.equal(split(root, 'limits', 'F1').code, 0)

  assert.equal(read(after, SHEET), sheetOf(...others, listing('F1'), ...F2))
  assert.equal(read(above, SHEET), text(...HEAD, '## Facts', listing('F1'), '', 'What was found.', '', ...F2, '', '### On exports', '', ...F4))
  assert.equal(read(empty, SHEET), text(...HEAD, '## Not reached', '', '## Facts', listing('F1'), '', '## Sources'))
  assert.equal(read(last, SHEET), text(...HEAD, '## Facts', listing('F1')))
})

test('where a cut leaves two blank lines together on the sheet one of them goes, and blank lines that stood together before stay', () => {
  const root = filled({ [SHEET]: text(...HEAD, '## Facts', '', listing('F9', 'on limits'), '', ...F1, '', ...F2, '', '', ...F4, '', '## Sources'), [PAGE]: text(...NEW_PAGE, '- **F9** `inferred` Nine.', '  - From: F1') })

  assert.equal(split(root, 'limits', 'F1', 'F2').code, 0)

  assert.equal(read(root, SHEET), text(...HEAD, '## Facts', '', listing('F1, F2 and F9'), '', '', ...F4, '', '## Sources'))
})

test("a link to the page inside a fact, in a code fence, in another part of the sheet or in another page's words is not the page's line", () => {
  const facts = ['- **F1** `inferred` See [facts-limits.md](facts-limits.md).', '  - From: [facts-limits.md](facts-limits.md)']
  const other = listing('F20', 'on retries, less what is on [facts-limits.md](facts-limits.md)', 'facts-retries.md')
  const fence = ['```', listing('F1'), '```']
  const root = filled({ [SHEET]: text(...HEAD, 'See [facts-limits.md](facts-limits.md).', '', '## Facts', '', other, ...facts, ...F2, '', ...fence, '', '## Sources', '', '- [facts-limits.md](facts-limits.md)') })

  assert.equal(split(root, 'limits', 'F2').code, 0)

  assert.equal(read(root, SHEET), text(...HEAD, 'See [facts-limits.md](facts-limits.md).', '', '## Facts', '', other, listing('F2'), ...facts, '', ...fence, '', '## Sources', '', '- [facts-limits.md](facts-limits.md)'))
})

test("the page's line is found below a code fence that shows a heading, and one that ends the sheet with no line end is left without one", () => {
  const held = { [PAGE]: text(...NEW_PAGE, '- **F9** `inferred` Nine.', '  - From: F1') }
  const fence = ['```', '## Sources', '```', '']
  const below = filled({ [SHEET]: text(...HEAD, '## Facts', '', ...fence, listing('F9'), ...F1, ...F2), ...held })
  const last = filled({ [SHEET]: text(...HEAD, '## Facts', '', ...F1, '', listing('F9')).trimEnd(), ...held })

  for (const root of [below, last]) assert.equal(split(root, 'limits', 'F1').code, 0)

  assert.equal(read(below, SHEET), text(...HEAD, '## Facts', '', ...fence, listing('F1 and F9'), ...F2))
  assert.equal(read(last, SHEET), text(...HEAD, '## Facts', '', listing('F1 and F9')).trimEnd())
})

test('a sheet with Windows line ends keeps them, and so do its facts on the page, and a line written into a file has the ends of that file', () => {
  const windows = (content: string) => content.replaceAll('\n', '\r\n')
  const fresh = filled({ [SHEET]: windows(EVERY_FORM) })
  const mixed = filled({ [SHEET]: windows(sheetOf(listing('F1'), ...F2, ...F4)), [PAGE]: text(...NEW_PAGE, ...F1).trimEnd() })

  assert.equal(split(fresh, 'limits', 'F1-F4').code, 0)
  assert.equal(split(mixed, 'limits', 'F2').code, 0)

  assert.equal(read(fresh, SHEET), windows(sheetOf(listing('F1, F2 and F4'), ...F5, ...F8)))
  assert.equal(read(fresh, PAGE), windows(text(...NEW_PAGE, ...F1, ...F2, ...F4)))
  assert.equal(read(mixed, SHEET), windows(sheetOf(listing('F1 and F2'), ...F4)))
  assert.equal(read(mixed, PAGE), text(...NEW_PAGE, ...F1) + windows(text(...F2)))
})

test('a fact on the last line of the sheet, which no line end closes, is moved whole', () => {
  const root = filled({ [SHEET]: text(...HEAD, '## Facts', '', ...F1, ...F2).trimEnd() })

  assert.equal(split(root, 'limits', 'F2').code, 0)

  assert.equal(read(root, PAGE), text(...NEW_PAGE, ...F2))
  assert.equal(read(root, SHEET), text(...HEAD, '## Facts', '', listing('F2'), ...F1))
})

test('two splits onto one page at one time both land, and the sheet names what both moved', async () => {
  const root = filled()

  const results = await together(['F1', 'F2', 'F4', 'F5', 'F8'].map(fact => ({ args: ['research', 'split', NAME, 'limits', fact], options: { cwd: root } })))

  assert.deepEqual(results.map(({ code, stderr }) => ({ code, stderr })), results.map(() => ({ code: 0, stderr: '' })))
  assert.equal(read(root, SHEET), sheetOf(listing('F1, F2, F4, F5 and F8')))
  assert.deepEqual([...read(root, PAGE).matchAll(/^- \*\*(F\d+)/gm)].map(([, fact]) => fact).sort(), ['F1', 'F2', 'F4', 'F5', 'F8'])
})

test('a split with no subject, no fact, a flag, or a word that is neither a fact nor a range that runs upwards is wrong usage and moves nothing', () => {
  const root = filled()
  const noFact = (word: string) => `"${word}" is no fact: expected a number, F7, or a range that runs upwards, F7-F12`

  assert.deepEqual(changesNothing(root), refused(USAGE, 2))
  assert.deepEqual(changesNothing(root, 'limits'), refused(USAGE, 2))
  assert.deepEqual(changesNothing(root, 'limits', 'F1', '--json'), refused('--json does not go with split', 2))
  for (const word of ['1', 'f1', 'F1,F2', 'F1 to F2', 'F1-2', 'F1-', 'F', '', 'F2-F1', 'F1234567890123456']) assert.deepEqual(changesNothing(root, 'limits', 'F1', word), refused(noFact(word), 2), word)
})

test('a subject that cannot name a page is wrong usage, and the refusal gives one that can', () => {
  const root = filled()

  for (const odd of ['Limits', 'a b', '-', '_x', 'a/b', '../b', 'a.b', '', 'facts-limits', 'facts-']) {
    assert.deepEqual(changesNothing(root, '--', odd, 'F1'), refused('a subject is small letters, digits and dashes, opens with a letter or a digit and does not open facts-, for example limits', 2), odd)
  }
  assert.equal(split(root, '2-limits', 'F1').code, 0)
})

test('a research the map does not hold is refused as it is by every other action', () => {
  const root = filled()

  assert.deepEqual(run(['research', 'split', 'gone', 'limits', 'F1'], { cwd: root }), refused(`no research "gone" in this map. Its researches: ${NAME}.`))
  assert.equal(run(['research', 'split', 'Gateway-Limits', 'limits', 'F1'], { cwd: root }).code, 0)
})

test('a number the sheet does not hold is refused with where it is, whether asked for by itself or by a range with none of its facts there', () => {
  const root = filled({ [`${DIR}/facts-cost.md`]: text('# Cost', '', '- **F10** `inferred` Ten.', '- **F11** `inferred` Eleven.') })
  const without = (missing: string, where: string) => refused(`${SHEET} does not hold ${missing}, so nothing was moved: ${where}`)

  assert.deepEqual(changesNothing(root, 'limits', 'F1', 'F40'), without('F40', 'F40 is nowhere in this research'))
  assert.deepEqual(changesNothing(root, 'limits', 'F3', 'F1-F2'), without('F3', 'F3 is in log.md'))
  assert.deepEqual(changesNothing(root, 'cost', 'F10'), without('F10', 'F10 is on facts-cost.md'))
  assert.deepEqual(changesNothing(root, 'limits', 'F1-F8', 'F3'), without('F3', 'F3 is in log.md'))
  assert.deepEqual(changesNothing(root, 'limits', 'F9-F40', 'F3', 'F6'), without('F3, F6 and F9 to F40', 'F10 and F11 are on facts-cost.md, F3 is in log.md and F6, F9 and F12 to F40 are nowhere in this research'))
})

test('a number asked for that stands twice is refused with both places, and one not asked for holds nothing back', () => {
  const again = '- **F1** `inferred` One again.'
  const twice = (at: string) => refused(`${DIR} uses F1 more than once (${at}), so nothing was moved`)
  const onSheet = filled({ [SHEET]: sheetOf(...F1, ...F2, again) })
  const onAPage = filled({ [`${DIR}/facts-cost.md`]: text('# Cost', '', again) })
  const inTheLog = filled({ [LOG]: text('# The log', '', again) })

  assert.deepEqual(changesNothing(onSheet, 'limits', 'F1'), twice('index.md:9 and index.md:13'))
  assert.deepEqual(changesNothing(onAPage, 'limits', 'F1-F2'), twice('index.md:9 and facts-cost.md:3'))
  assert.deepEqual(changesNothing(inTheLog, 'limits', 'F1'), twice('index.md:9 and log.md:3'))
  assert.equal(split(onSheet, 'limits', 'F2').code, 0)
})

test('a line asked for that opens as a fact and does not read as one is refused with its place on the sheet', () => {
  const root = filled({ [SHEET]: sheetOf(...F1, '- **F2** verified, with no marks', ...F4) })

  assert.deepEqual(changesNothing(root, 'limits', 'F1-F4'), refused(`${SHEET} has a line that opens as F2 and does not read as a fact (line 11), so nothing was moved`))
  assert.equal(split(root, 'limits', 'F1', 'F4').code, 0)
})

test('a sheet with no heading for its facts is refused, since the page has nowhere to be listed', () => {
  const root = filled({ [SHEET]: text(...HEAD, '```', '## Facts', '```', '', ...F1) })

  assert.deepEqual(changesNothing(root, 'limits', 'F1'), refused(`${SHEET} has no "## Facts" heading to list a page under, so nothing was moved`))
})

test("a sheet's line for the page in another form is refused with its number and how it has to read", () => {
  const link = '[facts-limits.md](facts-limits.md)'
  const forms = ['LINK', '- LINK', '- LINK: F1', '- LINK: F1 on limits', '- LINK: F1-F5, on limits', '- LINK: F1 to F5, and F8, on limits', '- LINK: F1 to F5, F8', '- LINK: F1; F2, on limits', '- LINK: limits, F1', '* LINK: F1, on limits', 'The rest is on LINK: F1, on limits'].map(form => form.replace('LINK', link))

  for (const form of [...forms, `- [[${DIR}/facts-limits]]: F1, on limits`]) {
    const root = filled({ [SHEET]: sheetOf(form, '', ...F2), [PAGE]: text(...NEW_PAGE, ...F1) })

    assert.deepEqual(changesNothing(root, 'limits', 'F2'), refused(`${SHEET}:9 is the line for facts-limits.md in another form, so nothing was moved: ${HOW_IT_READS}`), form)
  }
})

test('a sheet with two lines for the page is refused with the number of each', () => {
  const root = filled({ [SHEET]: sheetOf(listing('F1'), listing('F1', 'on retries', 'facts-retries.md'), listing('F1', 'on more limits'), ...F2), [PAGE]: text(...NEW_PAGE, ...F1) })

  assert.deepEqual(changesNothing(root, 'limits', 'F2'), refused(`${SHEET} has more than one line for facts-limits.md (9 and 11), so nothing was moved: it has to have one, and ${HOW_IT_READS}`))
})

test("something at the page's path that is no page of the research is refused, and is left as it is", () => {
  const inTheWay = refused(`${PAGE} is there and is no page of this research, so nothing was moved`)
  const folder = filled()
  mkdirSync(join(folder, PAGE))
  const capitals = filled({ [`${DIR}/facts-Limits.md`]: '# Other\n' })

  assert.deepEqual(changesNothing(folder, 'limits', 'F1'), inTheWay)
  assert.deepEqual(changesNothing(capitals, 'limits', 'F1'), inTheWay)
})

test("a link at the page's path is refused, whether it leads to a file or nowhere", LINKS, () => {
  const inTheWay = refused(`${PAGE} is there and is no page of this research, so nothing was moved`)
  const toAFile = filled({ 'elsewhere/limits.md': '# Elsewhere\n' })
  const toNothing = filled()
  symlinkSync(join(toAFile, 'elsewhere', 'limits.md'), join(toAFile, PAGE))
  symlinkSync(join(toNothing, 'gone.md'), join(toNothing, PAGE))

  assert.deepEqual(changesNothing(toAFile, 'limits', 'F1'), inTheWay)
  assert.deepEqual(changesNothing(toNothing, 'limits', 'F1'), inTheWay)
  assert.equal(read(toAFile, 'elsewhere/limits.md'), '# Elsewhere\n')
})

test('a code fence left open under a fact asked for, or on the page above where the facts would go, is refused', () => {
  const open = ['- **F1** `inferred` One.', '  ```', 'not nested', '  ```']
  const closed = ['- **F1** `inferred` One.', '  ```', '  - **F2** nested', '  ```']
  const onSheet = filled({ [SHEET]: sheetOf(...open, ...F2) })
  const onPage = filled({ [PAGE]: text('# Limits', '', '```', 'never closed') })
  const fine = filled({ [SHEET]: sheetOf(...closed, ...F2) })

  assert.deepEqual(changesNothing(onSheet, 'limits', 'F1'), refused(`${SHEET} has a code fence under F1 that is not closed under it, so nothing was moved`))
  assert.deepEqual(changesNothing(onPage, 'limits', 'F1'), refused(`${PAGE} has a code fence that is not closed above where the facts would go, so nothing was moved`))
  assert.equal(split(fine, 'limits', 'F1').code, 0)
  assert.equal(read(fine, PAGE), text(...NEW_PAGE, ...closed))
})

test('a line straight under a fact with no indent is refused with its place and what to do, under a fact asked for and under the last fact of the page', () => {
  const wrapped = ['- **F1** `verified` A client has 100 calls', 'a minute.', '  - Source: https://example.com/limits']
  const carriesOn = (rel: string, line: number) => refused(`${rel}:${line} stands straight under the line above with no indent, so nothing was moved: indent it where it goes on from that line, or put a blank line between the two`)

  assert.deepEqual(changesNothing(filled({ [SHEET]: sheetOf(...wrapped, ...F2) }), 'limits', 'F1'), carriesOn(SHEET, 10))
  assert.deepEqual(changesNothing(filled({ [SHEET]: sheetOf(...F2, 'And a refund.', ...F5) }), 'limits', 'F2'), carriesOn(SHEET, 11))
  assert.deepEqual(changesNothing(filled({ [SHEET]: sheetOf(listing('F1'), ...F5), [PAGE]: text(...NEW_PAGE, ...wrapped) }), 'limits', 'F5'), carriesOn(PAGE, 6))
  assert.deepEqual(changesNothing(filled({ [SHEET]: sheetOf(listing('F8', 'on the', 'facts-files.md'), 'files of it', ...F5) }), 'limits', 'F5'), carriesOn(SHEET, 10))
  assert.deepEqual(changesNothing(filled({ [SHEET]: sheetOf(wrapped[0], '\u00a0\u00a0a minute.', wrapped[2]) }), 'limits', 'F1'), carriesOn(SHEET, 10))
  assert.deepEqual(changesNothing(filled({ [SHEET]: sheetOf(...F2, '---', '', ...F5) }), 'limits', 'F2'), carriesOn(SHEET, 11))
  assert.equal(split(filled({ [SHEET]: sheetOf(...F2, '  ', 'And a refund.', ...F5) }), 'limits', 'F2').code, 0)
  assert.equal(split(filled({ [SHEET]: sheetOf(...wrapped, ...F2) }), 'limits', 'F2').code, 0)
  assert.equal(split(filled({ [SHEET]: text(...HEAD, '## Facts', '', ...F1, '## Sources') }), 'limits', 'F1').code, 0)
})

test('a sheet or a page that is not UTF-8 is refused, since it could not be written back as it is', () => {
  const latin = (...lines: string[]) => Buffer.from(text(...lines), 'latin1')
  const cafe = ['- **F1** `verified` The caf\u00e9 has 100 calls a minute.', '  - Source: https://example.com/limits']
  const notUtf8 = (rel: string) => refused(`${rel} is not UTF-8 text, so nothing was moved`)
  const sheet = filled()
  writeFileSync(join(sheet, SHEET), latin(...HEAD, '## Facts', '', ...cafe, ...F2))
  const page = filled({ [SHEET]: sheetOf(listing('F1'), ...F2) })
  writeFileSync(join(page, PAGE), latin(...NEW_PAGE, ...cafe))

  assert.deepEqual(changesNothing(sheet, 'limits', 'F2'), notUtf8(SHEET))
  assert.deepEqual(changesNothing(page, 'limits', 'F2'), notUtf8(PAGE))
})

test('a budget for the sheet that is no number stops the split before anything is moved, in the words of research open', () => {
  const root = filled({}, { budgets: { researchSheetBytes: 'many' } })

  const result = changesNothing(root, 'limits', 'F1')

  assert.deepEqual(result, run(['research', 'open', NAME], { cwd: root }))
  assert.equal(result.code, 1)
})

test('a page whose name the disk does not take moves nothing, and the refusal names the folder and what the system said', () => {
  const root = filled()

  const result = changesNothing(root, 'a'.repeat(300), 'F1')

  assert.equal(result.code, 1)
  assert.match(result.stderr, /^context-central research: research\/gateway-limits could not be read or written \([A-Z]+\), so nothing was moved\n$/)
})

test('where the sheet cannot be written the page is put back as it was, or removed where it was new', BY_MODE, () => {
  const fresh = filled()
  const there = filled({ [SHEET]: sheetOf(listing('F1'), ...F2), [PAGE]: text(...NEW_PAGE, ...F1) })
  chmodSync(join(there, PAGE), 0o640)

  for (const root of [fresh, there]) {
    chmodSync(join(root, SHEET), 0o444)
    assert.deepEqual(changesNothing(root, 'limits', 'F2'), refused(`${DIR} could not be read or written (EACCES), so nothing was moved`))
  }
  assert.equal(statSync(join(there, PAGE)).mode & 0o777, 0o640)
})

test('a page that cannot be read moves nothing', BY_MODE, () => {
  const root = filled({ [SHEET]: sheetOf(listing('F1'), ...F2), [PAGE]: text(...NEW_PAGE, ...F1) })
  chmodSync(join(root, PAGE), 0o000)

  const result = split(root, 'limits', 'F2')
  chmodSync(join(root, PAGE), 0o644)

  assert.deepEqual(result, refused(`${DIR} could not be read or written (EACCES), so nothing was moved`))
  assert.equal(read(root, SHEET), sheetOf(listing('F1'), ...F2))
})

test('where the sheet cannot be written and the page cannot be put back either, the refusal names the page and does not say that nothing was moved', () => {
  const failing = tree(makeTree({
    'fail.mjs': [
      "import fs from 'node:fs'",
      "import { syncBuiltinESMExports } from 'node:module'",
      'const { renameSync, rmSync } = fs',
      "const failed = path => Object.assign(new Error('EIO: stand-in, ' + path), { code: 'EIO' })",
      "fs.renameSync = (from, to) => { if (String(to).endsWith('index.md')) throw failed(to); return renameSync(from, to) }",
      "fs.rmSync = (path, ...rest) => { if (String(path).endsWith('facts-limits.md')) throw failed(path); return rmSync(path, ...rest) }",
      'syncBuiltinESMExports()',
    ].join('\n'),
  }))
  const root = filled()

  const result = run(['research', 'split', NAME, 'limits', 'F1'], { cwd: root, env: { NODE_OPTIONS: `--import ${pathToFileURL(join(failing, 'fail.mjs')).href}` } })

  assert.deepEqual(result, refused(`${join(root, ...PAGE.split('/'))} was written and could not be put back as it was (EIO)`))
  assert.equal(read(root, SHEET), EVERY_FORM)
})

test('a draft of the sheet or of the page that waits in a work tree is refused until it is taken, and one of another file holds nothing back', () => {
  const at = (rel: string) => `.context-central/${rel}`
  for (const waiting of [SHEET, PAGE]) {
    const one = made(solo({ [at(SHEET)]: EVERY_FORM, [at(LOG)]: LOGGED }))
    const linked = workTree(one, join(one.base, 'linked'))
    const inTree = (...args: string[]) => run(args, { cwd: linked, env: one.env })
    const draft = inTree('draft', waiting).stdout.trim()
    mkdirSync(dirname(draft), { recursive: true })
    writeFileSync(draft, '# Edited\n')

    assert.deepEqual(inTree('research', 'split', NAME, 'limits', 'F1'), refused(`${waiting} has a draft in this work tree that is not in the map yet; run context-central take, then this again`))
    assert.equal(read(join(one.main, '.context-central'), SHEET), EVERY_FORM)
  }

  const one = made(solo({ [at(SHEET)]: EVERY_FORM, [at(LOG)]: LOGGED }))
  const linked = workTree(one, join(one.base, 'linked'))
  const draft = run(['draft', LOG, SHEET], { cwd: linked, env: one.env }).stdout.split('\n')[0]
  writeFileSync(draft, LOGGED + '\n## Round 2, 2026-01-15\n')
  assert.equal(run(['research', 'split', NAME, 'limits', 'F1'], { cwd: linked, env: one.env }).code, 0)
  assert.equal(read(join(one.main, '.context-central'), SHEET), sheetOf(listing('F1'), ...F2, ...F4, ...F5, ...F8))
})
