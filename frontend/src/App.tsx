import {hiringNavigation} from './lib/hrTerminology';
import {AdminHome} from './components/AdminHome';
import {Dialog, DialogContent} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {AppSelect} from '@/src/components/ui/AppSelect';
import {Job} from './lib/hiringApi';
import {hasJobAccess} from './lib/jobAccess';
import {intakeGet} from './lib/resumeIntakeApi';
import {legacyScreensAllowed} from './lib/deploymentMode';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense, useState, useEffect } from 'react';
import { ARJUN_ASSESSMENT, ARJUN_CANDIDATE, savedMailTemplates } from './mockData';
import { AssessmentProfile, Candidate, MailTemplate } from './types';
import {candidateRequest,CandidateManagementError} from './lib/candidateManagementApi';
import ReportsWorkspace from './components/ReportsWorkspace';
import JobsPage from './components/JobsPage';
import {FreeTierAlert} from './components/FreeTierAlert';
import { Toaster } from '@/components/ui/toast';
import {
  ModeToggle,
} from './components/ui/primitives';
import { BrowserRouter, Routes, Route, useLocation, useNavigate, useParams } from 'react-router-dom';
import {recruitmentRequest} from './lib/recruitmentApi';
import { AuthProvider, useAuth } from './lib/authContext';
import { PrivateRoute } from './components/auth/PrivateRoute';
import { ImpersonationBanner } from './components/auth/ImpersonationBanner';
import { LoginPage } from './pages/LoginPage';
import {ProfileLink} from './components/ProfileLink';
import {StaticTeamAvatar,avatarRole} from './components/StaticTeamAvatar';
import {
  FileText,
  LayoutDashboard,
  Users,
  Mail,
  Briefcase,
  ClipboardList,
  Upload,
  UserSearch,
  Menu,
  X,
  Shield,
  LogOut,
  Search,
  RotateCcw,
  SlidersHorizontal,
  ChevronRight,
} from 'lucide-react';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { fetchAssessments, fetchCandidates, updateCandidate, ApiError } from './lib/mongoApi';
import {LoadingState} from './components/ui/LoadingState';

