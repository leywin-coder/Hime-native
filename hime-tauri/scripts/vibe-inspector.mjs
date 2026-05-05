#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

const args = new Map();
for (let i = 2; i < process.argv.length; i += 1) {
  if (process.argv[i].startsWith('--')) {
    args.set(process.argv[i].slice(2), process.argv[i + 1]?.startsWith('--') ? true : process.argv[++i]);
  }
}

const base = args.get('base') || 'HEAD~1';
const output = args.get('output') || 'reports/vibe-inspector.md';
const timeoutMs = 6500;
const gitPrefix = run('git', ['rev-parse', '--show-prefix']).trim();

const riskSources = [
  ['OWASP Top 10', 'https://owasp.org/www-project-top-ten/'],
  ['OWASP LLM Top 10', 'https://owasp.org/www-project-top-10-for-large-language-model-applications/'],
  ['GitHub secure coding', 'https://docs.github.com/en/code-security/getting-started/github-security-features'],
];

const patterns = [
  {
    severity: 'critical',
    regex: /\b(eval|Function)\s*\(/,
    title: 'Dynamic code execution',
    fix: 'Remove dynamic execution or strictly sandbox and validate trusted inputs only.',
  },
  {
    severity: 'high',
    regex: /dangerouslySetInnerHTML/,
    title: 'Raw HTML injection surface',
    fix: 'Sanitize HTML with a reviewed sanitizer and document the trusted data boundary.',
  },
  {
    severity: 'high',
    regex: /Command::new|spawn\(|exec\(|execFile\(|shell\s*:\s*true/,
    title: 'Process or shell execution',
    fix: 'Ensure commands are allowlisted, arguments are separated from shell text, and user input is rejected or escaped.',
  },
  {
    severity: 'high',
    regex: /(api[_-]?key|secret|password|private[_-]?key)\s*[:=]\s*['\"][^'\"]{8,}['\"]/i,
    title: 'Potential secret or credential material',
    fix: 'Move secrets to secure storage or environment variables and rotate exposed values.',
  },
  {
    severity: 'medium',
    regex: /catch\s*\([^)]*\)\s*\{\s*(console\.(error|warn|log)\([^;]*\);?\s*)?\}/s,
    title: 'Silent or logging-only error handling',
    fix: 'Show user-visible recovery, propagate the error, or add a deliberate fallback with tests.',
  },
  {
    severity: 'medium',
    regex: /\.catch\(\s*console\.(error|warn|log)\s*\)/,
    title: 'Promise rejection only logged',
    fix: 'Handle failed async work with a visible error state or retry path.',
  },
  {
    severity: 'medium',
    regex: /TODO|FIXME|HACK|Mock content|placeholder/i,
    title: 'Placeholder or unfinished AI-style code',
    fix: 'Replace placeholder logic or track it in a visible issue with owner and validation criteria.',
  },
  {
    severity: 'low',
    regex: /window\.confirm|window\.prompt|alert\(/,
    title: 'Blocking browser dialog UX',
    fix: 'Prefer app-native dialogs/toasts with cancellable flows and consistent error handling.',
  },
];

function run(command, commandArgs, options = {}) {
  try {
    return execFileSync(command, commandArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });
  } catch (error) {
    return error.stdout?.toString() || error.stderr?.toString() || '';
  }
}

const ignoredReviewPaths = new Set([
  output,
  'docs/VIBE_INSPECTOR.md',
  'scripts/vibe-inspector.mjs',
  'TODO.md',
]);

function shouldInspectFile(file) {
  return existsSync(file)
    && !ignoredReviewPaths.has(file)
    && !file.startsWith('dist/')
    && !file.startsWith('reports/')
    && !file.includes('node_modules')
    && !/\.(png|jpg|jpeg|gif|ico|woff2?|ttf|pdf|lock)$/.test(file);
}

function getChangedFiles() {
  const files = run('git', ['diff', '--name-only', `${base}...HEAD`]).trim();
  const dirty = run('git', ['diff', '--name-only']).trim();
  const untracked = run('git', ['ls-files', '--others', '--exclude-standard']).trim();
  return [...new Set([...files.split('\n'), ...dirty.split('\n'), ...untracked.split('\n')].filter(Boolean))]
    .map(file => gitPrefix && file.startsWith(gitPrefix) ? file.slice(gitPrefix.length) : file)
    .filter(shouldInspectFile);
}

function getDiff() {
  const committed = run('git', ['diff', '--unified=0', `${base}...HEAD`]);
  const dirty = run('git', ['diff', '--unified=0']);
  return `${committed}\n${dirty}`.trim();
}

async function fetchSource([name, url]) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    return { name, url, ok: response.ok, status: response.status };
  } catch (error) {
    clearTimeout(timer);
    return { name, url, ok: false, status: error.name || 'network-error' };
  }
}

function lineNumberFor(content, matchIndex) {
  return content.slice(0, matchIndex).split('\n').length;
}

function inspectFiles(files) {
  const findings = [];
  for (const file of files) {
    if (!shouldInspectFile(file)) continue;
    let content;
    try {
      content = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const pattern of patterns) {
      const match = pattern.regex.exec(content);
      if (match) {
        findings.push({
          severity: pattern.severity,
          title: pattern.title,
          file,
          line: lineNumberFor(content, match.index),
          evidence: match[0].replace(/\s+/g, ' ').slice(0, 140),
          fix: pattern.fix,
        });
      }
    }
  }
  return findings;
}

function runNpmAudit() {
  if (!existsSync('package-lock.json')) return { skipped: true, reason: 'package-lock.json not found' };
  const result = spawnSync('npm', ['audit', '--json', '--audit-level=moderate'], { encoding: 'utf8', timeout: 30000 });
  try {
    const audit = JSON.parse(result.stdout || '{}');
    return {
      skipped: false,
      exitCode: result.status,
      vulnerabilities: audit.metadata?.vulnerabilities || {},
    };
  } catch {
    return { skipped: false, exitCode: result.status, parseError: true };
  }
}

function severityRank(severity) {
  return { critical: 0, high: 1, medium: 2, low: 3 }[severity] ?? 4;
}

function renderReport({ files, diff, sources, findings, audit }) {
  const sorted = [...findings].sort((a, b) => severityRank(a.severity) - severityRank(b.severity));
  const generatedAt = new Date().toISOString();
  const sourceLines = sources.map(source => `- ${source.ok ? '✅' : '⚠️'} [${source.name}](${source.url}) - ${source.status}`).join('\n');
  const findingLines = sorted.length
    ? sorted.map((finding, index) => `### ${index + 1}. ${finding.severity.toUpperCase()}: ${finding.title}\n\n- Location: \`${finding.file}:${finding.line}\`\n- Evidence: \`${finding.evidence}\`\n- Proposed fix: ${finding.fix}`).join('\n\n')
    : 'No heuristic findings in changed files.';
  const auditText = audit.skipped
    ? `Skipped: ${audit.reason}`
    : `Exit code: ${audit.exitCode}\n\n\`\`\`json\n${JSON.stringify(audit.vulnerabilities || audit, null, 2)}\n\`\`\``;

  return `# Vibe Inspector Report\n\nGenerated: ${generatedAt}\nBase: \`${base}\`\n\n## Summary\n\n- Changed files inspected: ${files.length}\n- Diff bytes reviewed: ${diff.length}\n- Findings: ${sorted.length}\n- Critical/high findings: ${sorted.filter(f => ['critical', 'high'].includes(f.severity)).length}\n\n## Internet-fed references\n\n${sourceLines}\n\n## Findings\n\n${findingLines}\n\n## npm audit\n\n${auditText}\n\n## Recommended validation\n\nRun these before accepting AI-written code:\n\n\`\`\`bash\nnpm run check\ncd src-tauri && cargo check\n\`\`\`\n\n## Changed files\n\n${files.map(file => `- ${file}`).join('\n') || '- None'}\n`;
}

const files = getChangedFiles();
const diff = getDiff();
const [sources, findings, audit] = await Promise.all([
  Promise.all(riskSources.map(fetchSource)),
  Promise.resolve(inspectFiles(files)),
  Promise.resolve(runNpmAudit()),
]);

const report = renderReport({ files, diff, sources, findings, audit });
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, report);
console.log(`Vibe Inspector wrote ${output}`);
if (findings.some(finding => ['critical', 'high'].includes(finding.severity))) {
  console.log('High-risk findings found. Review the report before merging.');
}
