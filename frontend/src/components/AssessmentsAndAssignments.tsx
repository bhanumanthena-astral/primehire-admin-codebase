import { authFetch } from '../lib/authFetch';
import { AssessmentMailPicker } from './AssessmentMailPicker';
import {Job, updateJob} from '../lib/hiringApi';
import {AppSelect} from '@/src/components/ui/AppSelect';
import {Checkbox} from '@/components/ui/checkbox';
import {Modal} from './ui/Modal';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { AssessmentProfile, Question, Candidate, MailTemplate, RoundType, QuestionType, CandidateStatus } from '../types';
import {
  mockCreateAssessment,
  mockToggleAssessmentActive,
  mockGenerateLink,
  mockRegenerateLink,
  mockRescheduleInterview,
  mockResetCandidatePassword,
  mockRegenerateReport,
  mockSendInvite,
  mockBulkSendInvite,
  mockGetInterviewStatus,
  generateId,
  renderTemplate
} from '../mockData';
import {
  createCandidatesBulk,
  updateCandidate,
  deleteCandidate,
  syncCandidateToServer,
} from '../lib/mongoApi';
import { asJobId, asLocalCandidateId, JobId, LocalCandidateId, generate32BitId } from '../lib/primehireIds';
import { primehireClient } from '../lib/primehireClient';
import {
  ChevronRight,
  Plus,
  ArrowLeft,
  Trash2,
  Cpu,
  Calendar,
  Settings,
  Eye,
  UserPlus,
  Check,
  X,
  AlertCircle,
  Clock,
  Lock,
  ExternalLink,
  Copy,
  Send,
  ChevronDown,
  ChevronUp,
  Upload,
  Sparkles,
  Edit,
  Trash,
  CheckCircle,
  HelpCircle,
  FileSpreadsheet,
  AlertTriangle,
  Play,
  Bell,
  History,
  Loader2,
  MailCheck,
  MailQuestion,
  MoreVertical,
  SlidersHorizontal,
  RotateCcw,
  RefreshCw,
  Info
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { SectionHeader, Panel, PanelTitle, Pill, PAButton, IconSquare, EmptyNote, Bar } from './ui/primitives';
import { toast } from '@/components/ui/toast';
import { AssessmentLibrary } from './assessments/AssessmentLibrary';
import {AssessmentAssignmentStatuses} from './candidates/AssessmentAssignmentStatuses';
import {legacyScreensAllowed} from '../lib/deploymentMode';
import { AssessmentPreview } from './assessments/AssessmentPreview';
import { assessmentRequest, AssessmentCapabilities, ManagedAssessment, Config, configFromForm, assessmentFormDate, assessmentInputDate } from '../lib/assessmentManagementApi';

const LAYER2_OPTIONS: Record<string, string[]> = {
  BASIC: ['Overall Score', 'Communication'],
  TECHNICAL: ['Overall Result', 'Technical Analysis (Overall Score)', 'Interview Analysis (Confidence Score)', 'Communication'],
  HR: ['Communication', 'Interview Analysis', 'HR Competency Analysis', 'VILS Competency Analysis', 'Values & Personality']
};

const LAYER3_OPTIONS: Record<string, Record<string, string[]>> = {
  BASIC: {
    'Communication': ['Overall Score', 'Fluency', 'Grammar', 'Pronunciation', 'Vocabulary']
  },
  TECHNICAL: {
    'Communication': ['Overall Score', 'Fluency', 'Grammar', 'Pronunciation', 'Vocabulary']
  },
  HR: {
    'Communication': ['Grammar', 'Fluency', 'Vocabulary', 'Pronunciation'],
    'Interview Analysis': ['Confidence'],
    'HR Competency Analysis': [
      'Self Discipline', 'Time Management', 'Detail Orientation', 'Teamwork', 'Professionalism',
      'Leadership', 'Motivation', 'Learning Ability', 'Adaptability', 'Creativity & Innovation',
      'Positive Attitude', 'Problem Solving'
    ],
    'VILS Competency Analysis': [
      'Leading and Deciding', 'Supporting and Cooperating', 'Interacting and Presenting',
      'Analysing and Interpreting', 'Creating and Conceptualising', 'Organising and Executing',
      'Adapting and Coping', 'Enterprising and Performing'
    ],
    'Values & Personality': ['Personal Values (Big Five)', 'Societal Values', 'Dark Triad Risk Assessment']
  }
};

const LAYER4_OPTIONS: Record<string, string[]> = {
  'Personal Values (Big Five)': ['Openness', 'Extroversion', 'Conscientiousness', 'Agreeableness', 'Neurotic'],
  'Societal Values': [
    'Hedonism', 'Power', 'Stimulation', 'Conformity', 'Universalism',
    'Self Direction', 'Achievement', 'Traditional', 'Benevolence', 'Security'
  ],
  'Dark Triad Risk Assessment': ['Machiavellianism', 'Narcissism', 'Psychopathy']
};

function getScoreScale(round: string, layer2: string | null, layer3: string | null, layer4: string | null): 'scale5' | 'scale3' | null {
  if (round === 'ALL' || !round) return null;

  if (round === 'BASIC') {
    if (layer2 === 'Overall Score') return 'scale5';
    if (layer2 === 'Communication') return 'scale5';
  }

  if (round === 'TECHNICAL') {
    if (layer2 === 'Overall Result') return 'scale5';
    if (layer2 === 'Technical Analysis (Overall Score)') return 'scale5';
    if (layer2 === 'Interview Analysis (Confidence Score)') return 'scale5';
    if (layer2 === 'Communication') return 'scale5';
  }

  if (round === 'HR') {
    if (layer2 === 'Communication') return 'scale5';
    if (layer2 === 'Interview Analysis') return 'scale5';
    if (layer2 === 'HR Competency Analysis') return 'scale3';
    if (layer2 === 'VILS Competency Analysis') return 'scale3';
    if (layer2 === 'Values & Personality') return 'scale3';
  }

  return null;
}

function checkScoreFilter(score: number, scale: 'scale5' | 'scale3', filterValue: string): boolean {
  if (score < 0) return false;

  if (scale === 'scale5') {
    if (filterValue === 'E') return score <= 20;
    if (filterValue === 'D') return score > 20 && score <= 40;
    if (filterValue === 'C') return score > 40 && score <= 60;
    if (filterValue === 'B') return score > 60 && score <= 80;
    if (filterValue === 'A') return score > 80;
  }

  if (scale === 'scale3') {
    if (filterValue === '0 - 30') return score <= 30;
    if (filterValue === '30 - 60') return score > 30 && score <= 60;
    if (filterValue === '60 - 100') return score > 60 && score <= 100;
  }

  return false;
}

function getCandidateScore(
  c: Candidate,
  round: string,
  layer2: string | null,
  layer3: string | null,
  layer4: string | null
): number {
  if (c.reportStatus !== 'GENERATED') return -1;

  // If no specific sub-metric (layer3) or trait (layer4) is selected,
  // we evaluate the overall score directly, as these represent overall evaluation metrics.
  if (!layer3 && !layer4) {
    if (c.simulatedReport?.overallScore !== undefined) {
      return c.simulatedReport.overallScore;
    }
  }

  const metricName = layer4 || layer3 || layer2 || round;

  if (
    (round === 'BASIC' && layer2 === 'Overall Score') ||
    (round === 'TECHNICAL' && (layer2 === 'Overall Result' || layer2 === 'Technical Analysis (Overall Score)'))
  ) {
    if (c.simulatedReport?.overallScore !== undefined) {
      return c.simulatedReport.overallScore;
    }
  }

  const str = c.id + '-' + metricName;
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const score = 15 + Math.abs(hash % 85);
  return score;
}

interface AssessmentsAndAssignmentsProps {
  jobScope?: Job;
  onViewTable?: (assessment: import('../lib/assessmentManagementApi').ManagedAssessment) => void;
  assessments: AssessmentProfile[];
  candidates: Candidate[];
  templates: MailTemplate[];
  onSetAssessments: (asm: AssessmentProfile[]) => void;
  onSetCandidates: React.Dispatch<React.SetStateAction<Candidate[]>>;
  onOpenReport: (candidate: Candidate, assessment: AssessmentProfile) => void;
  onOpenCandidates?: () => void;
}

export default function AssessmentsAndAssignments({
  jobScope,
  onViewTable,
  assessments,
  candidates,
  templates,
  onSetAssessments,
  onSetCandidates,
  onOpenReport,
  onOpenCandidates
}: AssessmentsAndAssignmentsProps) {
  // Navigation inside this module
  // 'LIST' | 'CREATE' | 'DETAIL' | 'UPLOAD' | 'EDIT'
  const [currentView, setCurrentView] = useState<'LIST' | 'CREATE' | 'DETAIL' | 'UPLOAD' | 'EDIT'>('LIST');
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<string | null>(null);
  const [managementState,setManagementState]=useState<'loading'|'enabled'|'legacy'|'error'>('loading');
  const [managementCaps,setManagementCaps]=useState<AssessmentCapabilities|null>(null);
  const [managementError,setManagementError]=useState('');
  const [managementAttempt,setManagementAttempt]=useState(0);
  const [draftRevision,setDraftRevision]=useState<number|null>(null);
  const [formPreview,setFormPreview]=useState<Config|null>(null);
  const [formErrors,setFormErrors]=useState<{field:string;reason:string}[]>([]);
  const managed=managementState==='enabled';
  useEffect(()=>{
    const controller=new AbortController();setManagementState('loading');setManagementError('');
    void assessmentRequest<AssessmentCapabilities>('/capabilities',undefined,'GET',controller.signal)
      .then(result=>{if(!controller.signal.aborted){setManagementCaps(result);setManagementState('enabled');}})
      .catch(error=>{if(!controller.signal.aborted){setManagementState(error.status===404&&legacyScreensAllowed()?'legacy':'error');setManagementError(error.message);}});
    return()=>controller.abort();
  },[managementAttempt]);

  // Detail collapsible sections
  const [expandedDetails, setExpandedDetails] = useState(true);
  const [expandedQuestions, setExpandedQuestions] = useState(false);

  // ==========================================
  // 1. ASSESSMENT LIST VIEW STATE
  // ==========================================
  // (Main state passed via props)

  // ==========================================
  // 2. CREATION MODULE STATE
  // ==========================================
  const [formJobId, setFormJobId] = useState(() => 'JOB-' + generate32BitId());
  const [formJobTitle, setFormJobTitle] = useState('');
  const [formJobDescription, setFormJobDescription] = useState('');
  const [formLanguage, setFormLanguage] = useState('ENGLISH');
  const [formRoundType, setFormRoundType] = useState<RoundType>('TECHNICAL');
  const [formQuestions, setFormQuestions] = useState<Question[]>([
    { id: 'q-1', text: '', type: 'SPEAK_TO_ANSWER', maxDuration: 120, maxScore: 50, weightage: 50 }
  ]);
  const [formStartDate, setFormStartDate] = useState('');
  const [formEndDate, setFormEndDate] = useState('');
  const [editingAssessmentId, setEditingAssessmentId] = useState<string | null>(null);
  const [activeDropdownAsmId, setActiveDropdownAsmId] = useState<string | null>(null);
  const [simulateCreateFailure, setSimulateCreateFailure] = useState(false);
  const [isSavingAssessment, setIsSavingAssessment] = useState(false);

  // ==========================================
  // 3. DETAIL VIEW STATE (Candidate list scoped to selected Assessment)
  // ==========================================
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<LocalCandidateId[]>([]);
  const [deleteConfirmCandId, setDeleteConfirmCandId] = useState<string | null>(null); // Step 1 delete
  const [doubleConfirmCandId, setDoubleConfirmCandId] = useState<string | null>(null); // Step 2 delete
  const [openMenuCandId, setOpenMenuCandId] = useState<string | null>(null); // Candidate actions dropdown menu

  // ==========================================
  // 3b. RESCHEDULE MODAL STATE
  // ==========================================
  const [rescheduleCandId, setRescheduleCandId] = useState<LocalCandidateId | null>(null);
  const [rescheduleStartTime, setRescheduleStartTime] = useState('');
  const [rescheduleEndTime, setRescheduleEndTime] = useState('');
  const [isRescheduling, setIsRescheduling] = useState(false);

  const [inviteTarget, setInviteTarget] = useState<{id?: LocalCandidateId} | null>(null);
  const [inviteTemplateId, setInviteTemplateId] = useState('');
  function chooseInvitation(id?: LocalCandidateId) {
    setInviteTemplateId('');
    setInviteTarget({id});
  }
  const [passwordEditCandId, setPasswordEditCandId] = useState<LocalCandidateId | null>(null);
  const [newCandPassword, setNewCandPassword] = useState('');
  const [isSavingPassword, setIsSavingPassword] = useState(false);

  // ==========================================
  // 5. LINKEDIN FILTERS STATE
  // ==========================================
  const [filterRound, setFilterRound] = useState<'ALL' | 'BASIC' | 'TECHNICAL' | 'HR'>('ALL');
  const [filterLayer2, setFilterLayer2] = useState<string | null>(null);
  const [filterLayer3, setFilterLayer3] = useState<string | null>(null);
  const [filterLayer4, setFilterLayer4] = useState<string | null>(null);
  const [filterScoreValue, setFilterScoreValue] = useState<string | null>(null);

  const handleSetFilterRound = (round: 'ALL' | 'BASIC' | 'TECHNICAL' | 'HR') => {
    setFilterRound(round);
    setFilterLayer2(null);
    setFilterLayer3(null);
    setFilterLayer4(null);
    setFilterScoreValue(null);
  };

  const handleSetFilterLayer2 = (val: string | null) => {
    setFilterLayer2(val);
    setFilterLayer3(null);
    setFilterLayer4(null);
    setFilterScoreValue(null);
  };

  const handleSetFilterLayer3 = (val: string | null) => {
    setFilterLayer3(val);
    setFilterLayer4(null);
    setFilterScoreValue(null);
  };

  const handleSetFilterLayer4 = (val: string | null) => {
    setFilterLayer4(val);
    setFilterScoreValue(null);
  };

  const handleSetFilterScoreValue = (val: string | null) => {
    setFilterScoreValue(val);
  };

  const handleResetAllFilters = () => {
    setFilterRound('ALL');
    setFilterLayer2(null);
    setFilterLayer3(null);
    setFilterLayer4(null);
    setFilterScoreValue(null);
    toast.success('All filters have been cleared.');
  };

  // ==========================================
  // 4. UPLOAD MODULE STATE
  // ==========================================
  const [isDragging, setIsDragging] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [parsedRows, setParsedRows] = useState<any[]>([]); // parsed candidates ready for validation
  const [validationErrors, setValidationErrors] = useState<{ row: number; col: string; type: 'red' | 'yellow'; message: string }[]>([]);
  const [importSearch, setImportSearch] = useState('');

  // Manual Candidate Form fields
  const [manualName, setManualName] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualStartTime, setManualStartTime] = useState('');
  const [manualEndTime, setManualEndTime] = useState('');
  const [timeConsent, setTimeConsent] = useState(false);

  // Dynamic validator that evaluates candidate records in real time
  const runValidation = (rows: any[]) => {
    const errors: { row: number; col: string; type: 'red' | 'yellow'; message: string }[] = [];
    const emailsSeen = new Set<string>();

    rows.forEach((row, index) => {
      const rowNum = index + 1;
      const { name, email, phone, startTime, endTime } = row;

      // 1. Name is mandatory. Allows standard chars and dot "."
      if (!name || name.trim() === '') {
        errors.push({ row: rowNum, col: 'Name', type: 'red', message: 'Please enter a name.' });
      } else {
        const nameRegex = /^[a-zA-Z\s.\-]+$/;
        if (!nameRegex.test(name)) {
          errors.push({ row: rowNum, col: 'Name', type: 'red', message: 'Names can only have letters, spaces, hyphens and dots.' });
        }
      }

      // 2. Email format validation - must contain "@" and dot in domain
      if (!email || email.trim() === '') {
        errors.push({ row: rowNum, col: 'Email', type: 'red', message: 'Please enter an email address.' });
      } else {
        if (!email.includes('@')) {
          errors.push({ row: rowNum, col: 'Email', type: 'red', message: 'The email address needs an "@" symbol.' });
        } else {
          const parts = email.split('@');
          if (parts.length !== 2 || !parts[0] || !parts[1]) {
            errors.push({ row: rowNum, col: 'Email', type: 'red', message: 'Please check the email address. Something is missing before or after the "@".' });
          } else {
            const domain = parts[1];
            if (!domain.includes('.')) {
              errors.push({ row: rowNum, col: 'Email', type: 'red', message: 'The email address must end with something like ".com".' });
            } else {
              const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
              if (!emailRegex.test(email)) {
                errors.push({ row: rowNum, col: 'Email', type: 'yellow', message: 'Email format seems irregular.' });
              }
            }
          }
        }

        // Duplicate email check
        if (emailsSeen.has(email.toLowerCase())) {
          errors.push({ row: rowNum, col: 'Email', type: 'red', message: `Duplicate email detected: ${email}` });
        } else {
          emailsSeen.add(email.toLowerCase());
        }
      }

      // 3. Phone validation - must be exactly 10 digits
      if (phone) {
        const digitsOnly = phone.replace(/\D/g, '');
        if (digitsOnly.length !== 10) {
          errors.push({ row: rowNum, col: 'Phone', type: 'red', message: 'The phone number must have exactly 10 digits.' });
        }
      }

      // 4. Start & End times validation (optional format check if present)
      let isStartValid = false;
      let isEndValid = false;

      if (startTime && startTime.trim() !== '') {
        const d = Date.parse(startTime);
        if (isNaN(d)) {
          errors.push({ row: rowNum, col: 'Start Time', type: 'red', message: 'Start Time must be ISO 8601.' });
        } else {
          isStartValid = true;
        }
      }

      if (endTime && endTime.trim() !== '') {
        const d = Date.parse(endTime);
        if (isNaN(d)) {
          errors.push({ row: rowNum, col: 'End Time', type: 'red', message: 'End Time must be ISO 8601.' });
        } else {
          isEndValid = true;
        }
      }

      if (isStartValid && isEndValid) {
        if (new Date(endTime).getTime() <= new Date(startTime).getTime()) {
          errors.push({ row: rowNum, col: 'Times', type: 'red', message: 'The end time must be after the start time.' });
        }
      }
    });

    return errors;
  };

  // Run dynamic validation instantly when parsedRows array changes
  useEffect(() => {
    const errors = runValidation(parsedRows);
    setValidationErrors(errors);
  }, [parsedRows]);

  // Find active selected assessment
  const activeAssessment = assessments.find(a => a.id === selectedAssessmentId);
  const activeAssessmentCandidates = candidates.filter(c => c.assessmentId === selectedAssessmentId);

  // LinkedIn Cascading Filter Helpers
  const shouldShowLayer3 = (() => {
    if (filterRound === 'BASIC' && filterLayer2 === 'Communication') return true;
    if (filterRound === 'TECHNICAL' && filterLayer2 === 'Communication') return true;
    if (filterRound === 'HR' && filterLayer2) return true;
    return false;
  })();

  const layer3Options = (() => {
    if (filterRound === 'BASIC') {
      return LAYER3_OPTIONS.BASIC[filterLayer2 as keyof typeof LAYER3_OPTIONS.BASIC];
    }
    if (filterRound === 'TECHNICAL') {
      return LAYER3_OPTIONS.TECHNICAL[filterLayer2 as keyof typeof LAYER3_OPTIONS.TECHNICAL];
    }
    if (filterRound === 'HR') {
      return LAYER3_OPTIONS.HR[filterLayer2 as keyof typeof LAYER3_OPTIONS.HR];
    }
    return [];
  })();

  const shouldShowLayer4 = (() => {
    if (filterRound === 'HR' && filterLayer2 === 'Values & Personality' && filterLayer3) return true;
    return false;
  })();

  const layer4Options = (() => {
    if (filterRound === 'HR' && filterLayer2 === 'Values & Personality' && filterLayer3) {
      return LAYER4_OPTIONS[filterLayer3 as keyof typeof LAYER4_OPTIONS];
    }
    return [];
  })();

  const activeScale = getScoreScale(filterRound, filterLayer2, filterLayer3, filterLayer4);

  // Filtered Candidates according to LinkedIn Filter rules
  const filteredCandidates = activeAssessmentCandidates.filter(c => {
    // 1. If Round selection is ALL, return all candidates (optional & additive!)
    if (filterRound === 'ALL') return true;

    // Check if current assessment roundType matches the filterRound.
    // Since we're looking at candidates for the active assessment, if the active assessment's round type
    // is different from filterRound, none should show (retaining strict consistency)
    if (activeAssessment?.roundType !== filterRound) {
      return false;
    }

    // 3. If no scoreFilter is active, we don't filter out by scores (optional & additive!)
    if (!filterScoreValue) return true;

    // Evaluate score & scale
    const score = getCandidateScore(c, filterRound, filterLayer2, filterLayer3, filterLayer4);
    const scale = getScoreScale(filterRound, filterLayer2, filterLayer3, filterLayer4);

    if (score === -1 || !scale) {
      return false; // No report generated yet or invalid cascade path
    }

    return checkScoreFilter(score, scale, filterScoreValue);
  });

  // Total weightage sum computed for TECHNICAL/BASIC
  const totalWeightageSum = formQuestions.reduce((sum, q) => sum + (q.weightage || 0), 0);

  // =========================================================================
  // HANDLERS FOR CREATION MODULE
  // =========================================================================
  const handleAddQuestion = () => {
    const nextIdx = formQuestions.length + 1;
    setFormQuestions(prev => [
      ...prev,
      {
        id: 'q-' + Math.random().toString(36).substring(2, 5),
        text: '',
        type: 'SPEAK_TO_ANSWER',
        maxDuration: 120,
        maxScore: 10,
        weightage: 10
      }
    ]);
  };

  const handleRemoveQuestion = (idx: number) => {
    if (formQuestions.length <= 1) {
      toast.error('Please add at least one question.');
      return;
    }
    setFormQuestions(prev => prev.filter((_, i) => i !== idx));
  };

  const handleUpdateQuestion = (idx: number, updates: Partial<Question>) => {
    setFormQuestions(prev => prev.map((q, i) => {
      if (i === idx) {
        const updated = { ...q, ...updates };
        // Clean conditional fields if question type changes
        if (updates.type === 'MCQ') {
          delete updated.referenceAnswer;
          delete updated.criteria;
          if (!updated.options || updated.options.length === 0) {
            updated.options = ['Option A', 'Option B'];
            updated.correctOption = 'Option A';
          }
        } else if (updates.type === 'SPEAK_TO_ANSWER') {
          delete updated.options;
          delete updated.correctOption;
          if (formRoundType === 'TECHNICAL') {
            updated.referenceAnswer = '';
          } else if (formRoundType === 'BASIC') {
            updated.criteria = '';
          }
        }
        return updated;
      }
      return q;
    }));
  };

  const handleCreateAssessmentSubmit = async () => {
    setFormErrors([]);
    if(managed&&!managementCaps?.canManage){toast.error('You do not have permission to change assessments. Please contact your administrator.');return;}
    // 1. Check required headers
    if (!formJobId.trim() || !formJobTitle.trim() || !formJobDescription.trim()) {
      toast.error('Please fill in the job reference, job title and job description.');
      return;
    }

    // 2. Validate Start and End Dates
    if (!formStartDate) {
      toast.error('Please choose a start date.');
      return;
    }
    if (!formEndDate) {
      toast.error('Please choose an end date.');
      return;
    }
    if (new Date(formEndDate) <= new Date(formStartDate)) {
      toast.error('The end date must be after the start date.');
      return;
    }

    // 3. Validate Questions text
    for (let i = 0; i < formQuestions.length; i++) {
      if (!formQuestions[i].text.trim()) {
        toast.error(`Please write the text for question ${i + 1}.`);
        return;
      }
      // MCQ Validation
      if (formQuestions[i].type === 'MCQ') {
        const opts = formQuestions[i].options || [];
        if (opts.length === 0 || opts.some(o => !o.trim())) {
          toast.error(`Question ${i + 1} (multiple choice) needs every answer option filled in.`);
          return;
        }
        if (!formQuestions[i].correctOption || !opts.includes(formQuestions[i].correctOption!)) {
          toast.error(`Question ${i + 1}: please pick the correct answer from its options.`);
          return;
        }
      }
      // Speak Validation
      if (formQuestions[i].type === 'SPEAK_TO_ANSWER') {
        if ((formRoundType === 'TECHNICAL'||managed&&formRoundType==='HR') && !formQuestions[i].referenceAnswer?.trim()) {
          toast.error(`Question ${i + 1} (technical) needs a model answer.`);
          return;
        }
        if (formRoundType === 'BASIC' && !formQuestions[i].criteria?.trim()) {
          setFormErrors([{field:`questions.${i}.criteria`,reason:'Enter grading criteria before previewing.'}]);
          document.querySelector<HTMLTextAreaElement>(`[aria-label="Question ${i + 1} grading criteria"]`)?.focus();
          return;
        }
      }
    }

    // 4. Technical/Basic weightage validation
    if (formRoundType !== 'HR' && totalWeightageSum !== 100) {
      toast.error(`The question weightings must add up to exactly 100%. They currently add up to ${totalWeightageSum}%.`);
      return;
    }

    // Simulate failure flag check
    if (simulateCreateFailure) {
      toast.error('We could not save the assessment. Everything you entered is still here, so you can try again.');
      return;
    }

    if(managed){
      const invalid=formQuestions.flatMap((question,index)=>{
        const errors:{field:string;reason:string}[]=[];
        if(!Number.isInteger(question.maxDuration)||question.maxDuration<=0||question.maxDuration>3600)errors.push({field:`questions.${index}.maxDuration`,reason:'Duration must be a positive integer up to 3,600 seconds.'});
        if(formRoundType!=='HR'&&(!Number.isFinite(question.maxScore)||question.maxScore!<=0))errors.push({field:`questions.${index}.maxScore`,reason:'Max score must be positive.'});
        if(formRoundType!=='HR'&&(!Number.isFinite(question.weightage)||question.weightage!<0||question.weightage!>100))errors.push({field:`questions.${index}.weightage`,reason:'Weightage must be between 0 and 100.'});
        return errors;
      });
      if(invalid.length){setFormErrors(invalid);return;}
      setFormPreview(configFromForm({jobId:formJobId,jobTitle:formJobTitle,jobDescription:formJobDescription,language:formLanguage,
        roundType:formRoundType,questions:formQuestions,startDate:assessmentFormDate(formStartDate),endDate:assessmentFormDate(formEndDate)}));
      return;
    }

    // Handle Edit Save
    if (editingAssessmentId) {
      setIsSavingAssessment(true);
      try {
        const updatedList = assessments.map(a => {
          if (a.id === editingAssessmentId) {
            return {
              ...a,
              jobTitle: formJobTitle,
              jobDescription: formJobDescription,
              language: formLanguage,
              questions: formQuestions,
              startDate: new Date(formStartDate).toISOString(),
              endDate: new Date(formEndDate).toISOString()
            };
          }
          return a;
        });
        onSetAssessments(updatedList);
        toast.success(`Assessment "${formJobTitle}" has been updated.`);

        // Reset Creation Fields
        setEditingAssessmentId(null);
        setFormJobId('JOB-' + generate32BitId());
        setFormJobTitle('');
        setFormJobDescription('');
        setFormQuestions([{ id: 'q-1', text: '', type: 'SPEAK_TO_ANSWER', maxDuration: 120, maxScore: 50, weightage: 50 }]);
        setFormStartDate('');
        setFormEndDate('');
        setCurrentView('LIST');
      } catch (err: any) {
        toast.error('We could not update the assessment. ' + err.message);
      } finally {
        setIsSavingAssessment(false);
      }
      return;
    }

    setIsSavingAssessment(true);
    try {
      const payload: Omit<AssessmentProfile, 'id' | 'createdAt' | 'deactivatedAt'> = {
        jobId: asJobId(formJobId),
        jobTitle: formJobTitle,
        jobDescription: formJobDescription,
        language: formLanguage,
        roundType: formRoundType,
        isActive: true,
        questions: formQuestions,
        startDate: new Date(formStartDate).toISOString(),
        endDate: new Date(formEndDate).toISOString()
      };

      // Call the real API (no silent fallback)
      const newAsm = await mockCreateAssessment(payload);
      onSetAssessments([newAsm, ...assessments]);

      toast.success(`Assessment "${newAsm.jobTitle}" has been created.`);

      // Reset Creation Fields and generate a new Job ID
      setFormJobId('JOB-' + generate32BitId());
      setFormJobTitle('');
      setFormJobDescription('');
      setFormQuestions([{ id: 'q-1', text: '', type: 'SPEAK_TO_ANSWER', maxDuration: 120, maxScore: 50, weightage: 50 }]);
      setFormStartDate('');
      setFormEndDate('');
      setCurrentView('LIST');
    } catch (err: any) {
      console.error('[Create Assessment Error]', err);
      const rawMsg = err.message || 'Unknown error';
      const isAuth = /401|invalid credentials|not configured|PRIMEHIRE_ACCESS_KEY/i.test(rawMsg);
      // Keep entered form data intact on failure (no reset here) so nothing is lost.
      toast.error('Failed to create assessment: ' + rawMsg, {
        duration: isAuth ? 10000 : 5000,
      });
    } finally {
      setIsSavingAssessment(false);
    }
  };

  const handleStartEditAssessment = (asm: AssessmentProfile) => {
    if(managed&&!(asm as ManagedAssessment).canEdit){toast.error('Questions cannot be changed after the assessment is published.');return;}
    setDraftRevision((asm as ManagedAssessment).revision||null);setFormErrors([]);setFormPreview(null);
    setEditingAssessmentId(asm.id);
    setFormJobId(asm.jobId);
    setFormJobTitle(asm.jobTitle);
    setFormJobDescription(asm.jobDescription);
    setFormLanguage(asm.language);
    setFormRoundType(asm.roundType);
    setFormQuestions(asm.questions.map(question=>asm.roundType==='BASIC'&&question.type==='SPEAK_TO_ANSWER'
      ? {...question,criteria:question.criteria||question.referenceAnswer||''}:question));

    // Convert ISO string back to local datetime-local format: 'YYYY-MM-DDTHH:mm'
    const formatToDatetimeLocal = (isoStr?: string) => {
      if (!isoStr) return '';
      try {
        const d = new Date(isoStr);
        if (isNaN(d.getTime())) return '';
        const pad = (num: number) => num.toString().padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      } catch {
        return '';
      }
    };

    setFormStartDate(managed?assessmentInputDate(asm.startDate):formatToDatetimeLocal(asm.startDate));
    setFormEndDate(managed?assessmentInputDate(asm.endDate):formatToDatetimeLocal(asm.endDate));
    setCurrentView('EDIT');
  };

  const startManagedAssessment=()=>{
    setEditingAssessmentId(null);setDraftRevision(null);setFormPreview(null);setFormErrors([]);
    setFormJobId(jobScope?.assessmentJobId||jobScope?.jobKey||'JOB-'+generate32BitId());setFormJobTitle(jobScope?.title||'');setFormJobDescription(jobScope?.jdText||jobScope?.description||'');setFormLanguage('ENGLISH');setFormRoundType('TECHNICAL');
    setFormQuestions([{id:'q-1',text:'',type:'SPEAK_TO_ANSWER',maxDuration:120,maxScore:50,weightage:50}]);setFormStartDate('');setFormEndDate('');setCurrentView('CREATE');
  };
  const saveManagedDraft=async()=>{
    if(!formPreview||isSavingAssessment)return;
    setIsSavingAssessment(true);setFormErrors([]);
    try{
      await assessmentRequest<ManagedAssessment>(editingAssessmentId?'/'+encodeURIComponent(editingAssessmentId):'',
        {config:formPreview,...(editingAssessmentId?{expectedRevision:draftRevision}:{})},editingAssessmentId?'PUT':'POST');
      setFormPreview(null);setEditingAssessmentId(null);setCurrentView('LIST');toast.success(editingAssessmentId?'Assessment saved.':'Draft saved. Review the details before you publish it.');
    }catch(error:any){setFormErrors(error.fields?.length?error.fields:[{field:'Assessment',reason:error.message}]);}
    finally{setIsSavingAssessment(false);}
  };

  // =========================================================================
  // HANDLERS FOR DETAIL / ASSIGNMENT PIPELINE
  // =========================================================================
  const handleToggleAssessmentActiveState = async (id: string) => {
    try {
      const updatedList = await mockToggleAssessmentActive(assessments, id);
      onSetAssessments(updatedList);
      const target = updatedList.find(a => a.id === id);
      toast.success(`Assessment is now ${target?.isActive ? 'active' : 'inactive'}`);
    } catch (err: any) {
      toast.error('We could not change the assessment status. ' + err.message);
    }
  };

  // =========================================================================
  // SERVER PERSISTENCE (candidate write path: React -> FastAPI -> MongoDB).
  // Local state updates first for responsiveness; these helpers then mirror
  // the fresh state to the server. Failures are reported, never silent.
  // =========================================================================
  const pushStatusToServer = async (ids: string[], status: 'ACTIVE' | 'INACTIVE') => {
    const targets = candidates.filter(c => ids.includes(c.id) && c.mongoId);
    if (targets.length === 0) return;
    const results = await Promise.allSettled(
      targets.map(c => updateCandidate(c.id, { status })),
    );
    const failed = results.filter(r => r.status === 'rejected').length;
    if (failed > 0) {
      toast.warning(`We could not save the change for ${failed} candidate${failed===1?'':'s'}. It is only visible on this device for now.`);
    }
  };

  const pushCandidatesToServer = async (list: Candidate[]): Promise<number> => {
    const targets = list.filter(c => c.mongoId);
    if (targets.length === 0) return 0;
    const results = await Promise.allSettled(targets.map(c => syncCandidateToServer(c)));
    return results.filter(r => r.status === 'rejected' || r.value === 'failed').length;
  };

  const handleGenerateCandidateLink = async (candId: LocalCandidateId) => {
    if (!activeAssessment) return;
    const cand = candidates.find(c => c.id === candId);
    if (cand && cand.status !== 'ACTIVE') {
      toast.error('This candidate is inactive. Activate them before creating an assessment link.');
      return;
    }

    // Set rowLoading to true for this specific candidate to disable the button and show a spinner
    onSetCandidates(prev => prev.map(c => c.id === candId ? { ...c, rowLoading: true } : c));

    try {
      const updated = await mockGenerateLink([candId], candidates, activeAssessment.roundType, activeAssessment.jobId);
      onSetCandidates(updated);
      toast.success('Assessment link and password created.');
      const failed = await pushCandidatesToServer(updated.filter(c => c.id === candId));
      if (failed > 0) {
        toast.warning('The link was created, but we could not save it to the server. Other people may not see it yet.');
      }
    } catch (err: any) {
      // Revert loading state
      onSetCandidates(prev => prev.map(c => c.id === candId ? { ...c, rowLoading: false } : c));
      toast.error('We could not create the assessment link. ' + err.message);
    }
  };

  const handleOpenRescheduleModal = (candId: LocalCandidateId) => {
    if (!activeAssessment) return;
    const cand = candidates.find(c => c.id === candId);
    if (cand && cand.status !== 'ACTIVE') {
      toast.error('This candidate is inactive. Activate them before changing their schedule.');
      return;
    }
    if (!cand?.interviewId) {
      toast.error('This candidate does not have an assessment yet. Create an assessment link first.');
      return;
    }
    // Pre-fill with current schedule or empty
    const formatToDatetimeLocal = (isoStr?: string | null) => {
      if (!isoStr) return '';
      try {
        const d = new Date(isoStr);
        if (isNaN(d.getTime())) return '';
        const pad = (num: number) => num.toString().padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      } catch {
        return '';
      }
    };
    setRescheduleStartTime(formatToDatetimeLocal(cand.startTime));
    setRescheduleEndTime(formatToDatetimeLocal(cand.endTime));
    setRescheduleCandId(candId);
  };

  const handleRescheduleSubmit = async () => {
    if (!rescheduleCandId) return;

    if (!rescheduleStartTime) {
      toast.error('Please choose a new start time.');
      return;
    }
    if (!rescheduleEndTime) {
      toast.error('Please choose a new end time.');
      return;
    }
    if (new Date(rescheduleEndTime) <= new Date(rescheduleStartTime)) {
      toast.error('The end time must be after the start time.');
      return;
    }

    setIsRescheduling(true);
    try {
      const startIso = new Date(rescheduleStartTime).toISOString();
      const endIso = new Date(rescheduleEndTime).toISOString();

      const updated = await mockRescheduleInterview(rescheduleCandId, candidates, startIso, endIso);
      onSetCandidates(updated);
      toast.success('The schedule has been updated.');
      if (await pushCandidatesToServer(updated.filter(c => c.id === rescheduleCandId)) > 0) {
        toast.warning('The schedule was changed, but we could not save it to the server. Other people may not see it yet.');
      }
      setRescheduleCandId(null);
      setRescheduleStartTime('');
      setRescheduleEndTime('');
    } catch (err: any) {
      toast.error('We could not change the schedule. ' + err.message);
    } finally {
      setIsRescheduling(false);
    }
  };

  const handleUpdatePasswordSubmit = async () => {
    if (!passwordEditCandId) return;
    if (!newCandPassword.trim()) {
      toast.error('Please enter a new password.');
      return;
    }

    setIsSavingPassword(true);
    try {
      const updated = await mockResetCandidatePassword(passwordEditCandId, candidates, newCandPassword.trim());
      onSetCandidates(updated);
      toast.success('The candidate\'s password has been updated.');
      setPasswordEditCandId(null);
      setNewCandPassword('');
    } catch (err: any) {
      toast.error('We could not update the password. ' + err.message);
    } finally {
      setIsSavingPassword(false);
    }
  };

  const handleRegenerateReport = async (candId: LocalCandidateId) => {
    try {
      const updated = await mockRegenerateReport(candId, candidates);
      onSetCandidates(updated);
      toast.success('We are preparing a new report. The status will change to Analyzing until it is ready.');
      if (await pushCandidatesToServer(updated.filter(c => c.id === candId)) > 0) {
        toast.warning('A new report was requested, but we could not save the status to the server. Other people may not see it yet.');
      }
    } catch (err: any) {
      toast.error('We could not prepare a new report. ' + err.message);
    }
  };

  // Legacy fallback: regenerate link for candidates without an interviewId
  const handleRegenerateCandidateLink = async (candId: LocalCandidateId) => {
    if (!activeAssessment) return;
    const cand = candidates.find(c => c.id === candId);
    if (cand && cand.status !== 'ACTIVE') {
      toast.error('This candidate is inactive. Activate them before creating a new link.');
      return;
    }
    try {
      const updated = await mockRegenerateLink(candId, candidates, activeAssessment.roundType, activeAssessment.jobId);
      onSetCandidates(updated);
      toast.success('The old link no longer works. A new link and password were created.');
      if (await pushCandidatesToServer(updated.filter(c => c.id === candId)) > 0) {
        toast.warning('A new link was created, but we could not save it to the server. Other people may not see it yet.');
      }
    } catch (err: any) {
      toast.error('We could not create a new link. ' + err.message);
    }
  };

  const [syncingCandidateId, setSyncingCandidateId] = useState<string | null>(null);

  const handleCheckCandidateStatus = async (candId: LocalCandidateId) => {
    setSyncingCandidateId(candId);
    try {
      const updated = await mockGetInterviewStatus(candId, candidates);
      onSetCandidates(updated);
      const target = updated.find(c => c.id === candId);
      if (await pushCandidatesToServer(updated.filter(c => c.id === candId)) > 0) {
        toast.warning('We found the latest status, but could not save it. Please try again.');
      } else if (target?.submittedDate) {
        toast.success(`Status updated. The assessment was completed on ${target.submittedDate}.`);
      } else {
        toast.info('The candidate has not completed the assessment yet.');
      }
    } catch (err: any) {
      toast.error('We could not check the latest status. ' + err.message);
    } finally {
      setSyncingCandidateId(null);
    }
  };

  const sendEmailViaApi = async (toEmail: string, toName: string, subject: string, plainTextBody: string) => {
    const htmlBody = `
      <div style="font-family: sans-serif; font-size: 14px; color: #111827; line-height: 1.6; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 8px;">
        ${plainTextBody.split('\n').map(line => line.trim() ? `<div>${line.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</div>` : '<br/>').join('')}
      </div>
    `;

    const response = await authFetch('/api/send-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        toEmail,
        toName,
        subject,
        htmlBody
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      let parsedErr = errText;
      try {
        const json = JSON.parse(errText);
        parsedErr = json.detail || json.error || errText;
      } catch {
        // use errText as is
      }
      throw new Error(parsedErr || `Server error ${response.status}`);
    }

    return await response.json();
  };

  const handleSendInvite = async (candId: LocalCandidateId, template: MailTemplate) => {
    const target = candidates.find(c => c.id === candId);
    if (!target) return;

    if (!target.link) {
      toast.error('Create an assessment link before sending the invitation.');
      return;
    }
    if (target.submittedDate) {
      toast.error('This candidate has already completed the assessment, so no invitation is needed.');
      return;
    }
    if (target.status === 'INACTIVE') {
      toast.error('This candidate is inactive. Activate them before sending an email.');
      return;
    }

    // Set row loading & mailStatus
    onSetCandidates(prev => prev.map(c => c.id === candId ? { ...c, rowLoading: true, mailStatus: 'Sending' } : c));

    try {
      const { subject, body } = renderTemplate(template, target, activeAssessment!);

      await sendEmailViaApi(target.email, target.name, subject, body);

      const nowIso = new Date().toISOString();
      onSetCandidates(prev => prev.map(c => {
        if (c.id === candId) {
          return {
            ...c,
            rowLoading: false,
            inviteSent: true,
            inviteSentAt: nowIso,
            lastInviteSentAt: nowIso,
            mailStatus: 'Invite Sent' as const
          };
        }
        return c;
      }));
      toast.success(`Invitation email sent to ${target.name}.`);
      const inviteSynced: Candidate = {
        ...target,
        rowLoading: false,
        inviteSent: true,
        inviteSentAt: nowIso,
        lastInviteSentAt: nowIso,
        mailStatus: 'Invite Sent' as const,
      };
      if (await syncCandidateToServer(inviteSynced) === 'failed') {
        toast.warning('The invitation was sent, but we could not save that to the server. Other people may not see it yet.');
      }
    } catch (err: any) {
      onSetCandidates(prev => prev.map(c => c.id === candId ? { ...c, rowLoading: false, mailStatus: 'Failed' } : c));
      toast.error(`We could not send the invitation. ${err.message}`);
    }
  };

  const handleSendReminder = async (candId: LocalCandidateId) => {
    const target = candidates.find(c => c.id === candId);
    if (!target) return;

    if (!target.lastInviteSentAt && !target.inviteSent) {
      toast.error('Send the invitation first, then you can send a reminder.');
      return;
    }
    if (target.submittedDate) {
      toast.error('This candidate has already completed the assessment, so no reminder is needed.');
      return;
    }
    if (target.status === 'INACTIVE') {
      toast.error('This candidate is inactive. Activate them before sending a reminder.');
      return;
    }
    const isExpired = new Date() > new Date(target.endTime);
    if (isExpired || target.interviewExpired) {
      toast.error('This assessment has expired. Change the schedule before sending a reminder.');
      return;
    }

    // Set row loading & mailStatus
    onSetCandidates(prev => prev.map(c => c.id === candId ? { ...c, rowLoading: true, mailStatus: 'Sending' } : c));

    try {
      const template = templates.find(t => t.type === 'REMINDER') || templates.find(t => t.id === 'tpl-reminder') || templates[0];
      if (!template) {
        throw new Error('No reminder email template found.');
      }

      const { subject, body } = renderTemplate(template, target, activeAssessment!);

      await sendEmailViaApi(target.email, target.name, subject, body);

      const nowIso = new Date().toISOString();
      onSetCandidates(prev => prev.map(c => {
        if (c.id === candId) {
          return {
            ...c,
            rowLoading: false,
            lastReminderSentAt: nowIso,
            reminderCount: (c.reminderCount || 0) + 1,
            mailStatus: 'Reminder Sent' as const
          };
        }
        return c;
      }));
      toast.success(`Reminder email sent to ${target.name}.`);
      const reminderSynced: Candidate = {
        ...target,
        rowLoading: false,
        lastReminderSentAt: nowIso,
        reminderCount: (target.reminderCount || 0) + 1,
        mailStatus: 'Reminder Sent' as const,
      };
      if (await syncCandidateToServer(reminderSynced) === 'failed') {
        toast.warning('The reminder was sent, but we could not save that to the server. Other people may not see it yet.');
      }
    } catch (err: any) {
      onSetCandidates(prev => prev.map(c => c.id === candId ? { ...c, rowLoading: false, mailStatus: 'Failed' } : c));
      toast.error(`We could not send the reminder. ${err.message}`);
    }
  };

  const handleBulkGenerateLinks = async () => {
    if (selectedCandidateIds.length === 0 || !activeAssessment) {
      toast.error('Please select at least one candidate first.');
      return;
    }
    const activeSelectedIds = selectedCandidateIds.filter(id => {
      const cand = candidates.find(c => c.id === id);
      return cand && cand.status === 'ACTIVE';
    });
    if (activeSelectedIds.length === 0) {
      toast.error('None of the selected candidates are active, so no links were created.');
      return;
    }

    // Set rowLoading to true for all active selected candidates to show spinners and disable actions
    onSetCandidates(prev => prev.map(c => activeSelectedIds.includes(c.id) ? { ...c, rowLoading: true } : c));

    try {
      const updated = await mockGenerateLink(activeSelectedIds, candidates, activeAssessment.roundType, activeAssessment.jobId);
      onSetCandidates(updated);
      if (activeSelectedIds.length < selectedCandidateIds.length) {
        toast.success(`Created links for ${activeSelectedIds.length} active candidate${activeSelectedIds.length===1?'':'s'}. Inactive candidates were skipped.`);
      } else {
        toast.success('Links created for all selected candidates.');
      }
      if (await pushCandidatesToServer(updated.filter(c => activeSelectedIds.includes(c.id))) > 0) {
        toast.warning('Links were created, but we could not save some of them to the server.');
      }
      setSelectedCandidateIds([]);
    } catch (err: any) {
      // Revert loading states on error
      onSetCandidates(prev => prev.map(c => activeSelectedIds.includes(c.id) ? { ...c, rowLoading: false } : c));
      toast.error('We could not create the links. ' + err.message);
    }
  };

  const handleBulkSendInvites = async (template: MailTemplate) => {
    const selectedActiveCands = activeAssessmentCandidates.filter(c => selectedCandidateIds.includes(c.id));
    // Rule: selected rows with generated links only, must be active and not completed
    const targetCands = selectedActiveCands.filter(c => (c.link !== null && c.link !== '') && c.status === 'ACTIVE' && !c.submittedDate);

    if (targetCands.length === 0) {
      toast.error('None of the selected candidates can be invited right now. They need to be active, have an assessment link, and not have completed the assessment.');
      return;
    }

    // Set row loading for all targets
    onSetCandidates(prev => prev.map(c =>
      targetCands.some(tc => tc.id === c.id)
        ? { ...c, rowLoading: true, mailStatus: 'Sending' }
        : c
    ));

    let successCount = 0;
    let failCount = 0;
    let inviteSyncFailCount = 0;

    const promises = targetCands.map(async (cand) => {
      try {
        const { subject, body } = renderTemplate(template, cand, activeAssessment!);
        await sendEmailViaApi(cand.email, cand.name, subject, body);
        successCount++;

        const nowIso = new Date().toISOString();
        onSetCandidates(prev => prev.map(c => {
          if (c.id === cand.id) {
            return {
              ...c,
              rowLoading: false,
              inviteSent: true,
              inviteSentAt: nowIso,
              lastInviteSentAt: nowIso,
              mailStatus: 'Invite Sent' as const
            };
          }
          return c;
        }));
        const synced: Candidate = {
          ...cand,
          rowLoading: false,
          inviteSent: true,
          inviteSentAt: nowIso,
          lastInviteSentAt: nowIso,
          mailStatus: 'Invite Sent' as const,
        };
        if (await syncCandidateToServer(synced) === 'failed') inviteSyncFailCount++;
      } catch (err: any) {
        console.error(`Bulk invite fail for ${cand.email}:`, err);
        failCount++;
        onSetCandidates(prev => prev.map(c => {
          if (c.id === cand.id) {
            return {
              ...c,
              rowLoading: false,
              mailStatus: 'Failed' as const
            };
          }
          return c;
        }));
      }
    });

    await Promise.all(promises);

    if (successCount > 0) {
      toast.success(`Invitations sent to ${successCount} candidate${successCount===1?'':'s'}.`);
    }
    if (failCount > 0) {
      toast.error(`We could not send invitations to ${failCount} candidate${failCount===1?'':'s'}.`);
    }
    if (inviteSyncFailCount > 0) {
      toast.warning(`We could not save the invitation status for ${inviteSyncFailCount} candidate${inviteSyncFailCount===1?'':'s'}.`);
    }
    setSelectedCandidateIds([]);
  };

  const handleBulkSendReminders = async () => {
    const selectedActiveCands = activeAssessmentCandidates.filter(c => selectedCandidateIds.includes(c.id));
    // Rule: selected rows with invite already sent and not completed only, must also be active and not expired
    const targetCands = selectedActiveCands.filter(c =>
      (c.inviteSent || !!c.lastInviteSentAt) &&
      !c.submittedDate &&
      c.status === 'ACTIVE' &&
      !(new Date() > new Date(c.endTime) || c.interviewExpired)
    );

    if (targetCands.length === 0) {
      toast.error('None of the selected candidates can get a reminder right now. They need to be active, already invited, not finished, and not expired.');
      return;
    }

    // Set row loading for all targets
    onSetCandidates(prev => prev.map(c =>
      targetCands.some(tc => tc.id === c.id)
        ? { ...c, rowLoading: true, mailStatus: 'Sending' }
        : c
    ));

    const template = templates.find(t => t.type === 'REMINDER') || templates.find(t => t.id === 'tpl-reminder') || templates[0];
    if (!template) {
      toast.error('We could not find a reminder email template. Please add one under Mail Templates.');
      onSetCandidates(prev => prev.map(c =>
        targetCands.some(tc => tc.id === c.id) ? { ...c, rowLoading: false } : c
      ));
      return;
    }

    let successCount = 0;
    let failCount = 0;
    let reminderSyncFailCount = 0;

    const promises = targetCands.map(async (cand) => {
      try {
        const { subject, body } = renderTemplate(template, cand, activeAssessment!);
        await sendEmailViaApi(cand.email, cand.name, subject, body);
        successCount++;

        const nowIso = new Date().toISOString();
        onSetCandidates(prev => prev.map(c => {
          if (c.id === cand.id) {
            return {
              ...c,
              rowLoading: false,
              lastReminderSentAt: nowIso,
              reminderCount: (c.reminderCount || 0) + 1,
              mailStatus: 'Reminder Sent' as const
            };
          }
          return c;
        }));
        const synced: Candidate = {
          ...cand,
          rowLoading: false,
          lastReminderSentAt: nowIso,
          reminderCount: (cand.reminderCount || 0) + 1,
          mailStatus: 'Reminder Sent' as const,
        };
        if (await syncCandidateToServer(synced) === 'failed') reminderSyncFailCount++;
      } catch (err: any) {
        console.error(`Bulk reminder fail for ${cand.email}:`, err);
        failCount++;
        onSetCandidates(prev => prev.map(c => {
          if (c.id === cand.id) {
            return {
              ...c,
              rowLoading: false,
              mailStatus: 'Failed' as const
            };
          }
          return c;
        }));
      }
    });

    await Promise.all(promises);

    if (successCount > 0) {
      toast.success(`Reminders sent to ${successCount} candidate${successCount===1?'':'s'}.`);
    }
    if (failCount > 0) {
      toast.error(`We could not send reminders to ${failCount} candidate${failCount===1?'':'s'}.`);
    }
    if (reminderSyncFailCount > 0) {
      toast.warning(`We could not save the reminder status for ${reminderSyncFailCount} candidate${reminderSyncFailCount===1?'':'s'}.`);
    }
    setSelectedCandidateIds([]);
  };

  const handleSimulateCompletion = (candId: string) => {
    const target = candidates.find(c => c.id === candId);
    if (!target) return;

    onSetCandidates(prev => prev.map(c => {
      if (c.id === candId) {
        return {
          ...c,
          submittedDate: new Date().toISOString(),
          assessmentStatus: 'COMPLETED',
          reportStatus: 'GENERATED' as const,
          answers: { 'q-react-1': 'Simulated response from Recruiter Admin sandbox.' },
          simulatedReport: {
            overallScore: 88,
            strengths: ['Clear articulate formulation', 'In-depth conceptual grasp'],
            weaknesses: ['Minor edge case oversight'],
            answersFeedback: [
              { questionId: 'q-react-1', score: 18, maxScore: 20, feedback: 'Strong architectural answers.' }
            ]
          }
        };
      }
      return c;
    }));
    toast.success(`Test mode: ${target.name} was marked as having completed the assessment. You can now review the AI scorecard.`);
  };

  const handleToggleExpiry = (candId: string) => {
    const target = candidates.find(c => c.id === candId);
    if (!target) return;

    const isCurrentlyExpired = new Date() > new Date(target.endTime) || target.interviewExpired;
    const nextEndTime = isCurrentlyExpired
      ? new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString() // 3 days in future
      : new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(); // 1 day in past

    onSetCandidates(prev => prev.map(c => {
      if (c.id === candId) {
        return {
          ...c,
          endTime: nextEndTime,
          interviewExpired: !isCurrentlyExpired
        };
      }
      return c;
    }));
    toast.success(`Schedule updated for ${target.name}. The assessment is now ${!isCurrentlyExpired ? 'expired' : 'active'}.`);
  };

  // Two step delete confirmation handlers
  const handleTriggerDeleteCandidate = (id: string) => {
    setDeleteConfirmCandId(id);
    setDoubleConfirmCandId(null);
  };

  const handleDoubleConfirmDeleteCandidate = (id: string) => {
    setDoubleConfirmCandId(id);
  };

  // Server-first delete: the Mongo document is removed (PrimeHire
  // interviews/reports are never touched). Local state only changes on
  // server success — a failed delete keeps the candidate with an error.
  const handleFinalDeleteCandidate = async (id: string) => {
    const target = candidates.find(c => c.id === id);
    if (target?.mongoId) {
      try {
        await deleteCandidate(id);
      } catch (err: any) {
        toast.error(`We could not delete this candidate (${err?.message || err}). They have been kept.`);
        return;
      }
    }
    onSetCandidates(prev => prev.filter(c => c.id !== id));
    toast.success(
      target?.mongoId
        ? 'Candidate registration deleted successfully (server).'
        : 'Candidate removed locally (was never saved to server).',
    );
    setDeleteConfirmCandId(null);
    setDoubleConfirmCandId(null);
  };

  const handleBulkDeleteCandidates = async () => {
    if (selectedCandidateIds.length === 0) {
      toast.error('Please select the candidates you want to delete.');
      return;
    }
    const targets = candidates.filter(c => selectedCandidateIds.includes(c.id));
    const persisted = targets.filter(c => c.mongoId);
    const results = await Promise.allSettled(persisted.map(c => deleteCandidate(c.id)));
    const failedIds = new Set(
      persisted.filter((_, i) => results[i].status === 'rejected').map(c => c.id),
    );
    const removed = targets.filter(c => !failedIds.has(c.id)).length;
    onSetCandidates(prev => prev.filter(c => !selectedCandidateIds.includes(c.id) || failedIds.has(c.id)));
    if (failedIds.size > 0) {
      toast.error(`We could not delete ${failedIds.size} candidate${failedIds.size===1?'':'s'}. They have been kept.`);
      setSelectedCandidateIds(prev => prev.filter(id => failedIds.has(id)));
    } else {
      toast.success(`Deleted ${removed} candidate${removed===1?'':'s'}.`);
      setSelectedCandidateIds([]);
    }
  };

  // =========================================================================
  // HANDLERS FOR CANDIDATE UPLOAD MODULE (CSV PARSER)
  // =========================================================================
  const triggerSampleTemplateCSV = () => {
    const csvContent = `Name,Email,Phone,Start Time,End Time
Isaac Newton,newton@cambridge.edu,+44-1234-5678,2026-07-05T09:00:00Z,2026-07-05T12:00:00Z
Marie Curie,curie@sorbonne.fr,,2026-07-06T10:00:00Z,2026-07-06T13:00:00Z
Albert Einstein,einstein@ias.edu,+1-555-1915,2026-07-07T14:00:00Z,2026-07-07T17:00:00Z
Galileo Galilei,galileo@pisa.it,invalid_phone,2026-07-08T09:00:00Z,2026-07-08T08:00:00Z
Duplicate User,curie@sorbonne.fr,+1-555-0000,2026-07-09T10:00:00Z,2026-07-09T12:00:00Z
,missing.name@test.com,,2026-07-10T11:00:00Z,2026-07-10T13:00:00Z`;

    setUploadedFileName('sample_candidates.csv');
    parseCSVContent(csvContent);
  };

  const handleCSVUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      toast.error('The file is too large. The maximum size is 10 MB.');
      return;
    }

    setUploadedFileName(file.name);
    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target?.result as string;
      parseCSVContent(text);
    };
    reader.readAsText(file);
  };

  const parseCSVContent = (text: string) => {
    const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    if (lines.length <= 1) {
      toast.error('This CSV file is empty or has only the heading row.');
      return;
    }

    const headers = lines[0].split(',').map(h => h.trim().toLowerCase());

    // Expected headers check
    const expected = ['name', 'email', 'phone', 'start time', 'end time'];
    const headersMatch = expected.every(exp => headers.includes(exp));

    if (!headersMatch) {
      toast.error('The column headings do not match. The first row must be: Name, Email, Phone, Start Time, End Time.');
      return;
    }

    const colIndex = {
      name: headers.indexOf('name'),
      email: headers.indexOf('email'),
      phone: headers.indexOf('phone'),
      start: headers.indexOf('start time'),
      end: headers.indexOf('end time')
    };

    const parsedData: any[] = [];

    for (let i = 1; i < lines.length; i++) {
      // Split by commas, handling basic text splitting
      const cols = lines[i].split(',').map(c => c.trim().replace(/^"|"$/g, ''));

      const name = cols[colIndex.name] || '';
      const email = cols[colIndex.email] || '';
      const phone = cols[colIndex.phone] || '';
      const start = cols[colIndex.start] || '';
      const end = cols[colIndex.end] || '';

      const rowObj = {
        rowId: 'row-' + i,
        name,
        email,
        phone,
        startTime: start,
        endTime: end
      };

      parsedData.push(rowObj);
    }

    setParsedRows(parsedData);
    toast.success(`We read ${parsedData.length} row${parsedData.length===1?'':'s'}. Please check them below.`);
  };

  const handleUpdateImportRow = (rowId: string, field: string, value: string) => {
    setParsedRows(prev => prev.map(r => r.rowId === rowId ? { ...r, [field]: value } : r));
    // Trigger re-validation simple mock
    toast.info('Checking your changes…');
  };

  const handleRemoveImportRow = (rowId: string) => {
    setParsedRows(prev => prev.filter(r => r.rowId !== rowId));
  };

  const handleConfirmCandidateImport = async () => {
    if (parsedRows.length === 0) {
      toast.error('No candidate rows were found.');
      return;
    }

    // Block if there are red validations
    const hasRedErrors = validationErrors.some(e => e.type === 'red');
    if (hasRedErrors) {
      toast.error('Please fix all the rows marked in red before you continue.');
      return;
    }

    try {
      const formatted = parsedRows.map(r => {
        let start = r.startTime ? r.startTime.trim() : '';
        let end = r.endTime ? r.endTime.trim() : '';

        // If empty, assign standard default dates:
        if (!start) {
          start = new Date().toISOString();
        } else {
          start = new Date(start).toISOString();
        }

        if (!end) {
          end = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
        } else {
          end = new Date(end).toISOString();
        }

        return {
          name: r.name,
          email: r.email,
          phone: r.phone,
          startTime: start,
          endTime: end
        };
      });

      // Server-first persistence: React -> FastAPI POST /api/candidates/bulk
      // -> MongoDB. Nothing is added locally until the server confirms it,
      // so a failed save can never look like a success in another browser.
      const payloads = formatted.map(f => ({
        assessmentId: selectedAssessmentId!,
        name: f.name,
        email: f.email,
        phone: f.phone,
        startTime: f.startTime,
        endTime: f.endTime,
      }));
      const { items, errors } = await createCandidatesBulk(payloads);
      if (items.length > 0) {
        onSetCandidates(prev => [...prev, ...items]);
      }
      if (errors.length === 0) {
        toast.success(`${items.length} candidate${items.length===1?'':'s'} added to this assessment.`);
        // Cleanup Upload view
        setParsedRows([]);
        setValidationErrors([]);
        setUploadedFileName('');
        setCurrentView('DETAIL');
      } else if (items.length > 0) {
        const failedIdx = new Set(errors.map(e => e.index));
        const failedMsgs = errors.slice(0, 3).map(e => `row ${e.index + 1} [${e.code}]: ${e.message}`).join('; ');
        toast.warning(`${items.length} saved, ${errors.length} could not be saved (${failedMsgs}). The rows that failed are still in the list so you can fix them.`);
        // Keep only failed rows in the review list for correction.
        setParsedRows(prev => prev.filter((_, i) => failedIdx.has(i)));
        setValidationErrors([]);
        setUploadedFileName('');
      } else {
        const failedMsgs = errors.slice(0, 3).map(e => `row ${e.index + 1} [${e.code}]: ${e.message}`).join('; ');
        toast.error(`Nothing was saved (${failedMsgs}). Your list is still here, so you can try again.`);
      }
    } catch (err: any) {
      toast.error('We could not save. ' + (err?.message || err) + ' Nothing was saved. Your list is still here, so you can try again.');
    }
  };

  const handleAddManualCandidate = (e: React.FormEvent) => {
    e.preventDefault();

    if (!manualName.trim()) {
      toast.error('Please enter a name.');
      return;
    }
    const nameRegex = /^[a-zA-Z\s.\-]+$/;
    if (!nameRegex.test(manualName)) {
      toast.error('Names can only have letters, spaces, hyphens and dots.');
      return;
    }

    if (!manualEmail.trim()) {
      toast.error('Please enter an email address.');
      return;
    }
    if (!manualEmail.includes('@')) {
      toast.error('The email address needs an "@" symbol.');
      return;
    }
    const parts = manualEmail.split('@');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      toast.error('Please check the email address. Something is missing before or after the "@".');
      return;
    }
    const domain = parts[1];
    if (!domain.includes('.')) {
      toast.error('The email address must end with something like ".com".');
      return;
    }

    if (manualPhone.trim()) {
      const digitsOnly = manualPhone.replace(/\D/g, '');
      if (digitsOnly.length !== 10) {
        toast.error('The phone number must have exactly 10 digits.');
        return;
      }
    }

    // Checking if times are empty
    const isStartEmpty = !manualStartTime.trim();
    const isEndEmpty = !manualEndTime.trim();
    if ((isStartEmpty || isEndEmpty) && !timeConsent) {
      toast.error('The start or end time is empty. Tick the box below to use the default schedule.');
      return;
    }

    // Determine default start and end times if empty
    let finalStart = manualStartTime.trim();
    let finalEnd = manualEndTime.trim();

    if (!finalStart) {
      finalStart = new Date().toISOString().substring(0, 16); // Local format or ISO
    }
    if (!finalEnd) {
      finalEnd = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().substring(0, 16);
    }

    const newRowObj = {
      rowId: 'manual-' + Date.now() + '-' + Math.random().toString(36).substring(2, 5),
      name: manualName.trim(),
      email: manualEmail.trim(),
      phone: manualPhone.trim() ? manualPhone.trim() : '',
      startTime: finalStart,
      endTime: finalEnd
    };

    setParsedRows(prev => [...prev, ...[newRowObj]]);
    toast.success(`${manualName.trim()} was added to the review list.`);

    // Reset fields
    setManualName('');
    setManualEmail('');
    setManualPhone('');
    setManualStartTime('');
    setManualEndTime('');
    setTimeConsent(false);
  };

  return (
    <div className="space-y-6 text-foreground">
      {/* =========================================================================
          VIEW 1: ASSESSMENT CARD LIST
          ========================================================================= */}
      {currentView==='LIST'&&managementState==='loading'&&<p role="status" className="rounded-2xl border border-border p-8 text-sm text-muted-foreground">Loading assessments…</p>}
      {currentView==='LIST'&&managementState==='error'&&<div role="alert" className="rounded-2xl border border-destructive/30 p-5">{managementError}<Button className="ml-3" variant="outline" onClick={()=>setManagementAttempt(value=>value+1)}>Try loading again</Button></div>}
      {currentView==='LIST'&&managed&&<AssessmentLibrary onViewTable={onViewTable} scopedAssessmentId={jobScope?.assessmentJobId||jobScope?.jobKey} canManage={!!managementCaps?.canManage} onNew={startManagedAssessment} onEdit={handleStartEditAssessment}
        onPublished={row=>{onSetAssessments([row,...assessments.filter(item=>item.id!==row.id)]);if(jobScope)void updateJob(jobScope.jobId,{assessmentJobId:row.id,assessmentRoundType:row.roundType}).catch(error=>toast.error('The assessment was published, but we could not connect it to this job. '+error.message));}}
        onAssignments={row=>{onSetAssessments([row,...assessments.filter(item=>item.id!==row.id)]);setSelectedAssessmentId(row.id);setCurrentView('DETAIL');}}/>}
      {currentView === 'LIST' && managementState==='legacy' && (
        <div className="space-y-6">
          <div className="flex justify-between items-start gap-4">
            <div className="flex items-start gap-3">
              <IconSquare><Cpu className="w-5 h-5" /></IconSquare>
              <div>
                <span className="eyebrow block">Assessments</span>
                <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
                  Assessments & Candidate Assignments
                </h2>
                <p className="text-xs text-muted-foreground mt-1">
                  Establish individual assessment profiles, assign candidate schedules via CSV uploads, and monitor security access credentials.
                </p>
              </div>
            </div>
            <PAButton
              onClick={() => {
                setEditingAssessmentId(null);
                setFormJobId('JOB-' + generate32BitId());
                setFormJobTitle('');
                setFormJobDescription('');
                setFormLanguage('ENGLISH');
                setFormRoundType('TECHNICAL');
                setFormQuestions([
                  { id: 'q-1', text: '', type: 'SPEAK_TO_ANSWER', maxDuration: 120, maxScore: 50, weightage: 50 }
                ]);
                setFormStartDate('');
                setFormEndDate('');
                setCurrentView('CREATE');
              }}
              className="shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> New Assessment
            </PAButton>
          </div>

          {/* Info bar explaining where filters are */}
          <div className="bg-accent/10 border border-accent/15 rounded-2xl p-4 flex items-start gap-3">
            <Info className="w-5 h-5 text-accent shrink-0 mt-0.5" />
            <div className="text-xs text-foreground space-y-1">
              <p className="font-bold">Looking for candidate filters?</p>
              <p className="text-muted-foreground font-medium">
                You can filter candidates in two places:
              </p>
              <ul className="list-disc list-inside mt-1 space-y-0.5 font-medium text-muted-foreground">
                <li>On the <strong className="text-accent font-bold">Candidates</strong> page, to filter people across all assessments at once.</li>
                <li>Individually by clicking <strong className="text-accent font-bold">"View Details"</strong> on any assessment below, to see only the candidates for that assessment.</li>
              </ul>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {assessments.map((asm) => {
              const assessmentCandidates = candidates.filter(c => c.assessmentId === asm.id);
              const activeCandCount = assessmentCandidates.filter(c => c.status === 'ACTIVE').length;
              return (
                <div
                  key={asm.id}
                  className={`bg-card rounded-2xl border border-border/70 p-5 shadow-[var(--shadow-card)] transition-all duration-200 hover:-translate-y-0.5 flex flex-col justify-between min-h-[255px] relative ${
                    asm.isActive
                      ? ''
                      : 'opacity-75'
                  }`}
                >
                  <div>
                    {/* Header: Title and edit options */}
                    <div className="flex items-start justify-between">
                      <div className="space-y-1 pr-12 min-w-0">
                        <h3 className="text-sm font-bold text-foreground truncate" title={asm.jobTitle}>
                          {asm.jobTitle}
                        </h3>
                        <span className="text-[0.6875rem] text-muted-foreground font-mono font-bold uppercase">
                          {asm.jobId}
                        </span>
                      </div>

                      {/* Actions: Edit icon & Three dots menu */}
                      <div className="flex items-center gap-1 shrink-0">
                        {/* Quick Edit icon */}
                        <Button variant="ghost"
                          onClick={() => handleStartEditAssessment(asm)}
                          className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition cursor-pointer"
                          title="Edit Assessment"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </Button>

                        {/* Three Dots Menu */}
                        <div className="relative inline-block text-left">
                          <Button variant="ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveDropdownAsmId(activeDropdownAsmId === asm.id ? null : asm.id);
                            }}
                            className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition cursor-pointer"
                            title="Actions"
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </Button>

                          {activeDropdownAsmId === asm.id && (
                            <>
                              <div
                                className="fixed inset-0 z-10"
                                onClick={() => setActiveDropdownAsmId(null)}
                              />
                              <div className="absolute right-0 mt-1.5 w-36 rounded-lg bg-card border border-border/70 shadow-md z-20 py-1 text-left">
                                <Button variant="ghost"
                                  onClick={() => {
                                    handleStartEditAssessment(asm);
                                    setActiveDropdownAsmId(null);
                                  }}
                                  className="w-full text-left px-3 py-1.5 text-xs hover:bg-muted/40 text-foreground flex items-center gap-2"
                                >
                                  <Edit className="w-3 h-3 text-muted-foreground" /> Edit Profile
                                </Button>
                                <Button variant="ghost"
                                  onClick={() => {
                                    handleToggleAssessmentActiveState(asm.id);
                                    setActiveDropdownAsmId(null);
                                  }}
                                  className="w-full text-left px-3 py-1.5 text-xs hover:bg-muted/40 text-foreground flex items-center gap-2 font-medium"
                                >
                                  <span className={`w-1.5 h-1.5 rounded-full ${asm.isActive ? 'bg-destructive' : 'bg-success'}`} />
                                  {asm.isActive ? 'Deactivate' : 'Activate'}
                                </Button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Metadata tags */}
                    <div className="flex flex-wrap gap-2 mt-4">
                      <span className={`text-[0.6875rem] font-bold tracking-wider px-2 py-0.5 rounded border ${
                        asm.roundType === 'TECHNICAL' ? 'bg-muted border-input text-foreground' :
                        asm.roundType === 'BASIC' ? 'bg-muted/40 border-border text-foreground' :
                        'bg-muted/40 border-gray-150 text-muted-foreground'
                      }`}>
                        {asm.roundType}
                      </span>
                      <span className="text-[0.6875rem] font-semibold text-muted-foreground bg-muted/40 border border-border/70 px-2 py-0.5 rounded">
                        {asm.questions.length} Questions
                      </span>
                      <span className="text-[0.6875rem] font-semibold text-muted-foreground bg-muted/40 border border-border/70 px-2 py-0.5 rounded">
                        {assessmentCandidates.length} Registered
                      </span>
                    </div>

                    {/* Dates detail */}
                    <div className="text-[0.6875rem] text-muted-foreground mt-4 space-y-0.5">
                      <div>Created: {new Date(asm.createdAt).toLocaleDateString()}</div>
                      {asm.startDate && asm.endDate && (
                        <div className="text-muted-foreground font-medium">
                          Active Window: {new Date(asm.startDate).toLocaleDateString()} - {new Date(asm.endDate).toLocaleDateString()}
                        </div>
                      )}
                      {!asm.isActive && asm.deactivatedAt && (
                        <div className="text-destructive font-semibold">
                          Deactivated: {new Date(asm.deactivatedAt).toLocaleDateString()}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Footer buttons */}
                  <div className="flex gap-2.5 mt-4 pt-4 border-t border-gray-100">
                    <Button variant="ghost"
                      onClick={() => {
                        setSelectedAssessmentId(asm.id);
                        setCurrentView('DETAIL');
                      }}
                      className="flex-1 text-center border border-border/70 hover:bg-muted/40 text-foreground text-xs font-semibold py-2 rounded-md transition flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" /> View Detail
                    </Button>
                    <Button variant="ghost"
                      onClick={() => {
                        setSelectedAssessmentId(asm.id);
                        setCurrentView('UPLOAD');
                      }}
                      disabled={!asm.isActive}
                      className={`flex-1 text-center text-xs font-bold py-2 rounded-xl transition flex items-center justify-center gap-1 cursor-pointer ${
                        asm.isActive
                          ? 'bg-gradient-primary hover:shadow-[var(--shadow-glow)] hover:-translate-y-0.5 text-primary-foreground shadow-xs'
                          : 'bg-muted text-muted-foreground border border-border/70 cursor-not-allowed'
                      }`}
                    >
                      <UserPlus className="w-3.5 h-3.5" /> Assignments
                    </Button>
                  </div>
                </div>
              );
            })}

            {assessments.length === 0 && (
              <div className="col-span-full py-20 text-center text-muted-foreground">
                No assessments profiles created yet. Click "+ New Assessment" above.
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          VIEW 2: CREATION / EDIT MODULE
          ========================================================================= */}
      {(currentView === 'CREATE' || currentView === 'EDIT') && (
        <div className="space-y-6 text-foreground">
          {managed&&<p className="rounded-xl border border-border bg-primary/5 p-4 text-sm">{currentView==='EDIT'?'Editing an unpublished draft.':'Create an assessment draft.'} Preview and confirmation come before saving. Dates and times use IST. Publishing is a separate confirmation.</p>}
          {!!formErrors.length&&<div role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm">{formErrors.map((error,index)=><p key={index}><strong>{error.field}: </strong>{error.reason}</p>)}</div>}
          <div className="flex items-center gap-3">
            <Button variant="ghost"
              onClick={() => {
                setCurrentView('LIST');
                setEditingAssessmentId(null);
              }}
              className="p-1.5 rounded-md border border-border/70 bg-card hover:bg-muted/40 text-foreground transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </Button>
            <div>
              <h2 className="text-lg font-bold text-foreground">
                {currentView === 'EDIT' ? 'Edit Assessment Profile' : 'Create Assessment Profile'}
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {currentView === 'EDIT'
                  ? 'Modify the structure, questions, and parameters for candidate evaluative screens.'
                  : 'Design the structure, questions, and parameters for candidate evaluative screens.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left Columns: Parameters Form */}
            <div className="lg:col-span-2 bg-card p-6 rounded-xl border border-border/70 shadow-sm space-y-6">
              {/* Header block */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    Job ID <span className="text-destructive">*</span> <span className="text-[0.6875rem] text-muted-foreground font-normal">(created automatically)</span>
                  </label>
                  <div className="flex gap-2">
                    <Input
                      readOnly
                      aria-label="Job reference" placeholder="e.g. JOB-705"
                      value={formJobId}
                      className="text-xs bg-muted/40 text-muted-foreground select-all flex-1"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard.writeText(formJobId);
                        toast.success('Job reference copied');
                      }}
                      className="px-2.5 cursor-pointer shrink-0"
                      title="Copy job reference"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    Job Title <span className="text-destructive">*</span>
                  </label>
                  <Input
                    aria-label="Assessment job title" placeholder="e.g. Technical Project Lead"
                    value={formJobTitle}
                    onChange={(e) => setFormJobTitle(e.target.value)}
                    className="text-xs font-bold"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">
                  Job Description <span className="text-destructive">*</span>
                </label>
                <Textarea
                  aria-label="Assessment job description" placeholder="Describe the main responsibilities, daily work and skills needed for this job..."
                  rows={3}
                  value={formJobDescription}
                  onChange={(e) => setFormJobDescription(e.target.value)}
                  className="text-xs"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    Language Selection
                  </label>
                  <AppSelect
                    value={formLanguage}
                    aria-label="Assessment language"
                    onValueChange={(e) => setFormLanguage(e)}
                    className="w-full text-xs rounded-md border border-border/70 bg-card p-2.5 text-foreground focus:outline-hidden"
                  >
                    <option value="ENGLISH">English</option>
                    <option value="DUTCH">Dutch</option>
                  </AppSelect>
                  <p className="text-[0.6875rem] text-muted-foreground italic">Available languages: English, Dutch</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    Round Type <span className="text-destructive">*</span>
                  </label>
                  <AppSelect
                    disabled={currentView === 'EDIT' && !managementCaps?.publishedEditingSupported}
                    aria-label="Assessment round type"
                    value={formRoundType}
                    onValueChange={(e) => {
                      const selectedType = e as RoundType;
                      setFormRoundType(selectedType);
                      // Set default questions appropriate for the round type to keep weightage correct
                      if (selectedType === 'HR') {
                        setFormQuestions([
                          { id: 'q-1', text: '', type: 'SPEAK_TO_ANSWER', maxDuration: 120 }
                        ]);
                      } else {
                        setFormQuestions([
                          { id: 'q-1', text: '', type: 'SPEAK_TO_ANSWER', maxDuration: 120, maxScore: 50, weightage: 50 }
                        ]);
                      }
                    }}
                    className={`w-full text-xs rounded-md border border-border/70 bg-card p-2.5 text-foreground focus:outline-hidden font-bold ${
                      currentView === 'EDIT' && !managementCaps?.publishedEditingSupported ? 'bg-muted text-muted-foreground cursor-not-allowed' : ''
                    }`}
                  >
                    <option value="TECHNICAL">Technical (coding and technical questions)</option>
                    <option value="BASIC">Basic (behaviour and general questions)</option>
                    <option value="HR">HR (general screening, no scoring)</option>
                  </AppSelect>
                </div>
              </div>

              {/* Start Date & End Date Inputs */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-gray-150 pt-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    Start Date <span className="text-destructive">*</span>
                  </label>
                  <Input
                    type="datetime-local"
                    aria-label="Assessment start date" aria-invalid={formErrors.some(error=>error.field==='startDate')}
                    value={formStartDate}
                    onChange={(e) => setFormStartDate(e.target.value)}
                    className="text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    End Date <span className="text-destructive">*</span>
                  </label>
                  <Input
                    type="datetime-local"
                    aria-label="Assessment end date" aria-invalid={formErrors.some(error=>error.field==='endDate')}
                    value={formEndDate}
                    onChange={(e) => setFormEndDate(e.target.value)}
                    className="text-xs"
                  />
                </div>
              </div>

              {/* Dynamic Questions Panel */}
              <div className="space-y-4 border-t border-gray-100 pt-4">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Dynamic Question Formulation
                  </span>
                </div>

                <div className="space-y-4">
                  {formQuestions.map((q, idx) => (
                    <div key={q.id} className="p-4 rounded-xl border border-border/70 bg-muted/30 space-y-4 relative">
                      {/* Close button */}
                      <Button variant="ghost"
                        onClick={() => handleRemoveQuestion(idx)}
                        aria-label={`Remove question ${idx+1}`}
                        className="absolute right-3 top-3 p-1 rounded-lg hover:bg-muted dark:hover:bg-muted text-muted-foreground hover:text-destructive transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>

                      {/* Header block within card */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="space-y-1">
                          <label className="text-[0.6875rem] font-bold text-muted-foreground uppercase">Question type</label>
                          <AppSelect
                            value={q.type}
                            aria-label={`Question ${idx+1} type`}
                            onValueChange={(e) => handleUpdateQuestion(idx, { type: e as QuestionType })}
                            className="w-full text-xs rounded-lg border border-border/70 bg-card p-2 focus:outline-hidden"
                          >
                            <option value="SPEAK_TO_ANSWER">Spoken answer</option>
                            <option value="MCQ">MCQ</option>
                          </AppSelect>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[0.6875rem] font-bold text-muted-foreground uppercase">Time allowed (seconds)</label>
                          <Input
                            type="number"
                            aria-label={`Question ${idx+1} max duration`} aria-invalid={formErrors.some(error=>error.field===`questions.${idx}.maxDuration`)}
                            value={q.maxDuration}
                            onChange={(e) => handleUpdateQuestion(idx, { maxDuration: Number(e.target.value) })}
                            className="text-xs bg-card"
                          />
                        </div>

                        {formRoundType !== 'HR' && (
                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <label className="text-[0.6875rem] font-bold text-muted-foreground uppercase">Maximum score</label>
                              <Input
                                type="number"
                                aria-label={`Question ${idx+1} max score`} aria-invalid={formErrors.some(error=>error.field===`questions.${idx}.maxScore`)}
                                value={q.maxScore || 0}
                                onChange={(e) => handleUpdateQuestion(idx, { maxScore: Number(e.target.value) })}
                                className="text-xs bg-card"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[0.6875rem] font-bold text-muted-foreground uppercase">Weightage (%)</label>
                              <Input
                                type="number"
                                aria-label={`Question ${idx+1} weightage`} aria-invalid={formErrors.some(error=>error.field===`questions.${idx}.weightage`)}
                                value={q.weightage || 0}
                                onChange={(e) => handleUpdateQuestion(idx, { weightage: Number(e.target.value) })}
                                className="text-xs bg-card"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Question Content Input */}
                      <div className="space-y-1.5">
                        <label className="text-[0.6875rem] font-bold text-muted-foreground uppercase">Question</label>
                        <Textarea
                          placeholder="e.g. Explain how you would build a search box that waits for the user to stop typing..."
                          rows={2}
                          aria-label={`Question ${idx+1} prompt`} aria-invalid={formErrors.some(error=>error.field===`questions.${idx}.text`)}
                          value={q.text}
                          onChange={(e) => handleUpdateQuestion(idx, { text: e.target.value })}
                          className="text-xs bg-card"
                        />
                      </div>

                      {/* CONDITIONAL EXTRA FIELDS */}
                      {/* 1. TECHNICAL + SPEAK_TO_ANSWER -> Reference Answer */}
                      {(formRoundType === 'TECHNICAL'||managed&&formRoundType==='HR') && q.type === 'SPEAK_TO_ANSWER' && (
                        <div className="space-y-1.5 border-t border-border pt-3.5">
                          <label className="text-[0.6875rem] font-bold text-warning dark:text-warning uppercase flex items-center gap-1">
                            <Sparkles className="w-3 h-3" /> Model answer <span className="text-destructive">*</span>
                          </label>
                          <Textarea
                            placeholder="Describe the key points, ideas or terms a good answer should cover..."
                            rows={2}
                            aria-label={`Question ${idx+1} reference answer`} aria-invalid={formErrors.some(error=>error.field===`questions.${idx}.referenceAnswer`)}
                            value={q.referenceAnswer || ''}
                            onChange={(e) => handleUpdateQuestion(idx, { referenceAnswer: e.target.value })}
                            className="text-xs bg-card"
                          />
                        </div>
                      )}

                      {/* 2. BASIC + SPEAK_TO_ANSWER -> Rubric Criteria */}
                      {formRoundType === 'BASIC' && q.type === 'SPEAK_TO_ANSWER' && (
                        <div className="space-y-1.5 border-t border-border pt-3.5">
                          <label className="text-[0.6875rem] font-bold text-success dark:text-success uppercase">
                            Grading Rubric Criteria <span className="text-destructive">*</span>
                          </label>
                          <Textarea
                            placeholder="List what a good answer looks like, for example empathy, finding the real problem, tone of voice and how the issue is resolved..."
                            rows={2}
                            aria-label={`Question ${idx+1} grading criteria`}
                            aria-invalid={formErrors.some(error=>error.field===`questions.${idx}.criteria`)}
                            value={q.criteria || ''}
                            onChange={(e) => { handleUpdateQuestion(idx, { criteria: e.target.value }); setFormErrors(errors=>errors.filter(error=>error.field!==`questions.${idx}.criteria`)); }}
                            className="text-xs bg-card"
                          />
                          {formErrors.some(error=>error.field===`questions.${idx}.criteria`)&&<p role="alert" className="text-xs text-destructive">Enter grading criteria for question {idx+1} before previewing.</p>}
                        </div>
                      )}

                      {/* 3. MCQ Options list (Universal MCQ DISPLAY) */}
                      {q.type === 'MCQ' && (
                        <div className="space-y-3.5 border-t border-border pt-3.5">
                          <div className="flex justify-between items-center">
                            <label className="text-[0.6875rem] font-bold text-muted-foreground uppercase">Answer options</label>
                            <Button variant="ghost"
                              onClick={() => {
                                const currentOpts = q.options || [];
                                const letter = String.fromCharCode(65 + currentOpts.length);
                                handleUpdateQuestion(idx, {
                                  options: [...currentOpts, `Option ${letter}`]
                                });
                              }}
                              className="text-[0.6875rem] font-semibold text-warning hover:underline flex items-center gap-0.5"
                            >
                              + Add MCQ Row
                            </Button>
                          </div>

                          <div className="space-y-2">
                            {(q.options || []).map((opt, optIdx) => (
                              <div key={optIdx} className="flex gap-2 items-center">
                                <span className="text-xs font-mono font-bold text-muted-foreground">
                                  {String.fromCharCode(65 + optIdx)}.
                                </span>
                                <Input
                                  value={opt}
                                  onChange={(e) => {
                                    const nextOpts = [...(q.options || [])];
                                    nextOpts[optIdx] = e.target.value;
                                    handleUpdateQuestion(idx, { options: nextOpts });
                                  }}
                                  className="text-xs bg-card flex-1"
                                />
                                <Button variant="ghost"
                                  onClick={() => {
                                    const nextOpts = (q.options || []).filter((_, o) => o !== optIdx);
                                    handleUpdateQuestion(idx, { options: nextOpts });
                                  }}
                                  className="p-1 rounded hover:bg-slate-150 text-muted-foreground"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            ))}
                          </div>

                          <div className="space-y-1.5 mt-2">
                            <label className="text-[0.6875rem] font-bold text-muted-foreground uppercase">Correct answer</label>
                            <AppSelect
                              value={q.correctOption || ''}
                              onValueChange={(e) => handleUpdateQuestion(idx, { correctOption: e })}
                              className="w-full text-xs rounded-lg border border-border/70 bg-card p-2 focus:outline-hidden"
                            >
                              {(q.options || []).map((opt, o) => (
                                <option key={o} value={opt}>{opt}</option>
                              ))}
                            </AppSelect>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                  <Button variant="outline" onClick={handleAddQuestion} className="w-full gap-1">
                    <Plus className="h-4 w-4" /> Add Question Card
                  </Button>
                  <Button onClick={handleCreateAssessmentSubmit}
                    disabled={isSavingAssessment || (formRoundType !== 'HR' && totalWeightageSum !== 100)}
                    className="w-full">
                    {isSavingAssessment ? 'Saving…' : managed
                      ? (editingAssessmentId ? 'Save changes' : 'Preview assessment draft')
                      : (currentView === 'EDIT' ? 'Save Changes' : 'Create Assessment Profile')}
                  </Button>
                </div>
              </div>
            </div>

            {/* Right Column: Submission Summary & Weightage validation */}
            <div className="space-y-6 text-foreground">
              <div className="bg-card border border-border/70 p-5 rounded-xl space-y-4 shadow-sm">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Profile Summary
                </span>

                <div className="space-y-3.5 text-xs">
                  <div className="flex justify-between font-bold">
                    <span className="text-muted-foreground">Round type:</span>
                    <span className="font-bold text-foreground">{formRoundType}</span>
                  </div>
                  <div className="flex justify-between font-bold font-semibold">
                    <span className="text-muted-foreground">Total questions:</span>
                    <span className="font-bold text-foreground">{formQuestions.length}</span>
                  </div>

                  {formRoundType !== 'HR' && (
                    <div className="border-t border-gray-100 pt-3 space-y-2">
                      <div className="flex justify-between items-baseline font-bold">
                        <span className="text-muted-foreground">Total weightage:</span>
                        <span className={`text-sm font-bold ${totalWeightageSum === 100 ? 'text-foreground' : 'text-warning'}`}>
                          {totalWeightageSum} / 100%
                        </span>
                      </div>

                      {/* Progress bar */}
                      <div className="w-full bg-muted h-2 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${totalWeightageSum === 100 ? 'bg-info' : 'bg-warning'}`}
                          style={{ width: `${Math.min(totalWeightageSum, 100)}%` }}
                        />
                      </div>

                      {totalWeightageSum !== 100 ? (
                        <div className="text-[0.6875rem] text-warning font-semibold leading-snug flex items-start gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          Sum of weightages must equal exactly 100% before submission can proceed.
                        </div>
                      ) : (
                        <div className="text-[0.6875rem] text-foreground font-semibold flex items-center gap-1">
                          <CheckCircle className="w-3.5 h-3.5" /> Weightage criteria balanced.
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {!managed&&<div className="flex items-center gap-2 pt-3 border-t border-gray-100">
                  <Checkbox

                    id="sim-fail"
                    checked={simulateCreateFailure}
                    onCheckedChange={(e) => setSimulateCreateFailure(e)}
                    className="rounded border-input text-info focus:ring-ring"
                  />
                  <label htmlFor="sim-fail" className="text-[0.6875rem] font-semibold text-muted-foreground cursor-pointer select-none">
                    Test a save failure
                  </label>
                </div>}

                <div className="space-y-2">
                  <Button variant="ghost"
                    onClick={() => {
                      setCurrentView('LIST');
                      setEditingAssessmentId(null);
                    }}
                    className="w-full py-2 bg-card border border-border/70 hover:bg-muted/40 text-foreground rounded text-xs font-semibold text-center transition cursor-pointer"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {formPreview&&<Modal label={editingAssessmentId ? "Preview assessment changes" : "Preview assessment draft"} onClose={()=>setFormPreview(null)} dismissible={!isSavingAssessment} className="max-w-3xl p-5 sm:p-6"><h2 className="mb-5 text-xl font-bold">{editingAssessmentId ? "Preview assessment changes" : "Preview assessment draft"}</h2><AssessmentPreview config={formPreview}/>{!!formErrors.length&&<div role="alert" className="mt-4 rounded-xl border border-destructive/30 p-3 text-sm">{formErrors.map((error,index)=><p key={index}>{error.field}: {error.reason}</p>)}</div>}<p className="mt-5 text-sm text-muted-foreground">{editingAssessmentId ? "Confirming saves the assessment configuration. For published assessments, the provider will be synchronized automatically." : "Confirming saves this draft. Publish it from assessment details when ready. No candidate invitation will be sent."}</p><div className="mt-5 flex flex-wrap gap-2"><Button disabled={isSavingAssessment} onClick={()=>void saveManagedDraft()}>{isSavingAssessment ? 'Saving…' : (editingAssessmentId ? 'Save changes' : 'Confirm and save draft')}</Button><Button variant="outline" disabled={isSavingAssessment} onClick={()=>setFormPreview(null)}>Back to editing</Button></div></Modal>}

      {/* =========================================================================
          VIEW 3: ASSESSMENT DETAIL VIEW (WITH CANDIDATE MANAGEMENT SECTORS)
          ========================================================================= */}
      {currentView === 'DETAIL' && activeAssessment && managed && (
        <section className="rounded-2xl border border-border bg-card p-5 sm:p-7">
          <Button variant="outline" onClick={()=>setCurrentView('LIST')}><ArrowLeft className="mr-2 h-4 w-4"/>Back to assessments</Button>
          <h2 className="mt-5 text-xl font-bold">Candidate assignments</h2>
          <p className="mt-2 text-muted-foreground">{activeAssessment.jobTitle}</p>
          <p className="mt-3 text-sm text-muted-foreground">Set assessment dates and share links with candidates from the Candidates page.</p>
          {onOpenCandidates&&<Button className="mt-4" onClick={onOpenCandidates}>Go to Candidates</Button>}
          <AssessmentAssignmentStatuses key={activeAssessment.id} assessmentId={activeAssessment.id}/>
        </section>
      )}
      {currentView === 'DETAIL' && activeAssessment && !managed && (
        <div className="space-y-6">
          {/* Header row */}
          <div className="flex items-center gap-3 text-foreground">
            <Button variant="ghost"
              onClick={() => setCurrentView('LIST')}
              className="p-1.5 rounded-md border border-border/70 bg-card hover:bg-muted/40 text-foreground transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </Button>
            <div>
              <h2 className="text-lg font-bold text-foreground">
                {activeAssessment.jobTitle}
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Job reference: <span className="font-mono font-bold text-muted-foreground">{activeAssessment.jobId}</span> • Language: {activeAssessment.language}
              </p>
            </div>
          </div>

          {/* Expanded Assessment details */}
          <div className="border border-border/70 rounded-xl overflow-hidden bg-card">
            {/* 1. Assessment General Details Accordion */}
            <div className="border-b border-border/70">
              <Button variant="ghost"
                onClick={() => setExpandedDetails(!expandedDetails)}
                className="w-full flex items-center justify-between p-4 font-bold text-xs text-muted-foreground dark:text-muted-foreground uppercase tracking-wider bg-muted/50 dark:bg-background/20"
              >
                <span>Assessment Details</span>
                {expandedDetails ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </Button>

              {expandedDetails && (
                <div className="p-5 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 text-xs">
                  <div className="p-3 bg-muted/60 border border-border/70 rounded-lg space-y-1 shadow-2xs">
                    <span className="text-muted-foreground font-bold block uppercase tracking-wider text-[0.6875rem]">Assessment title</span>
                    <span className="font-bold text-foreground text-xs truncate block" title={activeAssessment.jobTitle}>{activeAssessment.jobTitle}</span>
                  </div>
                  <div className="p-3 bg-muted/60 border border-border/70 rounded-lg space-y-1 shadow-2xs">
                    <span className="text-muted-foreground font-bold block uppercase tracking-wider text-[0.6875rem]">Round Type</span>
                    <span className="font-bold text-foreground text-xs block">{activeAssessment.roundType}</span>
                  </div>
                  <div className="p-3 bg-muted/60 border border-border/70 rounded-lg space-y-1 shadow-2xs">
                    <span className="text-muted-foreground font-bold block uppercase tracking-wider text-[0.6875rem]">Created on</span>
                    <span className="font-bold text-foreground text-xs block">
                      {new Date(activeAssessment.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="p-3 bg-muted/60 border border-border/70 rounded-lg space-y-1 shadow-2xs">
                    <span className="text-muted-foreground font-bold block uppercase tracking-wider text-[0.6875rem]">Candidates</span>
                    <span className="font-bold text-foreground text-xs block">
                      {activeAssessmentCandidates.length} Registered
                    </span>
                  </div>
                  <div className="p-3 bg-muted/60 border border-border/70 rounded-lg space-y-1 shadow-2xs">
                    <span className="text-muted-foreground font-bold block uppercase tracking-wider text-[0.6875rem]">Reports Generated</span>
                    <span className="font-bold text-success text-xs block">
                      {activeAssessmentCandidates.filter(c => c.reportStatus === 'GENERATED').length} Generated
                    </span>
                  </div>
                  <div className="p-3 bg-muted/60 border border-border/70 rounded-lg space-y-1 shadow-2xs">
                    <span className="text-muted-foreground font-bold block uppercase tracking-wider text-[0.6875rem]">Questions</span>
                    <span className="font-bold text-foreground text-xs block">
                      {activeAssessment.questions.length} Questions
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* 2. Questions & Answer Key Accordion */}
            <div className="border-b border-border/70">
              <Button variant="ghost"
                onClick={() => setExpandedQuestions(!expandedQuestions)}
                className="w-full flex items-center justify-between p-4 font-bold text-xs text-muted-foreground dark:text-muted-foreground uppercase tracking-wider bg-muted/50 dark:bg-background/20"
              >
                <span>Questions Formulation ({activeAssessment.questions.length})</span>
                {expandedQuestions ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </Button>

              {expandedQuestions && (
                <div className="p-5 space-y-4">
                  {activeAssessment.questions.map((q, i) => (
                    <div key={q.id} className="p-4 rounded-lg border border-border/80 space-y-2 bg-muted/25">
                      <div className="flex items-center justify-between text-[0.6875rem] font-mono font-semibold text-muted-foreground">
                        <span>QUESTION #{i+1} • {q.type}</span>
                        <span>Max Duration: {q.maxDuration}s {activeAssessment.roundType !== 'HR' && `• Max Score: ${q.maxScore} (Weightage: ${q.weightage}%)`}</span>
                      </div>
                      <p className="text-xs font-semibold text-foreground">{q.text}</p>

                      {q.type === 'MCQ' && q.options && (
                        <div className="grid grid-cols-2 gap-2 mt-2">
                          {q.options.map(opt => (
                            <div key={opt} className={`p-2 rounded text-[0.6875rem] border ${opt === q.correctOption ? 'bg-[var(--success-soft)] border-success/30 text-success' : 'bg-card border-border text-muted-foreground'}`}>
                              {opt} {opt === q.correctOption && '✓ (Correct)'}
                            </div>
                          ))}
                        </div>
                      )}

                      {q.type === 'SPEAK_TO_ANSWER' && q.referenceAnswer && (
                        <div className="text-[0.6875rem] bg-card p-2.5 rounded border border-border text-muted-foreground mt-1">
                          <strong className="text-muted-foreground block">Model answer used by the AI:</strong>
                          {q.referenceAnswer}
                        </div>
                      )}

                      {q.type === 'SPEAK_TO_ANSWER' && q.criteria && (
                        <div className="text-[0.6875rem] bg-card p-2.5 rounded border border-border text-muted-foreground mt-1">
                          <strong className="text-muted-foreground block">What a good answer looks like:</strong>
                          {q.criteria}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Scoped Candidate Table Workspace */}
          <div className="space-y-4">
            {/* LinkedIn-Style Cascading Filters Container */}
            <div className="bg-muted/40 border border-border/80 rounded-xl p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-foreground" />
                  <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Candidate Filters
                  </span>
                  {filterRound !== 'ALL' && (
                    <span className="text-[0.6875rem] bg-[var(--warning-soft)] text-warning px-2 py-0.5 rounded-full font-semibold border border-warning/30">
                      Active Filter Cascade
                    </span>
                  )}
                </div>

                {/* Reset button */}
                {(filterRound !== 'ALL' || filterLayer2 !== null || filterLayer3 !== null || filterLayer4 !== null || filterScoreValue !== null) && (
                  <Button variant="ghost"
                    onClick={handleResetAllFilters}
                    className="flex items-center gap-1 text-[0.6875rem] font-bold text-destructive hover:text-destructive hover:underline transition cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset Filters
                  </Button>
                )}
              </div>

              {/* Responsive Cascading Select Bars */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                {/* 1. Round Selection (L1) */}
                <div className="space-y-1.5">
                  <label className="text-[0.6875rem] font-bold text-muted-foreground uppercase tracking-wider">
                    Assessment Round
                  </label>
                  <AppSelect
                    value={filterRound}
                    onValueChange={(e) => handleSetFilterRound(e as any)}
                    className="w-full text-xs rounded-lg border border-border/70 bg-card p-2.5 text-foreground focus:outline-hidden focus:ring-1 focus:ring-ring font-medium"
                  >
                    <option value="ALL">All rounds</option>
                    <option value="TECHNICAL">Technical round</option>
                    <option value="BASIC">Basic round</option>
                    <option value="HR">HR round</option>
                  </AppSelect>
                </div>

                {/* 2. Score type (L2) */}
                <div className={`space-y-1.5 transition-all duration-200 ${filterRound === 'ALL' ? 'opacity-40 pointer-events-none' : ''}`}>
                  <label className="text-[0.6875rem] font-bold text-muted-foreground uppercase tracking-wider">
                    Score type
                  </label>
                  <AppSelect
                    disabled={filterRound === 'ALL'}
                    value={filterLayer2 || ''}
                    onValueChange={(e) => handleSetFilterLayer2(e || null)}
                    className="w-full text-xs rounded-lg border border-border/70 bg-card p-2.5 text-foreground focus:outline-hidden focus:ring-1 focus:ring-ring font-medium"
                  >
                    <option value="">All metrics</option>
                    {filterRound !== 'ALL' && LAYER2_OPTIONS[filterRound]?.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </AppSelect>
                </div>

                {/* 3. Sub-Metric (L3) */}
                <div className={`space-y-1.5 transition-all duration-200 ${!shouldShowLayer3 ? 'opacity-40 pointer-events-none' : ''}`}>
                  <label className="text-[0.6875rem] font-bold text-muted-foreground uppercase tracking-wider">
                    Score detail
                  </label>
                  <AppSelect
                    disabled={!shouldShowLayer3}
                    value={filterLayer3 || ''}
                    onValueChange={(e) => handleSetFilterLayer3(e || null)}
                    className="w-full text-xs rounded-lg border border-border/70 bg-card p-2.5 text-foreground focus:outline-hidden focus:ring-1 focus:ring-ring font-medium"
                  >
                    <option value="">All dimensions</option>
                    {shouldShowLayer3 && layer3Options.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </AppSelect>
                </div>

                {/* 4. Competency / Personality (L4) */}
                <div className={`space-y-1.5 transition-all duration-200 ${!shouldShowLayer4 ? 'opacity-40 pointer-events-none' : ''}`}>
                  <label className="text-[0.6875rem] font-bold text-muted-foreground uppercase tracking-wider">
                    Specific Trait / Aspect
                  </label>
                  <AppSelect
                    disabled={!shouldShowLayer4}
                    value={filterLayer4 || ''}
                    onValueChange={(e) => handleSetFilterLayer4(e || null)}
                    className="w-full text-xs rounded-lg border border-border/70 bg-card p-2.5 text-foreground focus:outline-hidden focus:ring-1 focus:ring-ring font-medium"
                  >
                    <option value="">All aspects</option>
                    {shouldShowLayer4 && layer4Options.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </AppSelect>
                </div>

                {/* 5. Score Filter (L5) */}
                <div className={`space-y-1.5 transition-all duration-200 ${!activeScale ? 'opacity-40 pointer-events-none' : ''}`}>
                  <label className="text-[0.6875rem] font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                    Mathematical Score Check
                    {activeScale && (
                      <span className="font-mono text-[0.6875rem] bg-muted px-1 rounded">
                        {activeScale === 'scale5' ? '1-5 Scale' : '0-100 Scale'}
                      </span>
                    )}
                  </label>
                  <AppSelect
                    disabled={!activeScale}
                    value={filterScoreValue || ''}
                    onValueChange={(e) => handleSetFilterScoreValue(e || null)}
                    className="w-full text-xs rounded-lg border border-border/70 bg-card p-2.5 text-foreground focus:outline-hidden focus:ring-1 focus:ring-ring font-medium"
                  >
                    <option value="">All scores</option>
                    {activeScale === 'scale5' && (
                      <>
                        <option value="A">Grade A: Outstanding (above 80)</option>
                        <option value="B">Grade B: Very good (61 - 80)</option>
                        <option value="C">Grade C: Good (41 - 60)</option>
                        <option value="D">Grade D: Needs improvement (21 - 40)</option>
                        <option value="E">Grade E: Not yet ready (0 - 20)</option>
                      </>
                    )}
                    {activeScale === 'scale3' && (
                      <>
                        <option value="60 - 100">Strong (61 - 100)</option>
                        <option value="30 - 60">Moderate (31 - 60)</option>
                        <option value="0 - 30">Needs attention (0 - 30)</option>
                      </>
                    )}
                  </AppSelect>
                </div>
              </div>

              {/* Informational Guidance bar */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 pt-1.5 border-t border-border/60 text-[0.6875rem] text-muted-foreground font-medium">
                <div className="flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 text-warning shrink-0" />
                  <span>
                    Current Assessment Type: <strong className="text-foreground uppercase">{activeAssessment.roundType}</strong>.
                    {filterRound !== 'ALL' && filterRound !== activeAssessment.roundType && (
                      <span className="text-warning font-semibold ml-1">
                        ⚠️ Note: Filtering for "{filterRound}" on a "{activeAssessment.roundType}" profile will return 0 rows.
                      </span>
                    )}
                  </span>
                </div>
                <div>
                  Showing <strong className="text-foreground">{filteredCandidates.length}</strong> of <strong className="text-foreground">{activeAssessmentCandidates.length}</strong> assigned candidates.
                </div>
              </div>
            </div>

            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                  Assigned Candidates & Access Control
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Links are never generated automatically — click Generate Link to activate.
                </p>
              </div>

              <div className="flex gap-2">
                <Button variant="ghost"
                  onClick={() => setCurrentView('UPLOAD')}
                  className="flex items-center gap-1.5 bg-muted/40 hover:bg-muted border border-border/70 text-foreground text-xs font-semibold px-3 py-2 rounded-lg transition"
                >
                  <UserPlus className="w-4 h-4 text-warning" /> Create Assignment (CSV Upload)
                </Button>
              </div>
            </div>

            {/* Permanent Assignment Controls & Bulk Actions — Light Glass Panel */}
            <div
              className="relative overflow-hidden rounded-2xl p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
              style={{
                background: 'linear-gradient(135deg, rgba(255,255,255,0.95) 0%, rgba(240,242,255,0.9) 100%)',
                backdropFilter: 'blur(16px)',
                border: '1px solid rgba(2,132,199,0.15)',
                boxShadow: '0 4px 20px rgba(2,132,199,0.08)',
              }}
            >
              <div className="space-y-1">
                <div className="text-[0.6875rem] font-bold uppercase tracking-widest flex items-center gap-2" style={{ color: '#0284c7' }}>
                  <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: '#0284c7' }}></span>
                  Mail &amp; Assessment Actions
                </div>
                <div className="text-xs font-medium" style={{ color: '#64748b' }}>
                  {selectedCandidateIds.length > 0 ? (
                    <span className="font-bold" style={{ color: '#0369a1' }}>{selectedCandidateIds.length} candidate(s) selected</span>
                  ) : (
                    <span>Tick the boxes below to act on several candidates at once.</span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {/* Select All */}
                <Button variant="ghost"
                  onClick={() => {
                    setSelectedCandidateIds(filteredCandidates.map(c => c.id));
                    toast.success(`Selected all ${filteredCandidates.length} candidate${filteredCandidates.length===1?'':'s'}.`);
                  }}
                  className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border transition cursor-pointer"
                  style={{ background: 'rgba(2,132,199,0.06)', border: '1px solid rgba(2,132,199,0.2)', color: '#0369a1' }}
                  title="Select all candidates for this assessment"
                >
                  <Check className="w-3.5 h-3.5" />
                  Select All
                </Button>

                {/* Deactivate Students */}
                <Button variant="ghost"
                  onClick={() => {
                    if (selectedCandidateIds.length === 0) { toast.error('Please select at least one candidate first.'); return; }
                    onSetCandidates(prev => prev.map(c => selectedCandidateIds.includes(c.id) ? { ...c, status: 'INACTIVE', candidateStatus: 'INACTIVE' } : c));
                    toast.success(`Deactivated ${selectedCandidateIds.length} candidate${selectedCandidateIds.length===1?'':'s'}.`);
                    void pushStatusToServer(selectedCandidateIds, 'INACTIVE');
                    setSelectedCandidateIds([]);
                  }}
                  disabled={selectedCandidateIds.length === 0}
                  className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border transition cursor-pointer"
                  style={selectedCandidateIds.length > 0 ? {
                    background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.25)', color: '#b45309', cursor: 'pointer'
                  } : {
                    background: 'rgba(100,116,139,0.06)', border: '1px solid rgba(100,116,139,0.15)', color: '#94a3b8', cursor: 'not-allowed', opacity: 0.5
                  }}
                  title="Deactivate the selected candidates"
                >
                  <X className="w-3.5 h-3.5" /> Deactivate
                </Button>

                {/* Activate Students */}
                <Button variant="ghost"
                  onClick={() => {
                    if (selectedCandidateIds.length === 0) { toast.error('Please select at least one candidate first.'); return; }
                    onSetCandidates(prev => prev.map(c => selectedCandidateIds.includes(c.id) ? { ...c, status: 'ACTIVE', candidateStatus: 'ACTIVE' } : c));
                    toast.success(`Activated ${selectedCandidateIds.length} candidate${selectedCandidateIds.length===1?'':'s'}.`);
                    void pushStatusToServer(selectedCandidateIds, 'ACTIVE');
                    setSelectedCandidateIds([]);
                  }}
                  disabled={selectedCandidateIds.length === 0}
                  className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border transition cursor-pointer"
                  style={selectedCandidateIds.length > 0 ? {
                    background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.25)', color: '#059669', cursor: 'pointer'
                  } : {
                    background: 'rgba(100,116,139,0.06)', border: '1px solid rgba(100,116,139,0.15)', color: '#94a3b8', cursor: 'not-allowed', opacity: 0.5
                  }}
                  title="Activate the selected candidates"
                >
                  <Check className="w-3.5 h-3.5" /> Activate
                </Button>

                {/* Clear Selection */}
                {selectedCandidateIds.length > 0 && (
                  <Button variant="ghost"
                    onClick={() => { setSelectedCandidateIds([]); toast.success('Selection cleared.'); }}
                    className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border transition cursor-pointer"
                    style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.2)', color: '#dc2626' }}
                    title="Clear selection"
                  >
                    Clear Selection
                  </Button>
                )}

                {/* Separator */}
                <div className="w-px mx-0.5 self-stretch" style={{ background: 'rgba(2,132,199,0.15)' }} />

                {/* Generate Link */}
                <Button variant="ghost"
                  onClick={handleBulkGenerateLinks}
                  disabled={selectedCandidateIds.length === 0}
                  className={`flex items-center gap-1.5 text-xs font-bold px-3.5 py-1.5 rounded-lg border transition cursor-pointer text-primary-foreground ${
                    selectedCandidateIds.length > 0
                      ? 'bg-gradient-primary hover:shadow-[var(--shadow-glow)] hover:-translate-y-0.5 border-transparent shadow-xs'
                      : 'bg-muted text-muted-foreground border-border/70 cursor-not-allowed opacity-50'
                  }`}
                  title={selectedCandidateIds.length === 0 ? 'Disabled: Select candidates first.' : 'Generate unique evaluation links for selected candidates'}
                >
                  <Sparkles className="w-3.5 h-3.5" /> Generate Link
                </Button>

                {/* Bulk Send Invite */}
                {(() => {
                  const selectedCands = filteredCandidates.filter(c => selectedCandidateIds.includes(c.id));
                  const selectedWithLinks = selectedCands.filter(c => c.link !== null && c.link !== '' && c.status === 'ACTIVE' && !c.submittedDate);
                  const isSendEnabled = selectedCandidateIds.length > 0 && selectedWithLinks.length > 0;
                  return (
                    <Button variant="ghost"
                      onClick={() => chooseInvitation()}
                      disabled={!isSendEnabled}
                      className="flex items-center gap-1.5 text-xs font-bold px-3.5 py-1.5 rounded-lg border transition cursor-pointer"
                      style={isSendEnabled ? {
                        background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)', color: '#059669',
                        boxShadow: '0 2px 6px rgba(16,185,129,0.15)',
                      } : {
                        background: 'rgba(100,116,139,0.06)', border: '1px solid rgba(100,116,139,0.15)', color: '#94a3b8', cursor: 'not-allowed', opacity: 0.5,
                      }}
                      title={!isSendEnabled ? 'Disabled: Select candidates with generated links.' : `Send invitations to ${selectedWithLinks.length} candidate(s)`}
                    >
                      <Send className="w-3.5 h-3.5" /> Bulk Send Invite
                    </Button>
                  );
                })()}

                {/* Bulk Send Reminder */}
                {(() => {
                  const selectedCands = filteredCandidates.filter(c => selectedCandidateIds.includes(c.id));
                  const selectedWithInvites = selectedCands.filter(c =>
                    (c.inviteSent || !!c.lastInviteSentAt) && !c.submittedDate && c.status === 'ACTIVE' && !(new Date() > new Date(c.endTime) || c.interviewExpired)
                  );
                  const isReminderEnabled = selectedCandidateIds.length > 0 && selectedWithInvites.length > 0;
                  return (
                    <Button variant="ghost"
                      onClick={handleBulkSendReminders}
                      disabled={!isReminderEnabled}
                      className="flex items-center gap-1.5 text-xs font-bold px-3.5 py-1.5 rounded-lg border transition cursor-pointer"
                      style={isReminderEnabled ? {
                        background: 'rgba(6,182,212,0.1)', border: '1px solid rgba(6,182,212,0.3)', color: '#0891b2',
                        boxShadow: '0 2px 6px rgba(139,92,246,0.15)',
                      } : {
                        background: 'rgba(100,116,139,0.06)', border: '1px solid rgba(100,116,139,0.15)', color: '#94a3b8', cursor: 'not-allowed', opacity: 0.5,
                      }}
                      title={!isReminderEnabled ? 'Disabled: Candidates must have invites and be active.' : `Send reminders to ${selectedWithInvites.length} candidate(s)`}
                    >
                      <Bell className="w-3.5 h-3.5" /> Bulk Send Reminder
                    </Button>
                  );
                })()}

                {/* Delete Selected */}
                <Button variant="ghost"
                  onClick={handleBulkDeleteCandidates}
                  disabled={selectedCandidateIds.length === 0}
                  className="flex items-center gap-1.5 text-xs font-bold px-3.5 py-1.5 rounded-lg border transition cursor-pointer"
                  style={selectedCandidateIds.length > 0 ? {
                    background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', color: '#dc2626',
                  } : {
                    background: 'rgba(100,116,139,0.06)', border: '1px solid rgba(100,116,139,0.15)', color: '#94a3b8', cursor: 'not-allowed', opacity: 0.5,
                  }}
                  title={selectedCandidateIds.length === 0 ? 'Please select the candidates you want to delete.' : 'Remove all selected candidates'}
                >
                  <Trash className="w-3.5 h-3.5" /> Delete Selected
                </Button>
              </div>
            </div>

            {/* Candidate Table Grid */}
            <div className={`overflow-x-auto bg-card border border-border/70 rounded-xl shadow-2xs transition-all duration-200 ${openMenuCandId ? 'pb-40' : ''}`}>
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40 border-b border-border/70">
                    <TableHead className="w-[45px] text-center px-3 py-3">
                      <Checkbox

                        checked={selectedCandidateIds.length === filteredCandidates.length && filteredCandidates.length > 0}
                        onCheckedChange={(e) => {
                          if (e) {
                            setSelectedCandidateIds(filteredCandidates.map(c => c.id));
                          } else {
                            setSelectedCandidateIds([]);
                          }
                        }}
                        className="rounded border-border text-foreground focus:ring-slate-900 cursor-pointer"
                        title="Select all"
                      />
                    </TableHead>
                    <TableHead className="font-bold text-foreground text-[0.6875rem] uppercase tracking-wider px-3 py-3 w-[100px]">Candidate</TableHead>
                    <TableHead className="font-bold text-foreground text-[0.6875rem] uppercase tracking-wider px-3 py-3">Contact details</TableHead>
                    <TableHead className="font-bold text-foreground text-[0.6875rem] uppercase tracking-wider px-3 py-3 text-center w-[90px]">Status</TableHead>
                    <TableHead className="font-bold text-foreground text-[0.6875rem] uppercase tracking-wider px-3 py-3 min-w-[180px]">Link & password</TableHead>
                    <TableHead className="font-bold text-foreground text-[0.6875rem] uppercase tracking-wider px-3 py-3 text-center">Send email</TableHead>
                    <TableHead className="font-bold text-foreground text-[0.6875rem] uppercase tracking-wider px-3 py-3 text-center">Testing tools</TableHead>
                    <TableHead className="font-bold text-foreground text-[0.6875rem] uppercase tracking-wider px-3 py-3 text-center">Email status</TableHead>
                    <TableHead className="font-bold text-foreground text-[0.6875rem] uppercase tracking-wider px-3 py-3">Email history</TableHead>
                    <TableHead className="font-bold text-foreground text-[0.6875rem] uppercase tracking-wider px-3 py-3 text-center">AI Scorecard</TableHead>
                    <TableHead className="font-bold text-foreground text-[0.6875rem] uppercase tracking-wider px-3 py-3 text-center">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredCandidates.map((c) => {
                    const hasLink = c.link !== null && c.link !== '';
                    const isCompleted = !!c.submittedDate;
                    const isActive = c.status === 'ACTIVE';
                    const isExpired = new Date() > new Date(c.endTime) || c.interviewExpired;
                    const hasInvite = c.inviteSent || !!c.lastInviteSentAt;

                    // Compute individual button states based on strict business rules
                    const inviteEnabled = hasLink && isActive && !isCompleted;
                    const reminderEnabled = hasInvite && !isCompleted && isActive && !isExpired;

                    const isReportReady = c.reportStatus === 'GENERATED';

                    // Mail Status display parameters
                    const mailStatusValue = c.rowLoading
                      ? 'Sending'
                      : (c.mailStatus || (hasInvite ? (c.reminderCount ? 'Reminder Sent' : 'Invite Sent') : 'Not Sent'));

                    return (
                      <TableRow key={c.id} className={`hover:bg-muted/40 border-b border-border ${!isActive ? 'opacity-70 bg-muted/20' : ''}`}>
                        {/* 0. Row Selector */}
                        <TableCell className="text-center px-3 py-3.5">
                          <Checkbox

                            checked={selectedCandidateIds.includes(c.id)}
                            onCheckedChange={(e) => {
                              if (e) {
                                setSelectedCandidateIds(prev => [...prev, c.id]);
                              } else {
                                setSelectedCandidateIds(prev => prev.filter(id => id !== c.id));
                              }
                            }}
                            className="rounded border-border text-foreground focus:ring-slate-900 cursor-pointer"
                          />
                        </TableCell>

                        {/* 1. Candidate ID */}
                        <TableCell className="px-3 py-3.5">
                          <span className="font-mono text-[0.6875rem] font-bold bg-muted border border-border/70 text-foreground rounded px-1.5 py-0.5">
                            #{c.id}
                          </span>
                        </TableCell>

                        {/* 2. Candidate Info */}
                        <TableCell className="px-3 py-3.5">
                          <div className="font-bold text-foreground text-xs">{c.name}</div>
                          <div className="text-[0.6875rem] text-muted-foreground font-mono mt-0.5">{c.email}</div>
                          {c.phone && <div className="text-[0.6875rem] text-muted-foreground font-mono">{c.phone}</div>}
                        </TableCell>

                        {/* 3. Candidate Status (Static Status Badge) */}
                        <TableCell className="text-center px-3 py-3.5">
                          <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[0.6875rem] font-bold border ${
                            isActive
                              ? 'bg-[var(--success-soft)] border-success/30 text-success'
                              : 'bg-[var(--destructive-soft)] border-destructive/30 text-destructive'
                          }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-success' : 'bg-destructive animate-pulse'}`}></span>
                            {isActive ? 'Active' : 'Inactive'}
                          </span>
                        </TableCell>

                        {/* 4. Credentials & Link */}
                        <TableCell className="px-3 py-3.5">
                          {hasLink ? (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5 max-w-[200px]">
                                <span className="text-[0.6875rem] text-muted-foreground bg-muted/40 border border-border/70 px-1.5 py-0.5 rounded truncate font-mono select-all" title={c.link || ''}>
                                  {c.link}
                                </span>
                                <Button variant="ghost"
                                  onClick={() => {
                                    navigator.clipboard.writeText(c.link || '');
                                    toast.success('Link copied.');
                                  }}
                                  className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                                  title="Copy Link"
                                >
                                  <Copy className="w-3 h-3" />
                                </Button>
                              </div>
                              {c.password && (
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[0.6875rem] text-muted-foreground font-semibold uppercase">Pwd:</span>
                                  <span className="text-[0.6875rem] font-mono text-muted-foreground bg-muted/40 px-1 py-0.2 rounded border border-border">
                                    {c.password}
                                  </span>
                                  <Button variant="ghost"
                                    onClick={() => {
                                      navigator.clipboard.writeText(c.password || '');
                                      toast.success('Password copied.');
                                    }}
                                    className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                                    title="Copy Password"
                                  >
                                    <Copy className="w-2.5 h-2.5" />
                                  </Button>
                                </div>
                              )}
                              <div className="pt-0.5">
                                <Button variant="ghost"
                                  disabled={!isActive}
                                  onClick={() => handleRegenerateCandidateLink(c.id)}
                                  className={`text-[0.6875rem] font-bold px-1.5 py-0.5 rounded transition border ${
                                    isActive
                                      ? 'text-warning bg-[var(--warning-soft)] hover:bg-[var(--warning-soft)] border-warning/30 cursor-pointer'
                                      : 'text-muted-foreground bg-muted/40 border-border/70 cursor-not-allowed opacity-60'
                                  }`}
                                  title={isActive ? "Previous link will be invalidated and fresh credentials issued." : "Disabled: Candidate must be Active to regenerate link."}
                                >
                                  Regenerate Link
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button variant="ghost"
                              disabled={!isActive}
                              onClick={() => handleGenerateCandidateLink(c.id)}
                              className={`flex items-center gap-1 text-[0.6875rem] font-bold px-2.5 py-1.5 rounded transition shadow-2xs ${
                                isActive
                                  ? 'bg-primary hover:bg-primary-glow text-primary-foreground cursor-pointer'
                                  : 'bg-muted text-muted-foreground border border-border/70 cursor-not-allowed opacity-60'
                              }`}
                              title={isActive ? "Links are never generated automatically — click to generate unique credentials" : "Disabled: Candidate must be Active to generate evaluation link."}
                            >
                              <Sparkles className={`w-2.5 h-2.5 ${isActive ? 'text-warning' : 'text-muted-foreground'}`} />
                              Generate Link
                            </Button>
                          )}
                        </TableCell>

                        {/* 5. Mailing Controls — Light buttons */}
                        <TableCell className="px-3 py-3.5 text-center">
                          {c.rowLoading ? (
                            <div className="flex flex-col items-center justify-center gap-1">
                              <Loader2 className="w-4 h-4 animate-spin" style={{ color: '#0891b2' }} />
                              <span className="text-[0.6875rem] font-bold" style={{ color: '#0891b2' }}>Sending...</span>
                            </div>
                          ) : (
                            <div className="flex flex-col gap-1.5 max-w-[120px] mx-auto">
                              {/* Send Invite */}
                              <Button variant="ghost"
                                onClick={() => chooseInvitation(c.id)}
                                disabled={!inviteEnabled}
                                className="text-[0.6875rem] font-bold px-2 py-1.5 rounded-lg border inline-flex items-center justify-center gap-1 transition cursor-pointer"
                                style={inviteEnabled ? {
                                  background: 'rgba(16,185,129,0.08)',
                                  border: '1px solid rgba(16,185,129,0.25)',
                                  color: '#059669',
                                } : {
                                  background: 'rgba(100,116,139,0.05)',
                                  border: '1px solid rgba(100,116,139,0.12)',
                                  color: '#cbd5e1',
                                  cursor: 'not-allowed',
                                }}
                                title={
                                  !hasLink ? 'Invite disabled: credentials link must be generated first.'
                                    : !isActive ? 'Invite disabled: candidate is inactive.'
                                    : isCompleted ? 'Invite disabled: candidate completed assessment.'
                                    : 'Transmit or resend assessment invitation'
                                }
                              >
                                <Send className="w-2.5 h-2.5" />
                                {hasInvite ? 'Resend Invite' : 'Send Invite'}
                              </Button>

                              {/* Send Reminder */}
                              <Button variant="ghost"
                                onClick={() => handleSendReminder(c.id)}
                                disabled={!reminderEnabled}
                                className="text-[0.6875rem] font-bold px-2 py-1.5 rounded-lg border inline-flex items-center justify-center gap-1 transition cursor-pointer"
                                style={reminderEnabled ? {
                                  background: 'rgba(139,92,246,0.08)',
                                  border: '1px solid rgba(139,92,246,0.25)',
                                  color: '#0891b2',
                                } : {
                                  background: 'rgba(100,116,139,0.05)',
                                  border: '1px solid rgba(100,116,139,0.12)',
                                  color: '#cbd5e1',
                                  cursor: 'not-allowed',
                                }}
                                title={
                                  !hasInvite ? 'Reminder disabled: invitation must be sent first.'
                                    : isCompleted ? 'Reminder disabled: candidate completed assessment.'
                                    : !isActive ? 'Reminder disabled: candidate is inactive.'
                                    : isExpired ? 'Reminder disabled: interview schedule has expired.'
                                    : 'Transmit reminder to outstanding candidate'
                                }
                              >
                                <Bell className="w-2.5 h-2.5" />
                                {c.reminderCount ? `Remind (${c.reminderCount})` : 'Send Reminder'}
                              </Button>
                            </div>
                          )}
                        </TableCell>

                        {/* 6. Simulation Sandbox (Helps Admin test active/completed/expired rules dynamically) */}
                        <TableCell className="px-3 py-3.5 text-center">
                          <div className="flex flex-col gap-1.5 max-w-[120px] mx-auto">
                            {/* Simulate Completion Action */}
                            <Button variant="ghost"
                              onClick={() => handleSimulateCompletion(c.id)}
                              disabled={isCompleted}
                              className={`text-[0.6875rem] font-bold px-2 py-1 rounded border transition select-none ${
                                isCompleted
                                  ? 'bg-slate-150 border-border/70 text-muted-foreground cursor-not-allowed'
                                  : 'bg-[var(--warning-soft)] hover:bg-[var(--warning-soft)] border-warning/30 text-warning cursor-pointer'
                              }`}
                              title={isCompleted ? 'Assessment completed' : 'Simulate candidate completing assessment instantly'}
                            >
                              {isCompleted ? '✓ Completed' : '⚡ Simulate Submit'}
                            </Button>

                            {/* Toggle Expiry Action */}
                            <Button variant="ghost"
                              onClick={() => handleToggleExpiry(c.id)}
                              className={`text-[0.6875rem] font-bold px-2 py-1 rounded border transition cursor-pointer select-none ${
                                isExpired
                                  ? 'bg-[var(--warning-soft)] border-warning/30 text-warning hover:bg-[var(--warning-soft)]'
                                  : 'bg-muted border-border/70 text-muted-foreground hover:bg-muted'
                              }`}
                              title="Mark as expired to test how reminders behave"
                            >
                              {isExpired ? 'Un-expire' : 'Expire'}
                            </Button>
                          </div>
                        </TableCell>

                        {/* 7. Mail Status Badge — Light pills */}
                        <TableCell className="text-center px-3 py-3.5">
                          {(() => {
                            switch (mailStatusValue) {
                              case 'Sending':
                                return (
                                  <span className="text-[0.6875rem] font-bold px-2.5 py-1 rounded-full inline-flex items-center gap-1 animate-pulse bg-[var(--warning-soft)] border border-warning/30 text-warning">
                                    <Loader2 className="w-3 h-3 animate-spin" /> Sending
                                  </span>
                                );
                              case 'Invite Sent':
                                return (
                                  <span className="text-[0.6875rem] font-bold px-2.5 py-1 rounded-full inline-flex items-center gap-1 bg-[var(--success-soft)] border border-success/30 text-success">
                                    <MailCheck className="w-3 h-3" /> Invited
                                  </span>
                                );
                              case 'Reminder Sent':
                                return (
                                  <span className="text-[0.6875rem] font-bold px-2.5 py-1 rounded-full inline-flex items-center gap-1 bg-[var(--warning-soft)] border border-warning/30 text-warning">
                                    <Bell className="w-3 h-3" /> Reminded ({c.reminderCount || 1})
                                  </span>
                                );
                              case 'Failed':
                                return (
                                  <span className="text-[0.6875rem] font-bold px-2.5 py-1 rounded-full inline-flex items-center gap-1 bg-[var(--destructive-soft)] border border-destructive/30 text-destructive">
                                    <MailQuestion className="w-3 h-3" /> Failed
                                  </span>
                                );
                              default:
                                return (
                                  <span className="text-[0.6875rem] font-bold px-2.5 py-1 rounded-full inline-flex items-center gap-1 bg-muted/40 border border-border/70 text-muted-foreground">
                                    Not Sent
                                  </span>
                                );
                            }
                          })()}
                        </TableCell>

                        {/* 8. Mailing Stats & Timestamps */}
                        <TableCell className="px-3 py-3.5 text-xs">
                          <div
                            className="space-y-1.5 font-sans p-2 rounded-lg"
                            style={{ background: 'rgba(99,102,241,0.03)', border: '1px solid rgba(99,102,241,0.1)' }}
                          >
                            <div className="flex items-center gap-1 text-[0.6875rem]">
                              <span className="text-muted-foreground font-semibold">Schedule:</span>
                              <span className={`font-bold ${isExpired ? 'text-warning' : 'text-success'}`}>
                                {isExpired ? 'Expired' : 'Active'}
                              </span>
                            </div>
                            {c.inviteSentAt && (
                              <div className="text-[0.6875rem] leading-tight">
                                <span className="text-muted-foreground block">Invited on:</span>
                                <span className="text-muted-foreground">{new Date(c.inviteSentAt).toLocaleString()}</span>
                              </div>
                            )}
                            {c.lastReminderSentAt && (
                              <div className="text-[0.6875rem] leading-tight">
                                <span className="text-muted-foreground block">Last reminder:</span>
                                <span className="text-muted-foreground">{new Date(c.lastReminderSentAt).toLocaleString()}</span>
                              </div>
                            )}
                            <div className="text-[0.6875rem] text-muted-foreground font-mono">
                              Ends: {new Date(c.endTime).toLocaleDateString()}
                            </div>
                          </div>
                        </TableCell>

                        {/* 9. AI Scorecard */}
                        <TableCell className="text-center px-3 py-3.5">
                          <div className="flex items-center justify-center gap-1.5">
                            {c.linkGenerated && c.interviewId && (
                              <Button variant="ghost"
                                onClick={() => handleCheckCandidateStatus(c.id)}
                                disabled={syncingCandidateId === c.id}
                                className="p-1.5 rounded border border-border/70 text-foreground hover:bg-muted/40 transition cursor-pointer"
                                title="Check the latest status"
                              >
                                <RefreshCw className={`w-3.5 h-3.5 ${syncingCandidateId === c.id ? 'animate-spin' : ''}`} />
                              </Button>
                            )}
                            <Button variant="ghost"
                              onClick={() => onOpenReport(c, activeAssessment)}
                              disabled={!isReportReady}
                              className={`text-[0.6875rem] font-bold px-2.5 py-1 rounded transition ${
                                isReportReady
                                  ? 'bg-card hover:bg-muted/40 border border-border/70 text-foreground hover:text-foreground cursor-pointer shadow-2xs'
                                  : 'bg-muted/40 border border-border/70 text-muted-foreground cursor-not-allowed opacity-50'
                              }`}
                              title={isReportReady ? 'View candidate AI scorecard' : 'Report is not available yet'}
                            >
                              View Report
                            </Button>
                          </div>
                        </TableCell>

                        {/* 10. Actions (Three-dots dropdown menu or Confirmation states) */}
                        <TableCell className="text-center px-3 py-3.5 relative">
                          {deleteConfirmCandId === c.id ? (
                            <div className="flex items-center justify-center gap-1.5 min-w-[140px] mx-auto">
                              {doubleConfirmCandId === c.id ? (
                                <Button variant="ghost"
                                  onClick={() => {
                                    handleFinalDeleteCandidate(c.id);
                                    setDeleteConfirmCandId(null);
                                    setDoubleConfirmCandId(null);
                                  }}
                                  className="bg-destructive hover:bg-destructive text-destructive-foreground text-[0.6875rem] font-bold px-2 py-1 rounded transition animate-pulse cursor-pointer shadow-3xs"
                                  title="Delete permanently"
                                >
                                  Confirm Delete
                                </Button>
                              ) : (
                                <Button variant="ghost"
                                  onClick={() => handleDoubleConfirmDeleteCandidate(c.id)}
                                  className="bg-primary hover:bg-primary-glow text-primary-foreground text-[0.6875rem] font-bold px-2 py-1 rounded transition cursor-pointer shadow-3xs"
                                  title="Click again to confirm deletion"
                                >
                                  Sure?
                                </Button>
                              )}
                              <Button variant="ghost"
                                onClick={() => {
                                  setDeleteConfirmCandId(null);
                                  setDoubleConfirmCandId(null);
                                }}
                                className="px-2 py-1 border border-border/70 bg-card hover:bg-muted/40 text-muted-foreground hover:text-foreground rounded transition cursor-pointer text-[0.6875rem] font-bold"
                                title="Cancel"
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <div className="inline-block text-left">
                              <Button variant="ghost"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuCandId(openMenuCandId === c.id ? null : c.id);
                                }}
                                className="p-1.5 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition cursor-pointer"
                                title="More Actions"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </Button>

                              {openMenuCandId === c.id && (
                                <>
                                  <div
                                    className="fixed inset-0 z-30"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenMenuCandId(null);
                                    }}
                                  />

                                  <div className="absolute right-0 mt-1 w-44 bg-card border border-border/70 rounded-lg shadow-lg py-1.5 z-40 text-left font-sans">
                                    {/* Option: Activate */}
                                    <Button variant="ghost"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setOpenMenuCandId(null);
                                        onSetCandidates(prev => prev.map(cand => cand.id === c.id ? { ...cand, status: 'ACTIVE', candidateStatus: 'ACTIVE' } : cand));
                                        toast.success(`${c.name} is now active`);
                                        void pushStatusToServer([c.id], 'ACTIVE');
                                      }}
                                      disabled={isActive}
                                      className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold transition ${
                                        isActive
                                          ? 'text-muted-foreground bg-muted/40 cursor-not-allowed'
                                          : 'text-foreground hover:bg-[var(--success-soft)] hover:text-success cursor-pointer'
                                      }`}
                                    >
                                      <Check className="w-3.5 h-3.5 text-success" />
                                      Activate
                                    </Button>

                                    {/* Option: Deactivate */}
                                    <Button variant="ghost"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setOpenMenuCandId(null);
                                        onSetCandidates(prev => prev.map(cand => cand.id === c.id ? { ...cand, status: 'INACTIVE', candidateStatus: 'INACTIVE' } : cand));
                                        toast.success(`${c.name} is now inactive`);
                                        void pushStatusToServer([c.id], 'INACTIVE');
                                      }}
                                      disabled={!isActive}
                                      className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold transition ${
                                        !isActive
                                          ? 'text-muted-foreground bg-muted/40 cursor-not-allowed'
                                          : 'text-foreground hover:bg-[var(--warning-soft)] hover:text-warning cursor-pointer'
                                      }`}
                                    >
                                      <X className="w-3.5 h-3.5 text-warning" />
                                      Deactivate
                                    </Button>

                                    <div className="border-t border-border my-1"></div>

                                    {/* Option: Delete */}
                                    <Button variant="ghost"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setOpenMenuCandId(null);
                                        handleTriggerDeleteCandidate(c.id);
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-destructive hover:bg-[var(--destructive-soft)] transition cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5 text-destructive" />
                                      Delete
                                    </Button>

                                    <div className="border-t border-border my-1 font-sans"></div>

                                    {/* Option: Update Password */}
                                    <Button variant="ghost"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setOpenMenuCandId(null);
                                        setPasswordEditCandId(c.id);
                                        setNewCandPassword(c.password || '');
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted/40 transition cursor-pointer"
                                    >
                                      <Lock className="w-3.5 h-3.5 text-muted-foreground" />
                                      Update Password
                                    </Button>

                                    {/* Option: Reschedule */}
                                    <Button variant="ghost"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setOpenMenuCandId(null);
                                        handleOpenRescheduleModal(c.id);
                                      }}
                                      disabled={!hasLink || !isActive}
                                      title={
                                        !isActive
                                          ? 'Disabled: Candidate must be Active to reschedule.'
                                          : !hasLink
                                          ? 'Disabled: Link must be generated first.'
                                          : 'Reschedule interview to a new time window via API'
                                      }
                                      className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold transition ${
                                        !hasLink || !isActive
                                          ? 'text-muted-foreground bg-muted/40 cursor-not-allowed'
                                          : 'text-foreground hover:bg-muted/40 cursor-pointer'
                                      }`}
                                    >
                                      <Calendar className={`w-3.5 h-3.5 ${hasLink && isActive ? 'text-warning' : 'text-muted-foreground'}`} />
                                      Reschedule
                                    </Button>

                                    {/* Option: Regenerate Report */}
                                    <Button variant="ghost"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setOpenMenuCandId(null);
                                        handleRegenerateReport(c.id);
                                      }}
                                      disabled={!c.submittedDate}
                                      title={c.submittedDate ? 'Request report regeneration' : 'Disabled: Candidate must complete the assessment first.'}
                                      className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold transition ${
                                        c.submittedDate
                                          ? 'text-foreground hover:bg-muted/40 cursor-pointer'
                                          : 'text-muted-foreground bg-muted/40 cursor-not-allowed'
                                      }`}
                                    >
                                      <RefreshCw className={`w-3.5 h-3.5 ${c.submittedDate ? 'text-warning' : 'text-muted-foreground'}`} />
                                      Regenerate Report
                                    </Button>
                                  </div>
                                </>
                              )}
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}

                  {activeAssessmentCandidates.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={11} className="py-12 text-center text-muted-foreground text-xs">
                        No candidates are registered for this assessment. Click "Create Assignment (CSV Upload)" to populate candidates.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          VIEW 4: CANDIDATE UPLOAD / IMPORT FLOW (CSV PARSER WORKSPACE)
          ========================================================================= */}
      {currentView === 'UPLOAD' && activeAssessment && (
        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <Button variant="ghost"
              onClick={() => setCurrentView('DETAIL')}
              className="p-1.5 rounded-lg border border-border/70 hover:bg-muted/40 text-muted-foreground transition"
            >
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <div>
              <h2 className="text-lg font-bold text-foreground dark:text-foreground">
                Import Candidates from a CSV File
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Bulk register assignment schedules for: <span className="font-semibold text-foreground">{activeAssessment.jobTitle}</span>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left side upload interface */}
            <div className="lg:col-span-1 space-y-4">
              {/* Manual Student Registration Form Space */}
              <form onSubmit={handleAddManualCandidate} className="bg-card border border-border/70 rounded-xl p-5 space-y-3.5 shadow-xs">
                <div className="border-b border-border dark:border-border pb-2 flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                    <UserPlus className="w-3.5 h-3.5 text-warning" /> Manual Student Registration
                  </h3>
                  <span className="text-[0.6875rem] bg-[var(--warning-soft)] text-warning dark:bg-[var(--warning-soft)]/40 dark:text-warning px-1.5 py-0.5 rounded-sm font-bold">
                    Quick Add
                  </span>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[0.6875rem] font-bold text-muted-foreground uppercase tracking-wider mb-1">
                      Full Name *
                    </label>
                    <Input
                      type="text"
                      placeholder="e.g. Dr. Jane Doe"
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      className="text-xs h-8.5 bg-muted/20"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-[0.6875rem] font-bold text-muted-foreground uppercase tracking-wider mb-1">
                      Email Address *
                    </label>
                    <Input
                      type="text"
                      placeholder="e.g. jane.doe@example.com"
                      value={manualEmail}
                      onChange={(e) => setManualEmail(e.target.value)}
                      className="text-xs h-8.5 bg-muted/20"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-[0.6875rem] font-bold text-muted-foreground uppercase tracking-wider mb-1">
                      Phone Number (Optional)
                    </label>
                    <Input
                      type="tel"
                      placeholder="10-digit number, e.g. 1234567890"
                      value={manualPhone}
                      onChange={(e) => setManualPhone(e.target.value)}
                      className="text-xs h-8.5 bg-muted/20"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[0.6875rem] font-bold text-muted-foreground uppercase tracking-wider mb-1">
                        Start Time (Optional)
                      </label>
                      <Input
                        type="datetime-local"
                        value={manualStartTime}
                        onChange={(e) => setManualStartTime(e.target.value)}
                        className="text-xs h-8.5 font-mono bg-muted/20"
                      />
                    </div>
                    <div>
                      <label className="block text-[0.6875rem] font-bold text-muted-foreground uppercase tracking-wider mb-1">
                        End Time (Optional)
                      </label>
                      <Input
                        type="datetime-local"
                        value={manualEndTime}
                        onChange={(e) => setManualEndTime(e.target.value)}
                        className="text-xs h-8.5 font-mono bg-muted/20"
                      />
                    </div>
                  </div>

                  {/* Warning and consent check for empty Start/End times */}
                  {(!manualStartTime.trim() || !manualEndTime.trim()) && (
                    <div className="p-2.5 bg-[var(--warning-soft)]/50 dark:bg-[var(--warning-soft)]/20 border border-warning/30 dark:border-warning/40 rounded-lg space-y-1.5">
                      <p className="text-[0.6875rem] text-warning dark:text-warning font-semibold leading-normal">
                        ⚠️ Start Time and End Time are empty. They will default to <strong>current time</strong> and <strong>3 days from now</strong> respectively.
                      </p>
                      <label className="flex items-start gap-2 cursor-pointer">
                        <Checkbox

                          checked={timeConsent}
                          onCheckedChange={(e) => setTimeConsent(e)}
                          className="mt-0.5 rounded border-warning/30 text-warning focus:ring-warning"
                        />
                        <span className="text-[0.6875rem] text-warning dark:text-warning font-bold select-none">
                          I consent to proceed with empty times.
                        </span>
                      </label>
                    </div>
                  )}
                </div>

                <Button variant="ghost"
                  type="submit"
                  disabled={(!manualStartTime.trim() || !manualEndTime.trim()) && !timeConsent}
                  title={(!manualStartTime.trim() || !manualEndTime.trim()) && !timeConsent ? 'Tick the consent box to enable when Start/End time is empty' : 'Add student to list'}
                  className="w-full flex items-center justify-center gap-1.5 bg-primary hover:bg-primary-glow text-primary-foreground text-xs font-bold py-2 rounded-lg transition shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-warning"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Add Student to List
                </Button>
              </form>

              {/* Bulk upload option */}
              <div className="border-t border-border my-4 pt-4">
                <span className="text-[0.6875rem] font-bold text-muted-foreground uppercase tracking-wider block mb-2">Or upload a list of candidates</span>
              </div>

              <div
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) {
                    setUploadedFileName(file.name);
                    const reader = new FileReader();
                    reader.onload = (evt) => parseCSVContent(evt.target?.result as string);
                    reader.readAsText(file);
                  }
                }}
                className={`border-2 border-dashed rounded-xl p-8 text-center transition flex flex-col items-center justify-center min-h-[220px] ${
                  isDragging
                    ? 'border-warning/30 bg-[var(--warning-soft)]/10'
                    : 'border-border/70 bg-card hover:bg-muted/50'
                }`}
              >
                <div className="p-3.5 bg-[var(--warning-soft)] dark:bg-[var(--warning-soft)]/40 text-warning dark:text-warning rounded-full mb-3">
                  <Upload className="w-6 h-6" />
                </div>
                <span className="text-xs font-semibold text-foreground dark:text-foreground">Drag and drop your candidate list here</span>
                <span className="text-[0.6875rem] text-muted-foreground mt-1 block">CSV files only (up to 10 MB)</span>

                <div className="mt-4">
                  <label className="bg-muted dark:bg-card hover:bg-muted text-foreground text-xs font-bold px-3 py-1.5 rounded-lg transition cursor-pointer">
                    Choose File
                    <input
                      type="file"
                      accept=".csv"
                      onChange={handleCSVUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Sample loader card */}
              <div className="bg-gradient-to-br from-[var(--warning-soft)]/30 to-[var(--warning-soft)]/30 p-5 rounded-xl border border-warning/40 dark:border-border space-y-3">
                <span className="text-xs font-bold text-warning dark:text-warning flex items-center gap-1">
                  <Sparkles className="w-4 h-4 animate-pulse" /> Sample File
                </span>
                <p className="text-[0.6875rem] text-muted-foreground leading-relaxed">
                  Generate mock rows (including red-blocking and yellow-warning scenarios) to test validation features:
                </p>
                <Button variant="ghost"
                  onClick={triggerSampleTemplateCSV}
                  className="w-full text-center bg-primary hover:bg-primary-glow text-primary-foreground text-[0.6875rem] font-bold py-2 rounded-lg transition"
                >
                  Use Sample Candidate List
                </Button>
              </div>
            </div>

            {/* Right side parsing preview */}
            <div className="lg:col-span-2 space-y-4">
              {parsedRows.length > 0 ? (
                <div className="space-y-4">
                  {/* Validation Panel */}
                  <div className="p-4 bg-muted/40 border border-border/70 rounded-xl space-y-3">
                    <div className="flex items-center justify-between border-b border-border/70 pb-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Validation Log ({validationErrors.length} Checks flagged)
                      </span>
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        validationErrors.some(e => e.type === 'red')
                          ? 'bg-[var(--destructive-soft)] text-destructive'
                          : validationErrors.length > 0
                            ? 'bg-[var(--warning-soft)] text-warning'
                            : 'bg-[var(--success-soft)] text-success'
                      }`}>
                        {validationErrors.some(e => e.type === 'red')
                          ? 'BLOCKING ERRORS DETECTED'
                          : validationErrors.length > 0
                            ? 'WARNINGS ONLY - CAN PROCEED'
                            : 'ALL CLEAR'}
                      </span>
                    </div>

                    <div className="max-h-[120px] overflow-y-auto space-y-1.5 pr-2">
                      {validationErrors.map((err, i) => (
                        <div key={i} className="flex gap-2 text-[0.6875rem] items-start">
                          <span className={`px-1.5 py-0.5 rounded-sm font-bold text-[0.6875rem] ${err.type === 'red' ? 'bg-[var(--destructive-soft)] text-destructive' : 'bg-[var(--warning-soft)] text-warning'}`}>
                            {err.type.toUpperCase()}
                          </span>
                          <span className="text-muted-foreground font-semibold">Row {err.row}:</span>
                          <span className="text-muted-foreground dark:text-muted-foreground">{err.message} ({err.col})</span>
                        </div>
                      ))}
                      {validationErrors.length === 0 && (
                        <div className="text-success text-xs font-semibold flex items-center gap-1.5 py-2">
                          <CheckCircle className="w-4 h-4" /> All rows meet expected format parameters perfectly!
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Editable grid Table before confirmation */}
                  <div className="bg-card border border-border/70 rounded-xl overflow-hidden shadow-xs">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-muted/50 dark:bg-background/20">
                          <TableHead className="font-semibold text-foreground">Name</TableHead>
                          <TableHead className="font-semibold text-foreground">Email</TableHead>
                          <TableHead className="font-semibold text-foreground">Phone</TableHead>
                          <TableHead className="font-semibold text-foreground">Start Time</TableHead>
                          <TableHead className="font-semibold text-foreground">End Time</TableHead>
                          <TableHead className="w-[50px] text-right"></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {parsedRows.map((row) => (
                          <TableRow key={row.rowId}>
                            <TableCell>
                              <Input
                                value={row.name}
                                onChange={(e) => handleUpdateImportRow(row.rowId, 'name', e.target.value)}
                                className="text-xs h-8 bg-muted/30 font-semibold"
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                value={row.email}
                                onChange={(e) => handleUpdateImportRow(row.rowId, 'email', e.target.value)}
                                className="text-xs h-8 bg-muted/30"
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                value={row.phone}
                                onChange={(e) => handleUpdateImportRow(row.rowId, 'phone', e.target.value)}
                                className="text-xs h-8 bg-muted/30"
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                value={row.startTime}
                                onChange={(e) => handleUpdateImportRow(row.rowId, 'startTime', e.target.value)}
                                className="text-xs h-8 bg-muted/30 font-mono"
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                value={row.endTime}
                                onChange={(e) => handleUpdateImportRow(row.rowId, 'endTime', e.target.value)}
                                className="text-xs h-8 bg-muted/30 font-mono"
                              />
                            </TableCell>
                            <TableCell className="text-right">
                              <Button variant="ghost"
                                onClick={() => handleRemoveImportRow(row.rowId)}
                                className="p-1 hover:text-destructive rounded"
                              >
                                <Trash className="w-3.5 h-3.5" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Submission and Confirmation actions */}
                  <div className="flex justify-end gap-3.5">
                    <Button variant="ghost"
                      onClick={() => {
                        setParsedRows([]);
                        setValidationErrors([]);
                        setUploadedFileName('');
                      }}
                      className="px-4 py-2 border border-border/70 hover:bg-muted/40 text-foreground rounded-lg text-xs font-semibold transition"
                    >
                      Clear Data
                    </Button>
                    <Button variant="ghost"
                      onClick={handleConfirmCandidateImport}
                      disabled={validationErrors.some(e => e.type === 'red')}
                      className={`px-5 py-2 rounded-lg text-xs font-semibold text-primary-foreground transition ${
                        validationErrors.some(e => e.type === 'red')
                          ? 'bg-slate-300 cursor-not-allowed dark:bg-card dark:text-muted-foreground'
                          : 'bg-primary hover:bg-primary-glow shadow-xs cursor-pointer'
                      }`}
                    >
                      Confirm and Load Candidates
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="bg-card border border-border/70 p-20 rounded-xl text-center text-muted-foreground">
                  Please upload a candidate .csv or load the sandbox template on the left to begin candidate validation checks.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    {/* =========================================================================
        RESCHEDULE INTERVIEW MODAL
        ========================================================================= */}
      {rescheduleCandId && (
        <Modal onClose={() => {setRescheduleCandId(null);setRescheduleStartTime('');setRescheduleEndTime('');}}
          dismissible={!isRescheduling} label="Change Schedule" className="max-w-md p-6 space-y-5">
              <div>
                <h3 className="text-sm font-bold text-foreground">Change Schedule</h3>
                <p className="text-[0.6875rem] text-muted-foreground mt-1">
                  Set a new scheduling window for this candidate. This calls{' '}
                  <span className="font-mono text-[0.6875rem] bg-muted px-1 py-0.5 rounded border border-border/70">PUT /interview/{'{id}'}/reschedule</span>.
                </p>
              </div>

              {/* Candidate Info */}
              {(() => {
                const cand = candidates.find(c => c.id === rescheduleCandId);
                return cand ? (
                  <div className="bg-muted/40 border border-border/70 rounded-lg p-3 text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground font-semibold">Candidate:</span>
                      <span className="font-bold text-foreground">{cand.name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground font-semibold">Assessment reference:</span>
                      <span className="font-mono text-[0.6875rem] text-muted-foreground">{cand.interviewId || '—'}</span>
                    </div>
                  </div>
                ) : null;
              })()}

              {/* Time Inputs */}
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    New Start Time <span className="text-destructive">*</span>
                  </label>
                  <Input
                    type="datetime-local"
                    value={rescheduleStartTime}
                    onChange={(e) => setRescheduleStartTime(e.target.value)}
                    className="text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    New End Time <span className="text-destructive">*</span>
                  </label>
                  <Input
                    type="datetime-local"
                    value={rescheduleEndTime}
                    onChange={(e) => setRescheduleEndTime(e.target.value)}
                    className="text-xs"
                  />
                </div>

                {/* Validation hint */}
                {rescheduleStartTime && rescheduleEndTime && new Date(rescheduleEndTime) <= new Date(rescheduleStartTime) && (
                  <div className="text-[0.6875rem] text-destructive font-semibold flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" /> End Time must be after Start Time.
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="flex gap-2 pt-2 border-t border-gray-100">
                <Button variant="ghost"
                  onClick={() => {
                    setRescheduleCandId(null);
                    setRescheduleStartTime('');
                    setRescheduleEndTime('');
                  }}
                  disabled={isRescheduling}
                  className="flex-1 py-2 bg-card border border-border/70 hover:bg-muted/40 text-foreground rounded-md text-xs font-semibold text-center transition cursor-pointer"
                >
                  Cancel
                </Button>
                <Button variant="ghost"
                  onClick={handleRescheduleSubmit}
                  disabled={isRescheduling || !rescheduleStartTime || !rescheduleEndTime}
                  className={`flex-1 py-2 rounded-md text-xs font-semibold text-center text-white transition flex items-center justify-center gap-2 ${
                    isRescheduling
                      ? 'bg-primary/70 cursor-wait'
                      : 'bg-primary hover:bg-primary-glow cursor-pointer'
                  }`}
                >
                  {isRescheduling ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Rescheduling...
                    </>
                  ) : (
                    'Change Schedule'
                  )}
                </Button>
              </div>
        </Modal>
      )}
      {/* =========================================================================
          UPDATE PASSWORD DIALOG
          ========================================================================= */}
      {inviteTarget && <Modal label="Send assessment invitation" onClose={() => setInviteTarget(null)}>
        <AssessmentMailPicker templates={templates} value={inviteTemplateId} onChange={setInviteTemplateId}/>
        <button disabled={!inviteTemplateId} onClick={() => {
          const template = templates.find(item => item.id === inviteTemplateId);
          if (!template) return;
          setInviteTarget(null);
          if (inviteTarget.id) void handleSendInvite(inviteTarget.id, template);
          else void handleBulkSendInvites(template);
        }}>Send email</button>
      </Modal>}
      {passwordEditCandId && (
        <Modal onClose={() => {setPasswordEditCandId(null);setNewCandPassword('');}}
          dismissible={!isSavingPassword} label="Change Candidate Password" className="max-w-md p-6 space-y-4 text-left">
              <div>
                <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Lock className="w-4 h-4 text-muted-foreground" /> Change Candidate Password
                </h3>
                <p className="text-[0.6875rem] text-muted-foreground mt-1">
                  Assign a new evaluation access credential key for this candidate.
                </p>
              </div>

              {/* Candidate Metadata Summary */}
              {(() => {
                const target = candidates.find(c => c.id === passwordEditCandId);
                return target ? (
                  <div className="bg-muted/40 border border-border/70 rounded-lg p-3 text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground font-semibold">Candidate:</span>
                      <span className="font-bold text-foreground">{target.name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground font-semibold">Email:</span>
                      <span className="font-semibold text-muted-foreground">{target.email}</span>
                    </div>
                  </div>
                ) : null;
              })()}

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">New password <span className="text-destructive">*</span></label>
                <Input
                  value={newCandPassword}
                  onChange={(e) => setNewCandPassword(e.target.value)}
                  placeholder="Enter a new password for this candidate..."
                  className="text-xs font-bold"
                />
              </div>

              <div className="flex gap-2 pt-2 border-t border-gray-150">
                <Button variant="ghost"
                  onClick={() => {
                    setPasswordEditCandId(null);
                    setNewCandPassword('');
                  }}
                  disabled={isSavingPassword}
                  className="flex-1 py-2 bg-card border border-border/70 hover:bg-muted/40 text-foreground rounded-md text-xs font-semibold text-center transition cursor-pointer"
                >
                  Cancel
                </Button>
                <Button variant="ghost"
                  onClick={handleUpdatePasswordSubmit}
                  disabled={isSavingPassword || !newCandPassword.trim()}
                  className={`flex-1 py-2 rounded-md text-xs font-semibold text-center text-white transition flex items-center justify-center gap-2 ${
                    isSavingPassword
                      ? 'bg-primary/70 cursor-wait'
                      : 'bg-primary hover:bg-primary-glow cursor-pointer'
                  }`}
                >
                  Save Password
                </Button>
              </div>
        </Modal>
      )}
    </div>
  );
}
