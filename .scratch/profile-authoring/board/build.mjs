#!/usr/bin/env node
// Reads ../issues/*.md, inlines them into template.html, and writes ../board.html.
// Run it again after editing a ticket: node .scratch/profile-authoring/board/build.mjs
// Add --artifact <file> to also write the page as a Claude artifact, which supplies its own document skeleton.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const issuesDir = join(root, 'issues')
const outFile = join(root, 'board.html')

// Agent prompts name files from the repo root, where an agent's shell starts.
const findRepoRoot = (dir) =>
  existsSync(join(dir, '.git')) ? dir : dirname(dir) === dir ? root : findRepoRoot(dirname(dir))
const repoRoot = findRepoRoot(root)

const escapeHtml = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Links to files in the repo become their path as text, since the page can't open them where it's published.
const link = (label, href) =>
  /^https?:/i.test(href)
    ? `<a href="${href}" target="_blank" rel="noopener">${label}</a>`
    : `${label} (<code>${relative(repoRoot, resolve(issuesDir, href))}</code>)`

const inlineMarkdown = (text) =>
  escapeHtml(text)
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => link(label, href))
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')

const field = (markdown, name) =>
  markdown.match(new RegExp(`^\\*\\*${name}:\\*\\*\\s*(.+)$`, 'm'))?.[1].trim() ?? ''

const specPathOf = (spec) => {
  const href = spec.match(/\[spec\]\(([^)]+)\)/i)?.[1]
  return href ? relative(repoRoot, resolve(issuesDir, href)) : ''
}

// The Issue line is optional, but a malformed one would quietly drop the GitHub steps from the prompt.
const issueOf = (file, line) => {
  if (!line) return null
  const match = line.match(/^\[#(\d+)\]\((https:[^)]+)\)/)
  if (!match) throw new Error(`${file}: expected "**Issue:** [#N](https://...)"`)
  return { number: match[1], url: match[2] }
}

function parseTicket(file) {
  const markdown = readFileSync(join(issuesDir, file), 'utf8')
  const heading = markdown.match(/^#\s+(\d+)\s+[—–-]\s+(.+)$/m)
  if (!heading) throw new Error(`${file}: expected a "# NN — Title" heading`)

  return {
    id: heading[1],
    title: heading[2].trim(),
    file: `issues/${file}`,
    path: relative(repoRoot, join(issuesDir, file)),
    specPath: specPathOf(field(markdown, 'Spec')),
    status: field(markdown, 'Status'),
    issue: issueOf(file, field(markdown, 'Issue')),
    whatHtml: inlineMarkdown(field(markdown, 'What to build')),
    specHtml: inlineMarkdown(field(markdown, 'Spec').replace(/^\[spec\]/, '[Spec]')),
    blockedBy: [...field(markdown, 'Blocked by').matchAll(/\]\((\d+)-[^)]*\.md\)/g)].map((m) => m[1]),
    checks: [...markdown.matchAll(/^- \[( |x|X)\] (.+)$/gm)].map((m) => ({
      done: m[1] !== ' ',
      html: inlineMarkdown(m[2]),
    })),
  }
}

// A bad link or a cycle would quietly draw a wrong map, so it fails the build instead.
function validate(tickets) {
  const byId = new Map(tickets.map((t) => [t.id, t]))
  if (byId.size !== tickets.length) throw new Error('Two ticket files share a number')

  for (const t of tickets) {
    for (const blocker of t.blockedBy) {
      if (!byId.has(blocker)) throw new Error(`Ticket ${t.id} is blocked by ${blocker}, which has no file`)
    }
  }

  const visit = (id, trail) => {
    if (trail.includes(id)) throw new Error(`Dependency cycle: ${[...trail, id].join(' → ')}`)
    byId.get(id).blockedBy.forEach((blocker) => visit(blocker, [...trail, id]))
  }
  tickets.forEach((t) => visit(t.id, []))
}

const tickets = readdirSync(issuesDir)
  .filter((file) => /^\d+-.*\.md$/.test(file))
  .sort()
  .map(parseTicket)

validate(tickets)

const builtAt = new Date().toISOString()
const template = readFileSync(join(here, 'template.html'), 'utf8')
const page = (snapshot) =>
  template.replace('__BOARD_DATA__', () => JSON.stringify({ tickets, builtAt, snapshot }).replace(/</g, '\\u003c'))

writeFileSync(outFile, page(false))
console.log(`Wrote ${relative(process.cwd(), outFile)} from ${tickets.length} tickets`)

const artifactAt = process.argv.indexOf('--artifact')
if (artifactAt !== -1) {
  const artifactFile = resolve(process.argv[artifactAt + 1] ?? join(root, 'board.artifact.html'))
  let html = page(true)
  for (const tag of [/<!doctype html>\n/i, /<html[^>]*>\n/, /<head>\n/, /<meta charset[^>]*>\n/, /<meta name="viewport"[^>]*>\n/, /<\/head>\n/, /<body>\n/, /<\/body>\n/, /<\/html>\n?/]) {
    if (!tag.test(html)) throw new Error(`template.html no longer has ${tag}, so the artifact copy can't be made`)
    html = html.replace(tag, '')
  }
  writeFileSync(artifactFile, html)
  console.log(`Wrote ${relative(process.cwd(), artifactFile)} for publishing as an artifact`)
}
