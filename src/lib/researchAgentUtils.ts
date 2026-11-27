import type { ResearchReport, ResearchSummaryResult } from '../types/jarvis';

export function isSafeExternalUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function parseUrlsFromMultilineInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\n,\s]+/)
        .map((s) => s.trim())
        .filter((s) => isSafeExternalUrl(s)),
    ),
  ).slice(0, 8);
}

export function formatReportFormatLabel(format: ResearchReport['reportFormat']): string {
  switch (format) {
    case 'executive_brief':
      return 'Executive Brief';
    case 'comparative_analysis':
      return 'Comparative Analysis';
    case 'technical_deep_dive':
      return 'Technical Deep-Dive';
    case 'fact_check_audit':
      return 'Fact-Check & Conflict Audit';
    default:
      return 'Research Report';
  }
}

export function buildResearchReportMarkdown(report: ResearchReport): string {
  const lines: string[] = [];
  lines.push(`# ${report.title}`);
  lines.push('');
  lines.push(
    `**Format:** ${formatReportFormatLabel(report.reportFormat)} | **Generated:** ${new Date(report.createdAt).toLocaleString()} | **Sources:** ${report.sources.length}`,
  );
  lines.push(`**Query:** ${report.query}`);
  lines.push('');

  lines.push('## Executive Summary');
  lines.push(report.executiveSummary);
  lines.push('');

  if (report.keyFindings.length > 0) {
    lines.push('## Key Verified Findings');
    report.keyFindings.forEach((f, idx) => {
      const srcs = f.supportingSources.length > 0 ? ` (${f.supportingSources.join(', ')})` : '';
      lines.push(`${idx + 1}. **[${f.confidence.toUpperCase()} confidence]** ${f.claim}${srcs}`);
    });
    lines.push('');
  }

  if (report.reportSections.length > 0) {
    lines.push('## Detailed Report');
    report.reportSections.forEach((sec) => {
      lines.push(`### ${sec.heading}`);
      if (sec.body) lines.push(sec.body);
      if (sec.bullets.length > 0) {
        lines.push('');
        sec.bullets.forEach((b) => lines.push(`- ${b}`));
      }
      lines.push('');
    });
  }

  if (report.sourceComparisons.length > 0) {
    lines.push('## Multi-Source Comparison Matrix');
    report.sourceComparisons.forEach((row) => {
      lines.push(`### ${row.criterion} (${row.consensus})`);
      row.positions.forEach((p) => {
        lines.push(`- **${p.sourceTitle}** [${p.dateOrFreshness}]: ${p.stance}`);
      });
      lines.push(`- **Verdict:** ${row.verdict}`);
      lines.push('');
    });
  }

  if (report.conflictsAndOutdated.length > 0) {
    lines.push('## Outdated & Conflicting Information Audit');
    report.conflictsAndOutdated.forEach((flag) => {
      const kindLabel =
        flag.kind === 'conflict'
          ? 'CONFLICT'
          : flag.kind === 'outdated'
            ? 'OUTDATED'
            : 'UNVERIFIED';
      lines.push(
        `- **[${kindLabel} · ${flag.severity.toUpperCase()}] ${flag.topic}:** ${flag.detail}`,
      );
      if (flag.sourcesInvolved.length > 0) {
        lines.push(`  - Sources involved: ${flag.sourcesInvolved.join(', ')}`);
      }
      lines.push(`  - Recommendation: ${flag.recommendation}`);
    });
    lines.push('');
  }

  if (report.sources.length > 0) {
    lines.push('## Cited Sources');
    report.sources.forEach((s, idx) => {
      const link = isSafeExternalUrl(s.url) ? `[${s.title}](${s.url})` : s.title;
      lines.push(`${idx + 1}. ${link} — ${s.domain} (${s.publishedOrFreshness})`);
    });
    lines.push('');
  }

  return lines.join('\n');
}

export function buildSummaryMarkdown(summary: ResearchSummaryResult): string {
  const lines: string[] = [];
  lines.push(`# ${summary.title}`);
  lines.push(`**Summarized:** ${new Date(summary.createdAt).toLocaleString()}`);
  lines.push('');
  lines.push('## Executive Summary');
  lines.push(summary.executiveSummary);
  lines.push('');
  if (summary.keyTakeaways.length > 0) {
    lines.push('## Key Takeaways');
    summary.keyTakeaways.forEach((t) => lines.push(`- ${t}`));
    lines.push('');
  }
  if (summary.structuredFacts.length > 0) {
    lines.push('## Key Facts & Dates');
    summary.structuredFacts.forEach((f) =>
      lines.push(`- **${f.label}:** ${f.value} (${f.freshness})`),
    );
    lines.push('');
  }
  if (summary.outdatedOrConflictingNotes.length > 0) {
    lines.push('## Freshness & Conflict Checks');
    summary.outdatedOrConflictingNotes.forEach((n) => {
      lines.push(`- **[${n.kind.toUpperCase()} · ${n.severity}] ${n.topic}:** ${n.detail}`);
      lines.push(`  - Recommendation: ${n.recommendation}`);
    });
    lines.push('');
  }
  if (summary.sources.length > 0) {
    lines.push('## Sources');
    summary.sources.forEach((s, i) => {
      const link = isSafeExternalUrl(s.url) ? `[${s.title}](${s.url})` : s.title;
      lines.push(`${i + 1}. ${link} (${s.publishedOrFreshness})`);
    });
  }
  return lines.join('\n');
}
