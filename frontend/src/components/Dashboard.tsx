/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AssessmentProfile, Candidate } from '../types';
import {
  Briefcase,
  Users,
  Send,
  CheckCircle2,
  Hourglass,
  Sparkles,
  FileText,
  ArrowRight,
  CircleAlert,
} from 'lucide-react';
import {
  Panel,
  PanelTitle,
  PanelSubtitle,
  Stat,
  Pill,
  Bar,
  PAButton,
  IconSquare,
  ViewMoreButton,
  EmptyNote,
} from './ui/primitives';
import { useAuth } from '../lib/authContext';

interface DashboardProps {
  assessments: AssessmentProfile[];
  candidates: Candidate[];
  filterRound?: string;
  filterStatus?: string;
  searchQuery?: string;
  onNavigate: (tab: string) => void;
}

function greeting(): string {
  const h = Number(new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23'}).format(new Date()));
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' });
}

interface ActivityItem {
  key: string;
  date: string;
  sortKey: number;
  title: string;
  detail: string;
  tone: 'peach' | 'neutral';
}

export default function Dashboard({
  assessments: allAssessments,
  candidates: allCandidates,
  filterRound = 'ALL',
  filterStatus = 'ALL',
  searchQuery = '',
  onNavigate,
}: DashboardProps) {
  const { user } = useAuth();
  const firstName = (user?.name || 'there').split(' ')[0];
  const assessments = allAssessments.filter(a => filterRound === 'ALL' || a.roundType === filterRound);
  const matchingIds = new Set(assessments.map(a => a.id));
  const query = searchQuery.trim().toLowerCase();
  const candidates = allCandidates.filter(c =>
    (filterRound === 'ALL' || matchingIds.has(c.assessmentId)) &&
    (filterStatus === 'ALL' || (filterStatus === 'PENDING' ? !c.reportStatus : c.reportStatus === filterStatus)) &&
    (!query || c.name.toLowerCase().includes(query) || c.email.toLowerCase().includes(query))
  );

  // ── Metrics (same source data as before) ──
  const activeAssessments = assessments.filter(a => a.isActive);
  const activeCandidates = candidates.filter(c => c.status === 'ACTIVE');
  const totalInvitesSent = candidates.filter(c => c.link !== null).length;
  const reportsGenerated = candidates.filter(c => c.reportStatus === 'GENERATED').length;
  const reportsGenerating = candidates.filter(c => c.reportStatus === 'GENERATING').length;
  const awaiting = candidates.filter(c => !c.reportStatus).length;
  const pendingInvites = candidates.filter(c => c.link === null);

  const technicalCount = assessments.filter(a => a.roundType === 'TECHNICAL').length;
  const basicCount = assessments.filter(a => a.roundType === 'BASIC').length;
  const hrCount = assessments.filter(a => a.roundType === 'HR').length;
  const totalProfiles = assessments.length || 1;

  const techPct = Math.round((technicalCount / totalProfiles) * 100);
  const basicPct = Math.round((basicCount / totalProfiles) * 100);
  const hrPct = Math.round((hrCount / totalProfiles) * 100);

  const assessmentById = new Map(assessments.map(a => [a.id, a]));
  const jobOf = (c: Candidate) => assessmentById.get(c.assessmentId)?.jobTitle ?? 'Unknown role';

  // ── Pipeline journey (honest counts from existing fields) ──
  const stages = [
    { label: 'Resumes', value: candidates.length, icon: FileText, hint: 'in your hiring list' },
    { label: 'Invited', value: totalInvitesSent, icon: Send, hint: 'assessment links sent' },
    { label: 'Evaluated', value: reportsGenerated, icon: CheckCircle2, hint: 'reports ready to view' },
    { label: 'Waiting', value: awaiting, icon: Hourglass, hint: 'report not available yet' },
  ];

  // ── Recent activity timeline ──
  const activity: ActivityItem[] = [
    ...assessments.map(a => ({
      key: `asm-${a.id}`,
      date: a.createdAt,
      sortKey: new Date(a.createdAt).getTime(),
      title: `New ${a.roundType.toLowerCase()} assessment · ${a.jobTitle}`,
      detail: a.isActive ? 'Accepting applications' : 'Not accepting applications',
      tone: 'peach' as const,
    })),
    ...candidates
      .filter(c => c.submittedDate)
      .map(c => ({
        key: `sub-${c.id}`,
        date: c.submittedDate as string,
        sortKey: new Date(c.submittedDate as string).getTime(),
        title: `${c.name} completed the assessment`,
        detail: jobOf(c),
        tone: 'neutral' as const,
      })),
    ...candidates
      .filter(c => c.lastInviteSentAt || c.inviteSentAt)
      .map(c => ({
        key: `inv-${c.id}`,
        date: (c.lastInviteSentAt || c.inviteSentAt) as string,
        sortKey: new Date((c.lastInviteSentAt || c.inviteSentAt) as string).getTime(),
        title: `Assessment link sent to ${c.name}`,
        detail: jobOf(c),
        tone: 'neutral' as const,
      })),
  ]
    .filter(a => !Number.isNaN(a.sortKey))
    .sort((a, b) => b.sortKey - a.sortKey)
    .slice(0, 7);

  // ── Rule-based insights (presentation of existing data) ──
  const coverage = candidates.length > 0 ? Math.round((reportsGenerated / candidates.length) * 100) : 0;
  const roundLeaders = [
    { label: 'Technical', n: technicalCount },
    { label: 'Basic', n: basicCount },
    { label: 'HR', n: hrCount },
  ].sort((a, b) => b.n - a.n);
  const insights: string[] = [];
  if (candidates.length === 0) {
    insights.push('No candidates yet. Upload your first resume to get started.');
  } else {
    insights.push(`${coverage}% of your ${candidates.length} candidates have an evaluation report.`);
    if (pendingInvites.length > 0) {
      insights.push(`${pendingInvites.length} candidate${pendingInvites.length === 1 ? '' : 's'} still waiting for an assessment link.`);
    }
    if (reportsGenerating > 0) {
      insights.push(`${reportsGenerating} report${reportsGenerating === 1 ? ' is' : 's are'} being prepared right now.`);
    }
    if (roundLeaders[0] && roundLeaders[0].n > 0) {
      insights.push(`${roundLeaders[0].label} is your busiest round, with ${roundLeaders[0].n} profile${roundLeaders[0].n === 1 ? '' : 's'}.`);
    }
    if (awaiting === 0 && candidates.length > 0) {
      insights.push('Every candidate has a report. You are all caught up.');
    }
  }

  const needsAttention = pendingInvites.slice(0, 4);

  return (
    <div className="space-y-6 text-foreground font-sans">
      {(filterRound !== 'ALL' || filterStatus !== 'ALL' || query) && <section aria-label="Overview filter results" className="rounded-xl border border-border bg-card p-4 text-sm">
        <p>{candidates.length} of {allCandidates.length} candidates match the selected filters.</p>
        {query && <ul className="mt-2 space-y-1">{candidates.map(c => <li key={c.id}>{c.name} · {jobOf(c)}</li>)}</ul>}
      </section>}
      {/* ── Greeting ── */}
      <div className="ehr-rise flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span aria-hidden className="h-[9px] w-[9px] rounded-[3px] bg-[var(--primary)]" />
            <span className="eyebrow">Hiring overview</span>
          </div>
          <h1 className="mt-1 text-[1.625rem] font-semibold tracking-tight">
            {greeting()}, {firstName}
          </h1>
          <p className="mt-1 text-[0.8125rem] text-muted-foreground">
            Here&rsquo;s a quick look at your hiring progress.
          </p>
        </div>
        <PAButton onClick={() => onNavigate('assessments')} className="hidden sm:inline-flex">
          Create Assessment <ArrowRight className="h-3.5 w-3.5" />
        </PAButton>
      </div>

      {/* ── KPI cards ── */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="ehr-rise ehr-rise-1">
          <Stat
            label="Open jobs"
            value={activeAssessments.length}
            unit="assessments"
            pill={<Pill tone="accent">{activeAssessments.length} Active</Pill>}
            footer="Accepting applications"
            action={<ViewMoreButton onClick={() => onNavigate('assessments')}>View assessments</ViewMoreButton>}
          />
        </div>
        <div className="ehr-rise ehr-rise-2">
          <Stat
            label="Active candidates"
            value={activeCandidates.length}
            unit="people"
            pill={<Pill tone="success">{activeCandidates.length} Active</Pill>}
            footer={`${totalInvitesSent} assessment links sent`}
            action={<ViewMoreButton onClick={() => onNavigate('candidates')}>View Candidate List</ViewMoreButton>}
          />
        </div>
        <div className="ehr-rise ehr-rise-3">
          <Stat
            label="Evaluated reports"
            value={reportsGenerated}
            unit="reports"
            pill={<Pill tone="success"><CheckCircle2 className="h-3 w-3" /> Ready</Pill>}
            footer="AI Evaluation Summary"
            action={<ViewMoreButton onClick={() => onNavigate('candidates')}>View reports</ViewMoreButton>}
          />
        </div>
        <div className="ehr-rise ehr-rise-4">
          <Stat
            label="Needs a report"
            value={awaiting + reportsGenerating}
            unit="waiting"
            pill={
              reportsGenerating > 0
                ? <Pill tone="warning"><Hourglass className="h-3 w-3" /> {reportsGenerating} Active</Pill>
                : <Pill tone="neutral">Nothing waiting</Pill>
            }
            footer="Check Live Updates"
            action={<ViewMoreButton onClick={() => onNavigate('candidates')}>Check System Activity</ViewMoreButton>}
          />
        </div>
      </div>

      {/* ── Pipeline journey ── */}
      <Panel className="ehr-rise ehr-rise-2">
        <div className="flex items-center gap-2.5">
          <IconSquare><Briefcase className="h-4 w-4" /></IconSquare>
          <div>
            <span className="eyebrow block">Overview</span>
            <PanelTitle>Hiring Progress</PanelTitle>
          </div>
        </div>
        <ol className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {stages.map((s, i) => (
            <li key={s.label} className="relative">
              <div
                className={
                  'rounded-2xl border p-4 transition-all duration-200 ' +
                  (s.label === 'Waiting' && s.value > 0
                    ? 'border-[var(--ring)] bg-[var(--primary-soft)]'
                    : 'border-border bg-card')
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <s.icon className="h-4 w-4 text-[var(--accent)]" aria-hidden />
                  <span className="text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                </div>
                <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">{s.value}</div>
                <div className="text-[0.75rem] font-bold">{s.label}</div>
                <div className="text-[0.6875rem] text-muted-foreground">{s.hint}</div>
              </div>
              {i < stages.length - 1 && (
                <ArrowRight
                  aria-hidden
                  className="absolute -right-[18px] top-1/2 z-10 hidden h-4 w-4 -translate-y-1/2 rounded-full border border-border bg-card p-[1px] text-[var(--accent)] lg:block"
                />
              )}
            </li>
          ))}
        </ol>
      </Panel>

      {/* ── Movement + side column ── */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* candidate movement timeline */}
        <Panel className="ehr-rise ehr-rise-3 lg:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <IconSquare><Users className="h-4 w-4" /></IconSquare>
              <div>
                <span className="eyebrow block">Latest updates</span>
                <PanelTitle>Recent Activity</PanelTitle>
              </div>
            </div>
            <ViewMoreButton onClick={() => onNavigate('candidates')}>View all</ViewMoreButton>
          </div>
          {activity.length > 0 ? (
            <div className="ehr-timeline mt-5 space-y-5">
              {activity.map((a) => (
                <div key={a.key} className="relative">
                  <span aria-hidden className={`ehr-timeline-dot${a.tone === 'peach' ? ' done' : ''}`} />
                  <div className="text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                    {fmtDate(a.date)}
                  </div>
                  <div className="mt-0.5 text-[0.8125rem] font-bold">{a.title}</div>
                  <div className="text-xs text-muted-foreground">{a.detail}</div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyNote>No activity yet. Upload your first resume to get started.</EmptyNote>
          )}
        </Panel>

        <div className="space-y-4">
          {/* upcoming / needs attention */}
          <Panel className="ehr-rise ehr-rise-3">
            <div className="flex items-center gap-2.5">
              <IconSquare><CircleAlert className="h-4 w-4" /></IconSquare>
              <div>
                <span className="eyebrow block">Follow-up Tasks</span>
                <PanelTitle>Needs Attention</PanelTitle>
              </div>
            </div>
            {needsAttention.length > 0 ? (
              <ul className="mt-4 space-y-3">
                {needsAttention.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2 border-b border-border pb-3 last:border-0 last:pb-0">
                    <div className="min-w-0">
                      <div className="truncate text-[0.8125rem] font-bold">{c.name}</div>
                      <div className="truncate text-[0.6875rem] text-muted-foreground">{jobOf(c)} · assessment link not sent yet</div>
                    </div>
                    <ViewMoreButton onClick={() => onNavigate('candidates')}>Send link</ViewMoreButton>
                  </li>
                ))}
              </ul>
            ) : (
              <PanelSubtitle className="mt-3">Everyone has received their assessment link. Nothing is waiting.</PanelSubtitle>
            )}
          </Panel>

          {/* AI insights */}
          <Panel className="ehr-rise ehr-rise-4 border-[var(--ring)]/50 bg-[var(--primary-soft)]">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-black/10 bg-primary text-primary-foreground">
                <Sparkles className="h-4 w-4" aria-hidden />
              </span>
              <div>
                <span className="eyebrow block">Suggestions</span>
                <PanelTitle>AI Hiring Insights</PanelTitle>
              </div>
            </div>
            <ul className="mt-4 space-y-2.5">
              {insights.map((tip) => (
                <li key={tip} className="flex items-start gap-2 text-[0.78125rem] leading-relaxed text-foreground">
                  <span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                  {tip}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      {/* ── Round mix + distribution ── */}
      <Panel className="ehr-rise ehr-rise-4">
        <div className="flex items-center gap-2.5">
          <IconSquare><Send className="h-4 w-4" /></IconSquare>
          <div>
            <span className="eyebrow block">Share of assessments</span>
            <PanelTitle>Assessments by Round</PanelTitle>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-bold">
              <span>Technical Round</span>
              <span className="tabular-nums text-[var(--accent)]">{technicalCount} ({techPct}%)</span>
            </div>
            <Bar value={techPct} color="var(--chart-1)" countLabel={`${techPct}%`} />
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-bold">
              <span>Basic Round</span>
              <span className="tabular-nums text-[var(--accent)]">{basicCount} ({basicPct}%)</span>
            </div>
            <Bar value={basicPct} color="var(--chart-2)" countLabel={`${basicPct}%`} />
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-bold">
              <span>HR Screening Round</span>
              <span className="tabular-nums text-[var(--accent)]">{hrCount} ({hrPct}%)</span>
            </div>
            <Bar value={hrPct} color="var(--chart-3)" countLabel={`${hrPct}%`} />
          </div>
        </div>
      </Panel>
    </div>
  );
}