const Dashboard = lazy(() => import('./components/Dashboard'));
const AssessmentsAndAssignments = lazy(() => import('./components/AssessmentsAndAssignments'));
const CandidateManagement = lazy(() => import('./components/CandidateManagement'));
const CandidateDirectory = lazy(() => import('./components/candidates/CandidateDirectory').then(module => ({ default: module.CandidateDirectory })));
const CandidateAssessmentAccess = lazy(() => import('./pages/CandidateAssessmentAccess').then(module => ({ default: module.CandidateAssessmentAccess })));
const ResumeUploadPage = lazy(() => import('./components/ResumeUploadPage'));
const ApplicantsPage = lazy(() => import('./components/ApplicantsPage'));
const ApplicantProfilePage = lazy(() => import('./components/ApplicantProfilePage'));
const DiagnosticsPage = lazy(() => import('./components/DiagnosticsPage'));
const MailTemplates = lazy(() => import('./components/MailTemplates'));
const CustomAssessments = lazy(() => import('./components/CustomAssessments').then(module => ({ default: module.CustomAssessments })));
const ReportDialog = lazy(() => import('./components/ReportDialog'));
const RecruitmentWorkspace = lazy(() => import('./components/recruitment/RecruitmentWorkspace').then(module => ({ default: module.RecruitmentWorkspace })));
const AcceptInvitePage = lazy(() => import('./pages/AcceptInvitePage').then(module => ({ default: module.AcceptInvitePage })));
const PasswordRecoveryPage = lazy(() => import('./pages/PasswordRecoveryPage'));
const GoogleCompletePage = lazy(() => import('./pages/GoogleCompletePage').then(module => ({ default: module.GoogleCompletePage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then(module => ({ default: module.ProfilePage })));
const UsersManagementPage = lazy(() => import('./pages/UsersManagementPage').then(module => ({ default: module.UsersManagementPage })));
const LeadershipDashboard = lazy(() => import('./pages/LeadershipDashboard').then(module => ({ default: module.LeadershipDashboard })));

const MODULE_TABS = [
  { id: 'dashboard', label: 'Overview', short: 'Overview', icon: LayoutDashboard },
  { id: 'jobs', label: 'Jobs', short: 'Jobs', icon: Briefcase },
  { id: 'candidates', label: 'Candidates', short: 'Candidates', icon: Users },
  { id: 'resumes', label: 'Resume Upload', short: 'Resume Upload', icon: Upload },
  { id: 'applicants', label: 'Applicants', short: 'Applicants', icon: UserSearch },
  { id: 'applicant', label: 'Applicant Profile', short: 'Applicant', icon: UserSearch },
  { id: 'assessments', label: 'Assessments', short: 'Assessments', icon: ClipboardList },
  { id: 'reports', label: 'Reports', short: 'Reports', icon: FileText },
  { id: 'templates', label: 'Mail Templates', short: 'Templates', icon: Mail },
];

const NAV_SECTIONS: { heading: string | null; ids: string[] }[] = [
  { heading: null, ids: ['dashboard'] },
  { heading: 'Hiring', ids: ['jobs', 'candidates', 'resumes', 'applicants'] },
  { heading: 'Recruitment', ids: ['recruitment', 'assessments', 'custom-assessments', 'reports', 'templates'] },
  { heading: 'Administration', ids: ['users', 'diagnostics'] },
];

function AdminDashboard() {
  const { user, logout } = useAuth();
  const location=useLocation(),navigate=useNavigate();
  const [activeTab, setActiveTab] = useState<string>(location.pathname.startsWith('/reports')?'reports':['viewer', 'recruiter', 'hr'].includes(user?.role || '') ? 'jobs' : 'dashboard');
  const [uploadJobKey,setUploadJobKey]=useState('');
  const [resumeV2,setResumeV2]=useState(false);
  const [assessmentV2,setAssessmentV2]=useState(false);
  const [candidateMode,setCandidateMode]=useState<'loading'|'enabled'|'legacy'|'error'>('loading');
  const [candidateRetry,setCandidateRetry]=useState(0);
  useEffect(()=>{const controller=new AbortController();setCandidateMode('loading');
    void candidateRequest<{enabled:boolean}>('/capabilities',undefined,'GET',controller.signal)
      .then(value=>{if(!controller.signal.aborted)setCandidateMode(value.enabled?'enabled':legacyScreensAllowed()?'legacy':'error');})
      .catch(cause=>{if(!controller.signal.aborted)setCandidateMode(cause instanceof CandidateManagementError&&cause.status===404&&legacyScreensAllowed()?'legacy':'error');});
    return()=>controller.abort();
  },[user?.userId,user?.role,candidateRetry]);
  const candidateV2=candidateMode==='enabled';
  useEffect(()=>{
    const controller=new AbortController();setAssessmentV2(false);
    void import('./lib/assessmentManagementApi').then(({assessmentRequest})=>assessmentRequest<{enabled:boolean}>('/capabilities',undefined,'GET',controller.signal))
      .then(result=>{if(!controller.signal.aborted)setAssessmentV2(result.enabled);}).catch(()=>undefined);
    return()=>controller.abort();
  },[user?.userId,user?.role]);
  useEffect(()=>{
    if(user?.role!=='viewer'){setResumeV2(false);return;}
    let cancelled=false;
    void intakeGet<{enabled:boolean}>('/capabilities').then(result=>{if(!cancelled)setResumeV2(result.enabled);}).catch(()=>undefined);
    return()=>{cancelled=true;};
  },[user?.userId,user?.role]);
  const [openApplicantId, setOpenApplicantId] = useState<string | null>(null);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);

  // Deep link from Job Details ("View candidate"): opens the existing
  // applicant-profile tab without creating a parallel navigation flow.
  useEffect(() => {
    const handler = (e: Event) => {
      const applicantId = (e as CustomEvent<{ applicantId?: string }>).detail?.applicantId;
      if (applicantId) {
        setOpenApplicantId(applicantId);
        setActiveTab('applicant');
      }
    };
    window.addEventListener('elite:open-applicant', handler);
    return () => window.removeEventListener('elite:open-applicant', handler);
  }, []);

  const canManageUsers = user?.role === 'super_admin' || user?.role === 'admin';
  useEffect(() => {
    if (user?.role === 'super_admin' && location.state?.openTeam) setActiveTab('users');
  }, [user?.role, location.state?.openTeam]);
  useEffect(()=>{const handler=()=>{if(canManageUsers)setActiveTab('users');};window.addEventListener('elite:manage-team',handler);return()=>window.removeEventListener('elite:manage-team',handler);},[canManageUsers]);
  const availableTabs = hiringNavigation([
    ...(['super_admin','admin','recruiter','hr'].includes(user?.role||'')?[{id:'recruitment',label:'Recruitment Tracker',short:'Recruitment',icon:Users}]:[]),
    ...MODULE_TABS.filter(t=>t.id==='resumes'?hasJobAccess(user,'upload')||(resumeV2&&hasJobAccess(user,'view')):t.id==='jobs'?hasJobAccess(user,'view'):true).filter(t => user?.role === 'viewer' ? t.id === 'jobs'||resumeV2&&t.id==='resumes'||assessmentV2&&t.id==='assessments'||candidateV2&&t.id==='candidates' : ['recruiter','hr'].includes(user?.role || '') ? ['jobs', 'resumes','reports',...(assessmentV2?['assessments']:[]),...(candidateV2?['candidates']:[])].includes(t.id) : true),
    ...(canManageUsers
      ? [{ id: 'users', label: 'Team & Access', short: 'Team', icon: Shield, desc: 'Manage team members, roles and invitations' },
         { id: 'diagnostics', label: 'System Health', short: 'Health', icon: SlidersHorizontal, desc: 'Email delivery and background task status' }]
      : []),
    ...(user?.role === 'super_admin' ? [{ id: 'custom-assessments', label: 'Custom Assessment Creator', short: 'Custom Assessment', icon: ClipboardList }] : []),
  ],user?.role);
  useEffect(() => {
    if (user?.role === 'viewer' && activeTab !== 'jobs' && !(resumeV2&&activeTab==='resumes') && !(assessmentV2&&activeTab==='assessments') && !(candidateV2&&activeTab==='candidates')) setActiveTab('jobs');
    if (['recruiter','hr'].includes(user?.role || '') && !['jobs', 'resumes','recruitment','reports',...(assessmentV2?['assessments']:[]),...(candidateV2?['candidates']:[])].includes(activeTab)) setActiveTab('jobs');
  }, [user?.role, activeTab,resumeV2,assessmentV2,candidateV2]);

  // Global Filter State (preserved across navigation views)
  const [filterRound, setFilterRound] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [assessments, setAssessments] = useState<AssessmentProfile[]>(() => {
    try {
      const stored = localStorage.getItem('primehire_assessments');
      let loaded: AssessmentProfile[] = [];
      if (stored) {
        const parsed = JSON.parse(stored) as AssessmentProfile[];
        if (Array.isArray(parsed)) {
          loaded = parsed.filter(a => a && a.id && a.jobId && a.id !== ARJUN_ASSESSMENT.id);
        }
      }
      return loaded;
    } catch { return []; }
  });

  const [candidates, setCandidates] = useState<Candidate[]>(() => {
    try {
      const stored = localStorage.getItem('primehire_candidates');
      let loaded: Candidate[] = [];
      if (stored) {
        const parsed = JSON.parse(stored) as Candidate[];
        if (Array.isArray(parsed)) {
          loaded = parsed.filter(c => c && c.id && c.assessmentId && c.id !== ARJUN_CANDIDATE.id);
        }
      }
      return loaded;
    } catch { return []; }
  });

  const [templates, setTemplates] = useState<MailTemplate[]>(() => savedMailTemplates(user?.orgId));

  const handleSetAssessments = (newAsms: AssessmentProfile[] | ((prev: AssessmentProfile[]) => AssessmentProfile[])) => {
    setAssessments(prev => {
      const next = typeof newAsms === 'function' ? newAsms(prev) : newAsms;
      localStorage.setItem('primehire_assessments', JSON.stringify(next));
      return next;
    });
  };

  const handleSetCandidates = (newCands: Candidate[] | ((prev: Candidate[]) => Candidate[])) => {
    setCandidates(prev => {
      const next = typeof newCands === 'function' ? newCands(prev) : newCands;
      localStorage.setItem('primehire_candidates', JSON.stringify(next));
      return next;
    });
  };

  const handleSetTemplates = (newTemplates: MailTemplate[] | ((prev: MailTemplate[]) => MailTemplate[])) => {
    setTemplates(prev => {
      const next = typeof newTemplates === 'function' ? newTemplates(prev) : newTemplates;
      localStorage.setItem(`primehire_templates:${user?.orgId}`, JSON.stringify(next));
      return next;
    });
  };

  const [isReportOpen, setIsReportOpen] = useState(false);
  const [reportCandidate, setReportCandidate] = useState<Candidate | null>(null);
  const [reportAssessment, setReportAssessment] = useState<AssessmentProfile | null>(null);
  // Phase 3C read cutover: true when the API read failed and the UI is
  // showing localStorage fallback (or empty state in a fresh profile).
  const [apiDown, setApiDown] = useState(false);
  // Distinct from apiDown: the server IS reachable but this role is not
  // allowed to read the directory (HTTP 403). Never misreported as offline.
  const [accessDenied, setAccessDenied] = useState(false);

  // Preferred source of truth: FastAPI + MongoDB. localStorage stays as the
  // temporary fallback (existing hydrate above) until the write cutover.
  useEffect(() => {
    let cancelled = false;
    if (user?.role !== 'super_admin' && user?.role !== 'admin') return;
    (async () => {
      try {
        const [asms, cands] = await Promise.all([fetchAssessments(), fetchCandidates()]);
        if (cancelled) return;
        handleSetAssessments(asms.filter(a => a.id !== ARJUN_ASSESSMENT.id));
        handleSetCandidates(cands.filter(c => c.id !== ARJUN_CANDIDATE.id));
        setApiDown(false);
        setAccessDenied(false);
        console.info(`[DataSource] assessments: mongodb (${asms.length})`);
        console.info(`[DataSource] candidates: mongodb (${cands.length})`);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 403) {
          setAccessDenied(true);
          setApiDown(false);
          console.warn('[DataSource] directory read forbidden for this role — showing locally cached data.');
        } else {
          setApiDown(true);
          setAccessDenied(false);
          console.warn('[DataSource] assessments: localStorage-fallback (FastAPI unreachable)');
          console.warn('[DataSource] candidates: localStorage-fallback (FastAPI unreachable)', err);
          toast.error('We could not reach the server. You are seeing information saved on this device, which may be out of date.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.userId, user?.role]);

  // Server-confirmed status change. The server write goes first; the local
  // state only changes when MongoDB confirms (or when the candidate was
  // never persisted, in which case the change is explicitly local-only).
  const handleToggleCandidateStatus = async (candidateId: string) => {
    const target = candidates.find(c => c.id === candidateId);
    if (!target) return;
    const nextStatus: Candidate['status'] = target.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      const updated = await updateCandidate(candidateId, { status: nextStatus });
      handleSetCandidates(prev => prev.map(c =>
        c.id === candidateId ? { ...updated, candidateStatus: updated.status } : c
      ));
      toast.success(`${updated.name} is now ${String(updated.status).toLowerCase()}.`);
    } catch (err: any) {
      if (!target.mongoId) {
        handleSetCandidates(prev => prev.map(c =>
          c.id === candidateId ? { ...c, status: nextStatus, candidateStatus: nextStatus } : c
        ));
        toast.warning(`${target.name} is now ${String(nextStatus).toLowerCase()} on this device only. The change was not saved to the server.`);
      } else {
        toast.error(`We could not save the change (${err?.message || err}). The status was not changed.`);
      }
    }
  };

  const handleOpenCandidateReport = (candidate: Candidate, assessment: AssessmentProfile) => {
    setReportCandidate(candidate);
    setReportAssessment(assessment);
    setIsReportOpen(true);
  };

  const handleReportUpdated = (updatedCandidates: Candidate[]) => {
    setCandidates(updatedCandidates);
    if (reportCandidate) {
      const refreshed = updatedCandidates.find(c => c.id === reportCandidate.id);
      if (refreshed) setReportCandidate(refreshed);
    }
  };

  const handleSaveMailTemplate = (updated: MailTemplate) => {
    const exists = templates.some(t => t.id === updated.id);
    if (exists) {
      handleSetTemplates(templates.map(t => t.id === updated.id ? updated : t));
    } else {
      handleSetTemplates([...templates, updated]);
    }
  };

  const activeMeta = availableTabs.find(t => t.id === activeTab);
  const hasActiveFilters = filterRound !== 'ALL' || filterStatus !== 'ALL' || searchQuery;

  const tabCount = (id: string): number | null => {
    if(user?.role==='admin'&&['jobs','assessments'].includes(id))return null;
    if (id === 'candidates') return candidateV2?null:candidates.length;
    if (id === 'assessments' || id === 'jobs') return assessments.length;
    if (id === 'templates') return templates.length;
    return null;
  };

  useEffect(()=>{if(location.pathname.startsWith('/reports'))setActiveTab('reports');},[location.pathname]);
  const goTab = (id: string) => {
    if(id==='reports')navigate('/reports');
    else if(location.pathname.startsWith('/reports'))navigate('/');
    setActiveTab(id);
    setIsMobileNavOpen(false);
  };

  const sidebarNav = (
    <div className="flex h-full flex-col">
      {/* brand */}
      <div className="px-4 pt-4 pb-3">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden
            className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-primary text-sm font-semibold text-primary-foreground shadow-[var(--shadow-card)]"
          >
            EH
          </span>
          <span className="text-[1.1875rem] font-semibold tracking-tight text-foreground">Elite HR</span>
        </div>
        <div className="mt-2.5 text-[0.6875rem] font-bold uppercase tracking-[0.18em] text-muted-foreground">
          Hiring Intelligence
        </div>
        <div className="mt-3 h-px bg-border" aria-hidden />
      </div>

      {/* nav */}
      <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 pb-4">
        {NAV_SECTIONS.map((section) => {
          const items = availableTabs.filter(t => section.ids.includes(t.id));
          if (items.length === 0) return null;
          return (
            <div key={section.heading ?? 'top'} className="mb-1">
              {section.heading && (
                <div className="px-3 pb-1.5 pt-4 text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                  {section.heading}
                </div>
              )}
              <ul className="space-y-0.5">
                {items.map(({ id, label, icon: Icon }) => {
                  const isActive = activeTab === id;
                  const count = tabCount(id);
                  return (
                    <li key={id}>
                      <Button variant="ghost"
                        onClick={() => goTab(id)}
                        aria-current={isActive ? 'page' : undefined}
                        className={cn(
                          'group flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-[0.8125rem] font-semibold transition-all duration-150 cursor-pointer',
                          isActive
                            ? 'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground'
                            : 'text-muted-foreground hover:bg-[var(--sidebar-accent)] hover:text-foreground'
                        )}
                      >
                        <Icon
                          className={cn(
                            'h-[17px] w-[17px] shrink-0 transition-colors',
                            isActive ? 'text-primary-foreground' : 'text-muted-foreground group-hover:text-foreground'
                          )}
                        />
                        <span className="flex-1 truncate text-left">{label}</span>
                        {count !== null && (
                          <span
                            className={cn(
                              'rounded-full px-1.5 py-0.5 text-[0.6875rem] font-bold tabular-nums',
                              isActive
                                ? 'bg-transparent text-primary-foreground'
                                : 'bg-muted text-muted-foreground'
                            )}
                          >
                            {count}
                          </span>
                        )}
                        {isActive && <ChevronRight className="h-3.5 w-3.5 text-primary-foreground" />}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="px-3 pb-3"><ProfileLink fullWidth/></div>

      {/* user card */}
      <div className="apple-account border-t border-sidebar-border p-3">
        <div className="flex items-center gap-2.5 rounded-[12px] border border-border bg-card px-3 py-2.5 shadow-[var(--shadow-card)]">
          <StaticTeamAvatar accountId={user?.userId} role={avatarRole(user?.role||'admin')} portrait className="workspace-account-picture"/>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[0.78125rem] font-bold text-foreground">{user?.name || 'Administrator'}</div>
            <div className="text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground capitalize">
              {(user?.role || 'admin').replace('_', ' ')}
            </div>
          </div>
          <Button variant="ghost"
            onClick={logout}
            title="Sign out"
            aria-label="Sign out"
            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-[var(--destructive-soft)] hover:text-[var(--destructive)] cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="apple-app-shell min-h-screen bg-background text-foreground font-sans antialiased">
      <a href="#main-content" className="apple-skip-link">Skip to content</a>
      {/* ── Sidebar (desktop) ─────────────────────────────── */}
      <aside className="fixed inset-y-0 left-0 apple-sidebar z-30 hidden w-[15rem] border-r border-sidebar-border lg:block">
        {sidebarNav}
      </aside>

      {/* ── Sidebar drawer (mobile / tablet) ───────────────── */}
      {isMobileNavOpen && (
        <Dialog open onOpenChange={open=>setIsMobileNavOpen(open)}>
          <DialogContent aria-label="Navigation" showCloseButton={false} className="apple-sidebar top-0 left-0 block h-dvh w-[min(20rem,calc(100vw-2rem))] max-w-none translate-x-0 translate-y-0 rounded-none border-y-0 border-l-0 p-0 lg:hidden">
            <Button variant="ghost" size="icon" onClick={()=>setIsMobileNavOpen(false)} aria-label="Close navigation" className="absolute right-3 top-3 z-10"><X className="h-4 w-4"/></Button>
            {sidebarNav}
          </DialogContent>
        </Dialog>
      )}

      {/* ── Main column ───────────────────────────────────── */}
      <div className="lg:pl-[15rem]">
        {/* slim top bar */}
        <header className="apple-toolbar sticky top-0 z-20 border-b border-border">
          <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4 sm:px-5">
            <Button variant="ghost"
              onClick={() => setIsMobileNavOpen(true)}
              aria-label="Open navigation"
              className="rounded-lg border border-border bg-card p-2 text-muted-foreground shadow-[var(--shadow-card)] transition-colors hover:text-foreground lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </Button>
            <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-[0.78125rem] sm:flex">
              <span className="font-semibold text-muted-foreground">Hiring</span>
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
              <span className="truncate font-bold text-foreground">{activeMeta?.label ?? 'Overview'}</span>
            </nav>
            {activeTab!=='custom-assessments'&&(user?.role!=='admin'||activeTab==='dashboard')&&<div className="relative ml-auto min-w-0 flex-1 max-w-[220px] sm:max-w-[260px]">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="text"
                aria-label="Search candidates"
                placeholder="Search candidates…"
                maxLength={100}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="ehr-input w-full py-2 pl-8 pr-8 text-[0.78125rem]"
              />
              {searchQuery && (
                <Button variant="ghost"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>}
            <ProfileLink/><ModeToggle />
          </div>
        </header>

        {/* slim filter toolbar */}
        {!(user?.role==='admin'&&activeTab==='dashboard')&&!['jobs','resumes','users','diagnostics','recruitment','custom-assessments',...(candidateV2?['candidates']:[])].includes(activeTab) && (
        <div className="mx-auto max-w-6xl px-4 pt-4 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 inline-flex items-center gap-1.5 text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">
              <SlidersHorizontal className="h-3.5 w-3.5" /> Filters
            </span>
            <label className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 shadow-[var(--shadow-card)]">
              <span className="text-[0.6875rem] font-bold uppercase tracking-wide text-muted-foreground">Round</span>
              <AppSelect
                aria-label="Round filter"
                value={filterRound}
                onValueChange={(e) => setFilterRound(e)}
                className="cursor-pointer bg-transparent text-xs font-bold text-foreground focus:outline-none"
              >
                <option value="ALL">All Rounds</option>
                <option value="BASIC">BASIC</option>
                <option value="TECHNICAL">TECHNICAL</option>
                <option value="HR">HR</option>
              </AppSelect>
            </label>
            <label className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 shadow-[var(--shadow-card)]">
              <span className="text-[0.6875rem] font-bold uppercase tracking-wide text-muted-foreground">Report</span>
              <AppSelect
                aria-label="Report filter"
                value={filterStatus}
                onValueChange={(e) => setFilterStatus(e)}
                className="cursor-pointer bg-transparent text-xs font-bold text-foreground focus:outline-none"
              >
                <option value="ALL">All Statuses</option>
                <option value="GENERATED">Evaluated / Generated</option>
                <option value="GENERATING">Generating</option>
                <option value="PENDING">Pending / No Report</option>
              </AppSelect>
            </label>
            {hasActiveFilters && (
              <Button variant="ghost"
                onClick={() => { setFilterRound('ALL'); setFilterStatus('ALL'); setSearchQuery(''); }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border bg-card px-3 py-1.5 text-[0.6875rem] font-bold text-muted-foreground shadow-[var(--shadow-card)] transition-colors hover:text-foreground"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </Button>
            )}
          </div>
        </div>
        )}

        {apiDown && !['resumes','recruitment','reports','custom-assessments',...(candidateV2?['candidates']:[])].includes(activeTab) && (
          <div className="mx-auto max-w-6xl px-4 pt-4 sm:px-6" role="alert">
            <div className="rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-soft)] px-4 py-2 text-xs font-semibold text-[var(--warning)]">
              Server unreachable — showing locally cached data. Changes may not sync until the connection is restored.
            </div>
          </div>
        )}
        {accessDenied && activeTab !== 'reports' && activeTab !== 'recruitment' && !(candidateV2&&activeTab==='candidates') && (
          <div className="mx-auto max-w-6xl px-4 pt-4 sm:px-6" role="alert">
            <div className="rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-muted-foreground shadow-[var(--shadow-card)]">
              Limited access — your role isn&rsquo;t permitted to load some directory data. Showing locally cached data; contact your admin if this looks wrong.
            </div>
          </div>
        )}

        {/* content */}
        <main id="main-content" tabIndex={-1} className="apple-page-content mx-auto max-w-7xl px-4 py-6 outline-none sm:px-6">
          <FreeTierAlert/>
          <Suspense fallback={<LoadingState label="Loading…"/>}>
            {activeTab === 'reports' && <ReportsWorkspace/>}
            {activeTab === 'recruitment' && <RecruitmentWorkspace externalSearch={searchQuery} onSearchChange={setSearchQuery}/>}
            {activeTab === 'dashboard' && (user?.role==='admin'?<AdminHome searchQuery={searchQuery} onNavigate={setActiveTab}/>:<Dashboard
                assessments={assessments}
                candidates={candidates}
                filterRound={filterRound}
                filterStatus={filterStatus}
                searchQuery={searchQuery}
                onNavigate={(tab) => setActiveTab(tab)}
              />
            )}
            {activeTab === 'jobs' && <JobsPage renderAssessments={(job:Job,onViewTable)=><AssessmentsAndAssignments onViewTable={onViewTable} jobScope={job} assessments={assessments} candidates={candidates} templates={templates} onSetAssessments={handleSetAssessments} onSetCandidates={handleSetCandidates} onOpenReport={handleOpenCandidateReport}/>} />}
            {activeTab === 'resumes' && <ResumeUploadPage initialJobKey={uploadJobKey} />}
            {activeTab === 'applicants' && (
              <ApplicantsPage onOpen={(id) => { setOpenApplicantId(id); setActiveTab('applicant'); }} />
            )}
            {activeTab === 'applicant' && openApplicantId && (
              <ApplicantProfilePage applicantId={openApplicantId} onBack={() => setActiveTab('applicants')} />
            )}
            {activeTab === 'diagnostics' && <DiagnosticsPage />}
            {activeTab === 'candidates' && (
              candidateMode==='enabled'?<CandidateDirectory externalSearch={searchQuery} onSearchChange={setSearchQuery}/>:candidateMode==='loading'?<LoadingState compact label="Loading candidates…"/>:candidateMode==='error'?<div role="alert">The Candidates page is not available right now. Please try again later.<Button variant="outline" onClick={()=>setCandidateRetry(v=>v+1)}>Retry</Button></div>:<CandidateManagement
                candidates={candidates}
                assessments={assessments}
                filterRound={filterRound}
                filterStatus={filterStatus}
                searchQuery={searchQuery}
                onToggleCandidateStatus={handleToggleCandidateStatus}
                onOpenReport={handleOpenCandidateReport}
                onSetCandidates={handleSetCandidates}
              />
            )}
            {activeTab === 'assessments' && (
              <AssessmentsAndAssignments
                assessments={assessments}
                candidates={candidates}
                templates={templates}
                onSetAssessments={handleSetAssessments}
                onSetCandidates={handleSetCandidates}
                onOpenReport={handleOpenCandidateReport}
                onOpenCandidates={()=>setActiveTab('candidates')}
              />
            )}
            {activeTab === 'custom-assessments' && user?.role === 'super_admin' && <CustomAssessments/>}
            {activeTab === 'templates' && (
              <MailTemplates
                templates={templates}
                onSaveTemplate={handleSaveMailTemplate}
                onDeleteTemplate={id => handleSetTemplates(templates.filter(t => t.id !== id))}
              />
            )}
            {activeTab === 'users' && <UsersManagementPage onViewAs={() => navigate('/', { replace: true })} />}
          </Suspense>
        </main>
      </div>

      {/* Candidate Evaluation Report Workspace */}
      {isReportOpen && <Suspense fallback={<LoadingState compact label="Loading report…"/>}>
        <ReportDialog
          isOpen={isReportOpen}
          candidate={reportCandidate}
          assessment={reportAssessment}
          allCandidates={candidates}
          onClose={() => setIsReportOpen(false)}
          onReportUpdated={handleReportUpdated}
        />
      </Suspense>}

    </div>
  );
}

function CandidateProfileRoute(){const {id}=useParams();const navigate=useNavigate();return <main className="mx-auto max-w-7xl p-6"><ApplicantProfilePage applicantId={id||''} onBack={()=>navigate(-1)}/></main>;}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<main className="mx-auto max-w-3xl p-6"><LoadingState label="Loading page…"/></main>}>
          <Routes>
            <Route path="/assessment-access" element={<CandidateAssessmentAccess/>}/>
            <Route path="/candidate-profile/:id" element={<PrivateRoute><CandidateProfileRoute/></PrivateRoute>}/>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/forgot-password" element={<PasswordRecoveryPage key="request" />} />
            <Route path="/reset-password" element={<PasswordRecoveryPage key="reset" reset />} />
            <Route path="/profile" element={<PrivateRoute><ImpersonationBanner/><ProfilePage/></PrivateRoute>}/>
            <Route path="/account/profile" element={<PrivateRoute><ImpersonationBanner/><ProfilePage/></PrivateRoute>}/>
            <Route path="/auth/google/complete" element={<GoogleCompletePage/>}/>
            <Route path="/accept-invite" element={<AcceptInvitePage />} />
            <Route
              path="/*"
              element={
                <PrivateRoute>
                  <WorkspaceRoute />
                </PrivateRoute>
              }
            />
          </Routes>
        </Suspense>
        <Toaster />
      </AuthProvider>
    </BrowserRouter>
  );
}

function WorkspaceRoute() {
  const { user } = useAuth();
  return <>
    <ImpersonationBanner />
    <RoleWorkspace key={user && `${user.orgId}:${user.userId}`} />
  </>;
}

function RoleWorkspace() {
  const {user, logout} = useAuth();
  const location=useLocation(),navigate=useNavigate();
  const [hrJobs,setHrJobs]=useState(false);
  const [portalsEnabled,setPortalsEnabled]=useState<boolean|null>(null);
  const reviewer=!!user&&['technical_interviewer','managerial_interviewer','hr'].includes(user.role);
  useEffect(()=>{
    if(!reviewer){setPortalsEnabled(false);return;}
    const controller=new AbortController();setPortalsEnabled(null);
    void recruitmentRequest<{enabled:boolean}>('/capabilities',undefined,'GET',controller.signal)
      .then(value=>{if(!controller.signal.aborted)setPortalsEnabled(value.enabled);})
      .catch(()=>{if(!controller.signal.aborted)setPortalsEnabled(false);});
    return()=>controller.abort();
  },[reviewer,user?.userId]);
  if(user?.role==='leadership')return <LeadershipDashboard/>;
  const reportRoute=location.pathname.startsWith('/reports/')||(reviewer&&location.pathname==='/reports');
  const portalReport=reportRoute&&user?.role==='technical_interviewer'&&portalsEnabled&&location.state?.returnTo;
  const closePortalReport=()=>navigate(-1);
  if(user&&reportRoute&&!portalReport)return <main className="min-h-screen w-full space-y-5 bg-background p-4 sm:p-6"><Button variant="outline" onClick={()=>navigate(location.state?.returnTo||'/')}>Back to workspace</Button><ReportsWorkspace/></main>;
  if(reviewer&&portalsEnabled===null)return <main className="flex min-h-screen items-center justify-center bg-background"><LoadingState compact label="Loading your workspace…" className="max-w-sm"/></main>;
  if(user?.role==='hr'&&hrJobs)return <AdminDashboard key={user?.orgId}/>;
  if (reviewer&&portalsEnabled&&user) return <>
    <RecruitmentWorkspace standalone onOpenJobs={user.role==='hr'&&hasJobAccess(user,'view')?()=>setHrJobs(true):undefined} />
    {portalReport&&<Dialog open onOpenChange={open=>{if(!open)closePortalReport();}}>
      <DialogContent aria-label="Candidate assessment report" showCloseButton={false} className="inset-0 block h-dvh w-full max-w-none translate-x-0 translate-y-0 overflow-y-auto overscroll-contain rounded-none border-0 bg-background p-0 sm:p-0">
        <main className="space-y-5 p-4 sm:p-6">
          <Button variant="outline" onClick={closePortalReport}>Back to workspace</Button>
          <ReportsWorkspace onClose={closePortalReport}/>
        </main>
      </DialogContent>
    </Dialog>}
  </>;
  if(user&&['technical_interviewer','managerial_interviewer'].includes(user.role))return <main className="min-h-screen bg-background p-8"><h1 className="text-xl font-bold">Interviewer workspace</h1><p className="mt-4">Interview pages are not turned on for your company yet. Please contact your administrator.</p><div className="mt-5"><ProfileLink/></div><Button className="mt-6" onClick={logout}>Sign out</Button></main>;
  if (user && ['hr','recruiter','viewer'].includes(user.role) && !hasJobAccess(user,'view')) return <main className="min-h-screen flex items-center justify-center bg-background p-8"><section className="max-w-md rounded-2xl border border-border bg-card p-8"><h1 className="text-xl font-bold">Your account is ready</h1><p className="mt-3 text-sm text-muted-foreground">Your administrator has not given you access to Jobs yet. Please ask them to update your permissions.</p><div className="mt-5"><ProfileLink/></div><Button variant="ghost" className="mt-6 underline" onClick={logout}>Sign out</Button></section></main>;
  return <AdminDashboard key={user?.orgId}/>;
}
