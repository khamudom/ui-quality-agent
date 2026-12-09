import type { EvidenceStore } from '../core/evidence.js';
import { reportSchema, type AuditReport, type Finding } from './schema.js';

export const screenReaderChecks = [
  'Check page title, landmarks, and heading order.',
  'Verify names, roles, and states for links, controls, and form fields.',
  'Check dialog announcement, initial focus, containment, dismissal, and focus return.',
  'Verify live regions and dynamic content announcements, including validation and error feedback.',
  'Navigate with Tab and Shift+Tab, check visible focus and skip links, and try keyboard activation.',
  'Check zoom, reduced motion, and Windows forced colors on an actual operating system.',
];

export function manualMarkdown() {
  return [
    '# Manual accessibility verification',
    '',
    'Status: **requires manual verification**.',
    '',
    'Test using VoiceOver with Safari on macOS, Narrator with Edge on Windows, NVDA with Firefox or Chrome on Windows, and JAWS with a supported browser where available.',
    '',
    'Record the route, browser and assistive technology versions, steps, expected behavior, observed behavior, and outcome.',
    '',
    ...screenReaderChecks.map((item) => '- [ ] ' + item),
    '',
  ].join('\n');
}

export function summary(report: AuditReport) {
  const counts = new Map<string, number>();
  for (const result of report.results)
    counts.set(result.status, (counts.get(result.status) ?? 0) + 1);
  const statuses = [...counts]
    .map(([status, count]) => count + ' ' + status)
    .join(', ');
  return (
    report.project +
    ' — ' +
    report.status +
    ' (exit ' +
    report.exitCode +
    ')' +
    (statuses ? '\nChecks: ' + statuses : '') +
    '\nFindings: ' +
    report.results.flatMap(({ findings }) => findings).length +
    (report.setupErrors.length
      ? '\nSetup or cleanup errors: ' + report.setupErrors.join(' | ')
      : '')
  );
}

function text(value: string) {
  return value
    .replace(/[\\`*_{}[\]()#+.!|<>~&]/g, '\\$&')
    .replace(/[\r\n]+/g, ' ')
    .replace(/:/g, '&#58;');
}

const severityOrder: Finding['severity'][] = [
  'critical',
  'high',
  'medium',
  'low',
  'informational',
];

export function markdown(report: AuditReport) {
  const lines = [
    '# UI Quality Agent report',
    '',
    ...summary(report).split('\n').map(text),
    '',
    '- Run ' + text(report.runId) + ' started ' + text(report.startedAt) + '.',
    '- Target ' +
      text(report.target) +
      '. Duration ' +
      report.durationMs +
      ' ms.',
    '- Visual design review and architecture review are awaiting review.',
    '',
    '## Audit coverage',
    '',
    '| Auditor | Route | Context | Status |',
    '| --- | --- | --- | --- |',
    ...report.results.map((result) => {
      const theme = result.theme;
      const context = [
        result.viewport &&
          result.viewport.name +
            ' ' +
            result.viewport.width +
            '×' +
            result.viewport.height,
        theme &&
          [
            theme.name,
            theme.colorScheme,
            'forced colors ' + theme.forcedColors,
            'reduced motion ' + theme.reducedMotion,
            theme.applicationVerified && 'application theme verified',
          ]
            .filter(Boolean)
            .join(', '),
        result.formFactor && 'Lighthouse ' + result.formFactor,
        result.label,
      ]
        .filter(Boolean)
        .join(' · ');
      return (
        '| ' +
        [result.auditor, result.route ?? '—', context || '—', result.status]
          .map(text)
          .join(' | ') +
        ' |'
      );
    }),
    '',
    '## Execution details',
    '',
    ...report.results
      .filter((result) => result.detail || result.error)
      .map(
        (result) =>
          '- ' +
          text(
            [
              result.auditor,
              result.route,
              result.label,
              result.detail,
              result.error?.message,
            ]
              .filter(Boolean)
              .join(' · '),
          ),
      ),
    '',
    '## Performance results',
    '',
    'Medians are Lighthouse lab measurements. A missing value is shown as unavailable.',
    '',
    ...report.results.flatMap((result) =>
      result.measurements
        ? [
            '- ' +
              text(
                [
                  result.route,
                  result.formFactor,
                  ...Object.entries(result.measurements).map(
                    ([key, value]) => key + ' ' + (value ?? 'unavailable'),
                  ),
                ].join(' · '),
              ),
          ]
        : [],
    ),
  ];
  for (const [id, heading] of [
    ['accessibility', 'Accessibility findings'],
    ['functional', 'Functional findings'],
    ['visual', 'Visual evidence'],
    ['codeQuality', 'Code quality observations'],
  ]) {
    const checks = report.results.filter((result) => result.auditor === id);
    lines.push('', '## ' + heading, '');
    for (const result of checks) {
      for (const finding of result.findings)
        lines.push(
          '- **' +
            text(finding.title) +
            '** (' +
            finding.severity +
            ', ' +
            finding.confidence +
            ') ' +
            text(finding.description) +
            (finding.route ? ' · ' + text(finding.route) : ''),
        );
      for (const evidence of result.evidence)
        lines.push(
          '- [' + text(evidence.kind) + '](' + encodeURI(evidence.path) + ')',
        );
    }
    if (!checks.some((check) => check.evidence.length || check.findings.length))
      lines.push(
        'No evidence or findings recorded. See audit coverage for execution status.',
      );
  }
  lines.push('', '## Prioritized recommendations', '');
  const findings = report.results
    .flatMap((result) => result.findings)
    .sort(
      (a, b) =>
        severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity),
    );
  for (const finding of findings) {
    lines.push(
      '- ' +
        text(
          [
            finding.severity,
            finding.title,
            finding.route,
            finding.remediation ??
              finding.verification ??
              'Review the evidence and confirm the expected behavior.',
          ]
            .filter(Boolean)
            .join(' · '),
        ),
    );
  }
  if (!findings.length)
    lines.push('No recommendations were generated from findings.');
  lines.push(
    '',
    '## Manual verification',
    '',
    ...report.evidence
      .filter(({ kind }) => kind === 'manual-verification')
      .map(
        ({ path }) =>
          '[Manual accessibility checklist](' + encodeURI(path) + ')',
      ),
    '',
    '## Coverage limitations',
    '',
    '- Automated accessibility checks and browser emulation provide partial coverage. Verify screen-reader behavior manually.',
    '- Screenshot capture records rendered pages. Review layout and usability using the included images.',
    '- Lighthouse results represent lab measurements. Compare results collected with the same environment and profile.',
    '- Link checks use bounded same-origin HEAD requests. Review redirects and endpoints with unsupported HEAD behavior manually.',
    '- Axe rule filter: ' +
      text(
        report.configuration.accessibility.rules.join(', ') || 'axe defaults',
      ),
    '- Axe exclusions: ' +
      text(report.configuration.accessibility.exclude.join(', ') || 'none'),
    '- Request exclusions: ' +
      text(
        report.configuration.functional.ignoreRequestIncludes.join(', ') ||
          'none',
      ),
    '- Console exclusions: ' +
      text(
        report.configuration.functional.ignoreConsoleIncludes.join(', ') ||
          'none',
      ),
    '',
  );
  return lines.join('\n');
}

export async function writeReports(
  evidence: EvidenceStore,
  value: AuditReport,
) {
  const report = reportSchema.parse(value);
  for (const format of report.configuration.output.formats) {
    if (format === 'json') await evidence.json('report.json', 'report', report);
    else await evidence.write('report.md', 'report', markdown(report));
  }
  return report;
}
