// Runs every test and scores the checklist. Titles that begin with an ID (M07, G13 ...) count for that ID.
import { spawnSync } from 'node:child_process'; import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname, only = process.argv[2];
const spec = {}; // id -> {level, text}
for (const f of ['google-maps', 'gta6']) for (const l of readFileSync(`${root}research/${f}.md`, 'utf8').split('\n')) {
  const m = l.match(/^\|\s*([MG]\d\d)\s*\|\s*(must|should)\s*\|\s*([^|]+)\|/); if (m) spec[m[1]] = { level: m[2], text: m[3].trim() };
}
const DROPPED = { M06: 'dropped: plain tile files, host does not guarantee range requests' };
const files = readdirSync(root + 'tests').filter(f => f.endsWith('.test.mjs') && (!only || f.includes(only)));
const res = {}, other = [], fileStat = [];
for (const f of files) {
  const t0 = Date.now();
  const r = spawnSync('node', ['--test', '--test-reporter=tap', 'tests/' + f], { cwd: root, encoding: 'utf8', timeout: 30 * 60e3, maxBuffer: 1 << 28 });
  let p = 0, x = 0, s = 0;
  for (const l of (r.stdout || '').split('\n')) {
    const m = l.match(/^\s*(not ok|ok) \d+ - (.*)$/); if (!m || m[2].endsWith('.test.mjs')) continue;
    const skip = /# (SKIP|TODO)/i.test(m[2]), ok = m[1] === 'ok' && !skip; skip ? s++ : ok ? p++ : x++;
    const ids = (m[2].match(/^[\sMG\d,/&+-]+/)?.[0].match(/[MG]\d\d/g)) || [];
    if (!ids.length && !ok) other.push(`${skip ? 'SKIP' : 'FAIL'} ${f}: ${m[2]}`);
    for (const id of ids) (res[id] ??= []).push({ s: skip ? 'SKIP' : ok ? 'PASS' : 'FAIL', t: m[2], f });
  }
  if (r.status !== 0 && !x) { x++; other.push(`FAIL ${f}: exited ${r.status ?? r.signal} without a failing test`); }
  fileStat.push(`| ${f} | ${p} | ${x} | ${s} | ${((Date.now() - t0) / 1e3).toFixed(0)}s |`); console.log(f, { pass: p, fail: x, skip: s });
}
const rows = [], tally = { must: [0, 0], should: [0, 0] };
for (const [id, sp] of Object.entries(spec)) {
  if (DROPPED[id]) { rows.push(`| ${id} | ${sp.level} | ${sp.text} | OUT | ${DROPPED[id]} |`); continue; }
  const r = res[id], st = !r ? 'MISSING' : r.some(a => a.s === 'FAIL') ? 'FAIL' : r.some(a => a.s === 'PASS') ? 'PASS' : 'SKIP';
  tally[sp.level][1]++; if (st === 'PASS') tally[sp.level][0]++;
  rows.push(`| ${id} | ${sp.level} | ${sp.text} | ${st} | ${(r || []).map(a => a.f).filter((v, i, a) => a.indexOf(v) === i).join(', ')} |`);
}
const head = `must ${tally.must.join('/')} · should ${tally.should.join('/')} · other failures ${other.length}`;
if (!only) { writeFileSync(root + 'loop/scoreboard.md', `# Scoreboard\n\n${new Date().toISOString()}\n\n**${head}**\n\n| id | level | behaviour | result | proof |\n|---|---|---|---|---|\n${rows.join('\n')}\n\n## Files\n| file | pass | fail | skip | time |\n|---|---|---|---|---|\n${fileStat.join('\n')}\n\n## Unmapped failures\n${other.map(o => '- ' + o).join('\n') || 'none'}\n`);
  const led = root + 'loop/ledger.md'; if (!existsSync(led)) writeFileSync(led, '# Run ledger\n\n'); writeFileSync(led, readFileSync(led, 'utf8') + `- ${new Date().toISOString()} ${head}\n`); }
console.log(head); for (const r of rows) if (!/\| (PASS|OUT) \|/.test(r)) console.log(r); other.forEach(o => console.log(o));
