import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Candidate, AssessmentProfile, Question } from '../types';
import { 
  CheckCircle, 
  AlertCircle, 
  Mic, 
  MicOff, 
  Video, 
  Volume2, 
  Lock, 
  Play, 
  ArrowRight, 
  ArrowLeft, 
  Sparkles, 
  Check, 
  RotateCcw, 
  HelpCircle,
  Clock,
  Loader2
} from 'lucide-react';
import { toast } from '@/components/ui/toast';

interface CandidateWorkspaceSimulatorProps {
  candidate: Candidate;
  assessment: AssessmentProfile;
  onSubmit: (answers: Record<string, string>, simulatedReport: any) => void;
  onClose: () => void;
}

type StepType = 'LOGIN' | 'CALIBRATION' | 'INSTRUCTIONS' | 'TEST' | 'SUBMITTING' | 'COMPLETE';

export default function CandidateWorkspaceSimulator({
  candidate,
  assessment,
  onSubmit,
  onClose
}: CandidateWorkspaceSimulatorProps) {
  const [step, setStep] = useState<StepType>('LOGIN');
  const [passwordInput, setPasswordInput] = useState('');
  
  // Calibration steps
  const [micActive, setMicActive] = useState(false);
  const [camActive, setCamActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);

  // Test states
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  
  // Recording states
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [questionTimer, setQuestionTimer] = useState(0);
  const [customTranscript, setCustomTranscript] = useState('');

  // Submitting evaluation animation states
  const [evalStep, setEvalStep] = useState(0);

  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const recordingTimerRef = useRef<NodeJS.Timeout | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);

  const questions = assessment.questions;
  const currentQuestion = questions[currentQuestionIndex];

  // Simulated Mic meter
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (micActive) {
      interval = setInterval(() => {
        setMicLevel(Math.floor(Math.random() * 60) + 20);
      }, 150);
    } else {
      setMicLevel(0);
    }
    return () => clearInterval(interval);
  }, [micActive]);

  // Audio wave visualizer animation during recording
  useEffect(() => {
    if (isRecording) {
      let phase = 0;
      const draw = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        
        ctx.beginPath();
        const width = canvas.width;
        const height = canvas.height;
        const midY = height / 2;
        
        // Draw 3 layers of overlapping waves
        for (let wave = 0; wave < 3; wave++) {
          ctx.beginPath();
          ctx.strokeStyle = wave === 0 ? 'rgba(17, 24, 39, 0.9)' : wave === 1 ? 'rgba(79, 70, 229, 0.4)' : 'rgba(16, 185, 129, 0.4)';
          ctx.lineWidth = wave === 0 ? 2 : 1.5;
          const amplitude = (wave === 0 ? 20 : wave === 1 ? 12 : 8) * (micLevel / 100 + 0.2);
          
          for (let x = 0; x < width; x++) {
            const angle = (x / width) * Math.PI * 4 + phase + (wave * 2);
            const y = midY + Math.sin(angle) * amplitude;
            if (x === 0) {
              ctx.moveTo(x, y);
            } else {
              ctx.lineTo(x, y);
            }
          }
          ctx.stroke();
        }
        
        phase += 0.15;
        animFrameRef.current = requestAnimationFrame(draw);
      };
      draw();
    } else {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    }
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [isRecording, micLevel]);

  // Question Timer count down
  useEffect(() => {
    if (step === 'TEST' && currentQuestion) {
      // Reset timer for question
      setQuestionTimer(currentQuestion.maxDuration);
      
      if (timerRef.current) clearInterval(timerRef.current);
      
      timerRef.current = setInterval(() => {
        setQuestionTimer(prev => {
          if (prev <= 1) {
            // Auto skip or stop recording
            handleNextQuestion();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [step, currentQuestionIndex]);

  // Recording counter
  useEffect(() => {
    if (isRecording) {
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds(prev => prev + 1);
      }, 1000);
    } else {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    }
    return () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    };
  }, [isRecording]);

  const handlePasswordLogin = () => {
    if (passwordInput.trim() === candidate.password) {
      toast.success('Access credentials authenticated. Commencing system check.');
      setStep('CALIBRATION');
    } else {
      toast.error('Invalid access password. Please copy the password from the table.');
    }
  };

  const startRecording = () => {
    setIsRecording(true);
    setMicLevel(40);
    // Auto-populate some spoken speech simulation text after a few seconds
    setTimeout(() => {
      if (isRecording) return; // guard
    }, 2000);
  };

  const stopRecording = () => {
    setIsRecording(false);
    // Autofill simulated transcription based on question text if they didn't write anything
    if (!customTranscript.trim()) {
      const responses: Record<string, string> = {
        'Senior React Developer': `We use useMemo to memoize heavy calculations so they don't block the thread during state re-renders. useCallback is specifically used to preserve callback references between renders, which prevents child components from unneeded paint loops. I would always default to primitive dependencies.`,
        'Customer Success Specialist': `My main priority would be showing deep empathy to the customer. I will reassure them that we possess database snapshots and backup servers that can recover data. I would stay calm, escalate to engineering immediately, and keep them informed of every progress step.`,
        'HR Operations Manager': `I would arrange structured one-on-one sessions with each leader to isolate their personal blockers. Next, I would host a joint session focusing strictly on team KPIs rather than emotional friction. Finally, we would lock in daily brief alignments to restore workplace collaboration.`,
      };
      
      const defaultResp = `My recommendation for resolving this is to establish a secure fallback routine, keeping performance and team cohesion at the center. We should monitor indicators and adjust our response metrics continuously.`;
      
      const matchKey = Object.keys(responses).find(key => assessment.jobTitle.includes(key) || key.includes(assessment.jobTitle));
      const textToSet = matchKey ? responses[matchKey] : defaultResp;
      setCustomTranscript(textToSet);
      setAnswers(prev => ({
        ...prev,
        [currentQuestion.id]: textToSet
      }));
    } else {
      setAnswers(prev => ({
        ...prev,
        [currentQuestion.id]: customTranscript
      }));
    }
    toast.success('Audio answer recorded and transcribed successfully.');
  };

  const handleMCQSelect = (opt: string) => {
    setAnswers(prev => ({
      ...prev,
      [currentQuestion.id]: opt
    }));
  };

  const handleNextQuestion = () => {
    if (isRecording) {
      stopRecording();
    }
    setCustomTranscript('');
    
    if (currentQuestionIndex < questions.length - 1) {
      setCurrentQuestionIndex(prev => prev + 1);
    } else {
      setStep('INSTRUCTIONS'); // Or a final preview step before submission
    }
  };

  const handlePrevQuestion = () => {
    if (isRecording) {
      stopRecording();
    }
    setCustomTranscript('');
    if (currentQuestionIndex > 0) {
      setCurrentQuestionIndex(prev => prev - 1);
    }
  };

  const triggerEvaluationProcess = () => {
    setStep('SUBMITTING');
    setEvalStep(0);

    // Sequence of mock AI steps
    const timers = [
      setTimeout(() => setEvalStep(1), 1000), // Uploading audio
      setTimeout(() => setEvalStep(2), 2200), // AI Analysis
      setTimeout(() => setEvalStep(3), 3500), // Building scorecard
      setTimeout(() => setEvalStep(4), 4500), // Completed!
    ];

    // Grading logic based on the user's answers
    setTimeout(() => {
      // Calculate MCQ score and assemble feed
      let mcqScore = 0;
      let totalMaxMcq = 0;
      let totalQuestionsGraded = 0;
      let overallGradedSum = 0;
      
      const feedbackList: any[] = [];
      const strengthsList: string[] = [];
      const weaknessesList: string[] = [];

      questions.forEach((q, idx) => {
        const ans = answers[q.id] || '';
        const maxQScore = q.maxScore || 10;
        
        if (q.type === 'MCQ') {
          totalMaxMcq += maxQScore;
          const isCorrect = ans === q.correctOption;
          const scoreGained = isCorrect ? maxQScore : 0;
          mcqScore += scoreGained;
          overallGradedSum += scoreGained;
          totalQuestionsGraded += maxQScore;

          feedbackList.push({
            questionId: q.id,
            score: scoreGained,
            maxScore: maxQScore,
            feedback: isCorrect 
              ? `Correctly answered the MCQ option [${q.correctOption}] instantly. Outstanding knowledge accuracy.`
              : `Incorrectly selected [${ans || 'No response'}]. The correct option was [${q.correctOption}]. Recommendation: review standard guidelines.`
          });

          if (isCorrect) {
            strengthsList.push(`Excellent theoretical knowledge of subject matter (Question #${idx + 1}).`);
          } else {
            weaknessesList.push(`Needs structural review of MCQ core specifications.`);
          }
        } else {
          // Speak to answer
          totalQuestionsGraded += maxQScore;
          // evaluate answer depth
          let scoreGained = Math.floor(maxQScore * 0.75); // default base score
          let feedMessage = '';

          if (!ans.trim() || ans.length < 10) {
            scoreGained = 0;
            feedMessage = 'The candidate provided no audible or text response. Voice answer transcript was empty. Scoring zero for this metric.';
            weaknessesList.push(`Did not respond or expand details on verbal Question #${idx + 1}.`);
          } else {
            // Check keywords
            const textLower = ans.toLowerCase();
            const keywordHits: string[] = [];
            
            if (textLower.includes('memo') || textLower.includes('usememo')) keywordHits.push('memoization');
            if (textLower.includes('callback') || textLower.includes('reference')) keywordHits.push('reference safety');
            if (textLower.includes('empathy') || textLower.includes('calm')) keywordHits.push('de-escalation pacing');
            if (textLower.includes('escalate') || textLower.includes('engineer')) keywordHits.push('operational workflow');
            if (textLower.includes('conflict') || textLower.includes('session')) keywordHits.push('collaborative strategy');

            if (keywordHits.length >= 2) {
              scoreGained = Math.floor(maxQScore * 0.95);
              feedMessage = `Outstanding verbal answer! Accurately highlighted crucial concepts including ${keywordHits.join(' and ')}. Speech cadence was clear and vocabulary highly appropriate.`;
              strengthsList.push(`Highly articulate explanation of complex scenarios on Question #${idx + 1}.`);
            } else if (keywordHits.length === 1) {
              scoreGained = Math.floor(maxQScore * 0.85);
              feedMessage = `Strong vocal response, highlighting standard concepts of ${keywordHits[0]}. Recommended to enrich with slightly deeper technical metrics.`;
              strengthsList.push(`Solid foundational verbal explanation.`);
            } else {
              scoreGained = Math.floor(maxQScore * 0.65);
              feedMessage = 'Adequate vocal explanation. However, the response was too generalized and did not address key industry-standard keywords.';
              weaknessesList.push(`Verbal explanation on Question #${idx + 1} lacked specific industry-standard vocabulary.`);
            }
          }

          overallGradedSum += scoreGained;
          feedbackList.push({
            questionId: q.id,
            score: scoreGained,
            maxScore: maxQScore,
            feedback: feedMessage
          });
        }
      });

      // Calculate final weighted overall score out of 100
      let finalOverallScore = 0;
      if (totalQuestionsGraded > 0) {
        finalOverallScore = Math.min(100, Math.round((overallGradedSum / totalQuestionsGraded) * 100));
      }

      // Default lists fallback
      if (strengthsList.length === 0) {
        strengthsList.push('Professional spoken tone and highly audible recording volume.');
      }
      if (weaknessesList.length === 0) {
        weaknessesList.push('Minor vocabulary improvements suggested during fast-paced segments.');
      }

      const mockGradedReport = {
        overallScore: finalOverallScore,
        strengths: strengthsList,
        weaknesses: weaknessesList,
        answersFeedback: feedbackList
      };

      // Bubble up the answers and report
      onSubmit(answers, mockGradedReport);
      setStep('COMPLETE');

    }, 5500);
  };

  return (
    <div className="dark fixed inset-0 bg-sidebar text-sidebar-foreground z-50 overflow-y-auto flex flex-col font-sans">
      {/* Simulation Top bar — on-brand gradient */}
      <div className="bg-gradient-primary text-primary-foreground px-6 py-2 flex items-center justify-between text-xs font-semibold select-none shrink-0 shadow-[var(--shadow-glow)]">
        <div className="flex items-center gap-2">
          <span className="bg-primary-foreground/15 border border-primary-foreground/20 text-primary-foreground text-[0.6875rem] px-2 py-0.5 rounded-full uppercase tracking-wide font-semibold">Simulator active</span>
          <span>Testing End-to-End Candidate Lifecycle for: <span className="underline">{candidate.name}</span> ({assessment.jobTitle})</span>
        </div>
        <Button variant="ghost"
          onClick={onClose}
          className="bg-primary-foreground/10 hover:bg-primary-foreground/20 border border-primary-foreground/20 text-primary-foreground px-3 py-1 rounded-full text-[0.6875rem] font-semibold cursor-pointer transition"
        >
          Close Simulator & Return
        </Button>
      </div>

      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-3xl bg-card border border-border/70 text-card-foreground rounded-2xl shadow-[var(--shadow-card)] overflow-hidden flex flex-col min-h-[500px]">
          
          {/* 1. Login Step */}
          {step === 'LOGIN' && (
            <div className="p-8 md:p-12 flex-1 flex flex-col justify-center max-w-md mx-auto w-full text-center space-y-6">
              <div className="mx-auto w-12 h-12 bg-primary/10 border border-primary/30 rounded-xl flex items-center justify-center text-accent">
                <Lock className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-xl font-semibold tracking-tight">Access Verification Required</h3>
                <p className="text-muted-foreground text-xs mt-1.5">
                  Welcome to the PrimeHire evaluation sandbox. Please enter the generated password to proceed with the assessment simulation.
                </p>
              </div>

              <div className="space-y-3">
                <div className="relative">
                  <Input
                    type="text"
                    placeholder="Enter Candidate Password"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    className="w-full bg-muted/40 border border-border/60 rounded-lg px-4 py-2.5 text-center text-sm font-mono tracking-widest text-white focus:outline-hidden focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                </div>
                <div className="p-3 bg-muted/40 border border-border/60 rounded-lg flex items-center justify-between text-xs">
                  <span className="text-muted-foreground font-semibold">Autofill credentials:</span>
                  <Button variant="ghost"
                    onClick={() => setPasswordInput(candidate.password || '')}
                    className="text-accent hover:text-accent font-bold underline"
                  >
                    {candidate.password}
                  </Button>
                </div>
                
                <Button variant="ghost"
                  onClick={handlePasswordLogin}
                  className="w-full bg-gradient-primary hover:shadow-[var(--shadow-glow)] hover:-translate-y-0.5 text-primary-foreground font-bold py-2.5 px-4 rounded-lg text-xs transition cursor-pointer flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <Play className="w-3.5 h-3.5" /> Start Assessment Simulation
                </Button>
              </div>
            </div>
          )}

          {/* 2. Calibration Step */}
          {step === 'CALIBRATION' && (
            <div className="p-8 flex-1 flex flex-col justify-between space-y-8">
              <div className="space-y-2">
                <h3 className="text-lg font-bold text-white">System & Hardware Calibration</h3>
                <p className="text-xs text-muted-foreground">
                  Please calibrate your mic and camera to ensure speech-to-answer responses process with maximum transcription fidelity.
                </p>
              </div>

              {/* Simulation Widgets */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 flex-1">
                {/* Microphone Widget */}
                <div className="bg-muted/40 border border-border/60 rounded-xl p-5 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Mic className={`w-4 h-4 ${micActive ? 'text-success' : 'text-muted-foreground'}`} />
                      <span className="text-xs font-bold">Microphone Channel</span>
                    </div>
                    <Button variant="ghost"
                      onClick={() => setMicActive(!micActive)}
                      className={`text-[0.6875rem] font-bold px-2 py-1 rounded transition ${
                        micActive ? 'bg-destructive/10 text-destructive border border-destructive/30' : 'bg-success/10 text-success border border-success/30'
                      }`}
                    >
                      {micActive ? 'Mute Mic' : 'Activate Mic'}
                    </Button>
                  </div>

                  <div className="space-y-2 py-4">
                    <div className="text-[0.6875rem] text-muted-foreground font-semibold uppercase">Real-Time Decibels</div>
                    <div className="h-6 w-full bg-background rounded overflow-hidden p-1 flex items-center gap-0.5">
                      {Array.from({ length: 24 }).map((_, i) => {
                        const active = micActive && (micLevel / 100 * 24) > i;
                        return (
                          <div 
                            key={i} 
                            className={`h-full flex-1 rounded-sm transition-all duration-100 ${
                              active 
                                ? i > 18 
                                  ? 'bg-destructive' 
                                  : i > 12 
                                    ? 'bg-primary' 
                                    : 'bg-success' 
                                : 'bg-slate-800'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  <div className="text-[0.6875rem] text-muted-foreground flex items-center gap-1.5">
                    {micActive ? (
                      <span className="text-success font-semibold flex items-center gap-1"><Check className="w-3.5 h-3.5" /> Signal detected: OK</span>
                    ) : (
                      <span>Microphone inactive. Click activate above to test.</span>
                    )}
                  </div>
                </div>

                {/* Camera Widget */}
                <div className="bg-muted/40 border border-border/60 rounded-xl p-5 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Video className={`w-4 h-4 ${camActive ? 'text-accent' : 'text-muted-foreground'}`} />
                      <span className="text-xs font-bold">Camera Feed</span>
                    </div>
                    <Button variant="ghost"
                      onClick={() => setCamActive(!camActive)}
                      className={`text-[0.6875rem] font-bold px-2 py-1 rounded transition ${
                        camActive ? 'bg-slate-800 text-muted-foreground' : 'bg-primary text-primary-foreground'
                      }`}
                    >
                      {camActive ? 'Turn Off' : 'Turn On'}
                    </Button>
                  </div>

                  {/* Simulated screen */}
                  <div className="h-24 w-full rounded-lg bg-background overflow-hidden relative border border-border flex items-center justify-center my-3">
                    {camActive ? (
                      <div className="absolute inset-0 bg-gradient-to-tr from-[var(--primary-soft)]/50 via-slate-900 to-slate-900 flex items-center justify-center">
                        <div className="w-8 h-8 rounded-full border-2 border-primary border-dashed animate-spin absolute" />
                        <div className="text-center z-10">
                          <span className="text-[0.6875rem] bg-[#111827]/80 text-success px-2 py-0.5 rounded border border-success/20 font-mono">
                            LIVE FEED (MOCK)
                          </span>
                          <span className="block text-[0.6875rem] text-muted-foreground font-mono mt-1">
                            Candidate camera active
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="text-muted-foreground text-center space-y-1">
                        <MicOff className="w-5 h-5 mx-auto opacity-50" />
                        <span className="text-[0.6875rem] block">Feed Disconnected</span>
                      </div>
                    )}
                  </div>

                  <div className="text-[0.6875rem] text-muted-foreground">
                    Proctoring checks will ensure candidate presence during actual interview flow.
                  </div>
                </div>
              </div>

              {/* Action row */}
              <div className="flex justify-end gap-3 pt-4 border-t border-border">
                <Button variant="ghost"
                  onClick={() => {
                    setMicActive(true);
                    setCamActive(true);
                    setStep('TEST');
                  }}
                  className="bg-gradient-primary hover:shadow-[var(--shadow-glow)] hover:-translate-y-0.5 text-primary-foreground text-xs font-bold py-2 px-5 rounded-lg transition flex items-center gap-1 shadow-sm"
                >
                  Confirm & Proceed <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          )}

          {/* 3. Question Answering Step */}
          {step === 'TEST' && currentQuestion && (
            <div className="flex-1 flex flex-col justify-between">
              {/* Question Header Status */}
              <div className="bg-muted/40 border-b border-border/60 px-6 py-4 flex items-center justify-between text-xs">
                <div>
                  <span className="text-muted-foreground font-bold uppercase tracking-widest text-[0.6875rem] block">
                    {assessment.jobTitle}
                  </span>
                  <span className="font-semibold text-white text-sm">
                    Question {currentQuestionIndex + 1} of {questions.length}
                  </span>
                </div>

                <div className="flex items-center gap-4">
                  {/* Timer */}
                  <div className="flex items-center gap-1.5 bg-muted border border-border/60 px-3 py-1 rounded-md font-mono text-xs">
                    <Clock className={`w-3.5 h-3.5 ${questionTimer < 15 ? 'text-destructive animate-pulse' : 'text-muted-foreground'}`} />
                    <span className={questionTimer < 15 ? 'text-destructive font-bold' : 'text-white'}>
                      {Math.floor(questionTimer / 60)}:{(questionTimer % 60).toString().padStart(2, '0')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Active Question Body */}
              <div className="p-6 md:p-8 flex-1 space-y-6">
                <div className="space-y-2">
                  <div className="text-[0.6875rem] font-bold text-accent uppercase tracking-widest flex items-center gap-1">
                    <HelpCircle className="w-3 h-3" /> Question Type: {currentQuestion.type}
                  </div>
                  <h4 className="text-base font-bold text-white leading-relaxed">
                    {currentQuestion.text}
                  </h4>
                </div>

                {/* Answer Inputs container */}
                <div className="bg-muted/40 border border-border/60 rounded-xl p-5 min-h-[160px] flex flex-col justify-center">
                  
                  {/* MCQ Interface */}
                  {currentQuestion.type === 'MCQ' && currentQuestion.options && (
                    <div className="space-y-3 w-full">
                      {currentQuestion.options.map((option) => {
                        const isSelected = answers[currentQuestion.id] === option;
                        return (
                          <Button variant="ghost"
                            key={option}
                            onClick={() => handleMCQSelect(option)}
                            className={`w-full text-left p-3.5 rounded-lg text-xs font-semibold border transition flex items-center justify-between ${
                              isSelected
                                ? 'bg-[var(--primary-soft)] border-primary text-foreground'
                                : 'bg-background/40 border-border text-muted-foreground hover:bg-background/60'
                            }`}
                          >
                            <span>{option}</span>
                            <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                              isSelected ? 'border-primary bg-primary text-primary-foreground' : 'border-slate-600'
                            }`}>
                              {isSelected && <Check className="w-3 h-3" />}
                            </div>
                          </Button>
                        );
                      })}
                    </div>
                  )}

                  {/* Speak-to-Answer Interface */}
                  {currentQuestion.type === 'SPEAK_TO_ANSWER' && (
                    <div className="space-y-5 text-center w-full">
                      
                      {!isRecording && !answers[currentQuestion.id] && (
                        <div className="space-y-4">
                          <p className="text-xs text-muted-foreground max-w-md mx-auto">
                            This is a speak-to-answer evaluation round. Click start below, speak clearly into your mic, and your answer will automatically transcribe.
                          </p>
                          <Button variant="ghost"
                            onClick={startRecording}
                            className="mx-auto w-14 h-14 bg-gradient-primary hover:shadow-[var(--shadow-glow)] hover:-translate-y-0.5 text-primary-foreground rounded-full flex items-center justify-center shadow-lg transition hover:scale-105 cursor-pointer"
                          >
                            <Mic className="w-6 h-6" />
                          </Button>
                          <span className="text-[0.6875rem] text-muted-foreground block font-semibold uppercase tracking-widest">
                            Click to start recording
                          </span>
                        </div>
                      )}

                      {isRecording && (
                        <div className="space-y-4">
                          <div className="text-xs font-mono text-destructive flex items-center justify-center gap-2 animate-pulse font-bold">
                            <span className="w-2.5 h-2.5 bg-destructive rounded-full"></span>
                            RECORDING IN PROGRESS ({recordingSeconds}s)
                          </div>
                          
                          {/* Animated wave visualizer canvas */}
                          <canvas 
                            ref={canvasRef} 
                            width={320} 
                            height={60} 
                            className="mx-auto bg-background/40 rounded-lg border border-border"
                          />

                          <Button variant="ghost"
                            onClick={stopRecording}
                            className="mx-auto px-6 py-2 bg-destructive hover:bg-destructive text-destructive-foreground text-xs font-bold rounded-lg shadow-md transition cursor-pointer"
                          >
                            Finish & Transcribe Answer
                          </Button>
                        </div>
                      )}

                      {/* Recorded response transcript review */}
                      {!isRecording && answers[currentQuestion.id] && (
                        <div className="text-left space-y-3">
                          <div className="flex items-center justify-between text-[0.6875rem]">
                            <span className="text-muted-foreground font-bold uppercase tracking-wider">Voice Transcript Preview (Editable)</span>
                            <Button variant="ghost"
                              onClick={() => {
                                setAnswers(prev => {
                                  const updated = { ...prev };
                                  delete updated[currentQuestion.id];
                                  return updated;
                                });
                                setCustomTranscript('');
                              }}
                              className="text-destructive hover:text-destructive font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" /> Re-record Audio
                            </Button>
                          </div>
                          <Textarea
                            value={answers[currentQuestion.id]}
                            onChange={(e) => {
                              const text = e.target.value;
                              setAnswers(prev => ({ ...prev, [currentQuestion.id]: text }));
                              setCustomTranscript(text);
                            }}
                            className="w-full bg-background/60 border border-border rounded-lg p-3 text-xs text-slate-200 focus:outline-hidden focus:border-primary"
                            rows={4}
                            placeholder="Type or speak response details..."
                          />
                          <p className="text-[0.6875rem] text-muted-foreground italic">
                            Tip: Feel free to edit the generated speech transcript above to simulate different answer depths.
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                </div>
              </div>

              {/* Question Navigation Footer */}
              <div className="bg-card/60 border-t border-border px-6 py-4 flex items-center justify-between">
                <Button variant="ghost"
                  onClick={handlePrevQuestion}
                  disabled={currentQuestionIndex === 0}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-muted-foreground disabled:opacity-30 disabled:hover:bg-slate-800 rounded-lg text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Previous Question
                </Button>

                <div className="text-xs text-muted-foreground font-mono">
                  {Object.keys(answers).length} of {questions.length} Answered
                </div>

                <Button variant="ghost"
                  onClick={handleNextQuestion}
                  className="px-4 py-2 bg-gradient-primary hover:shadow-[var(--shadow-glow)] hover:-translate-y-0.5 text-primary-foreground rounded-lg text-xs font-bold transition flex items-center gap-1 cursor-pointer shadow-sm"
                >
                  {currentQuestionIndex === questions.length - 1 ? 'Review Submission' : 'Next Question'} <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          )}

          {/* 4. Instructions/Review Step before Final Submit */}
          {step === 'INSTRUCTIONS' && (
            <div className="p-8 flex-1 flex flex-col justify-between space-y-6">
              <div className="space-y-2">
                <h3 className="text-lg font-bold text-white">Review Assessment Responses</h3>
                <p className="text-xs text-muted-foreground">
                  Please review the status of each question prior to submitting your assessment profile for AI analysis.
                </p>
              </div>

              {/* List of answers */}
              <div className="space-y-2.5 max-h-[220px] overflow-y-auto pr-1">
                {questions.map((q, idx) => {
                  const isAnswered = answers[q.id] !== undefined && answers[q.id] !== '';
                  return (
                    <div key={q.id} className="p-3.5 bg-muted/40 border border-border/60 rounded-lg flex items-center justify-between text-xs">
                      <div className="space-y-0.5 max-w-[80%]">
                        <span className="text-[0.6875rem] text-muted-foreground font-bold uppercase tracking-wider block">Question #{idx + 1} ({q.type})</span>
                        <p className="font-semibold text-slate-200 truncate">{q.text}</p>
                      </div>

                      {isAnswered ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[0.6875rem] font-bold bg-success/10 text-success border border-success/20 flex items-center gap-1">
                          <Check className="w-3 h-3" /> Answered
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[0.6875rem] font-bold bg-primary/10 text-accent border border-primary/20 flex items-center gap-1">
                          <HelpCircle className="w-3 h-3" /> Skipped
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Action row */}
              <div className="flex justify-between items-center pt-4 border-t border-border">
                <Button variant="ghost"
                  onClick={() => {
                    setCurrentQuestionIndex(0);
                    setStep('TEST');
                  }}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-muted-foreground rounded-lg text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Go Back to Test
                </Button>

                <Button variant="ghost"
                  onClick={triggerEvaluationProcess}
                  className="px-6 py-2 bg-success hover:bg-success text-success-foreground rounded-lg text-xs font-bold transition flex items-center gap-1 cursor-pointer shadow-lg animate-pulse"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Submit Assessment for AI Grading
                </Button>
              </div>
            </div>
          )}

          {/* 5. Submitting Loader with Real-time Grading Animation */}
          {step === 'SUBMITTING' && (
            <div className="p-8 md:p-12 flex-1 flex flex-col justify-center text-center space-y-6">
              <div className="mx-auto">
                <Loader2 className="w-12 h-12 text-accent animate-spin" />
              </div>
              
              <div className="space-y-1">
                <h4 className="text-lg font-bold text-white">Processing Assessment Submission</h4>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  Our simulated AI proctor and grading system is analyzing candidate inputs. Please remain on this screen.
                </p>
              </div>

              {/* Real-time steps indicator */}
              <div className="max-w-xs mx-auto w-full space-y-2.5 text-left pt-2">
                <div className="flex items-center gap-2 text-xs">
                  <div className={`w-4 h-4 rounded-full flex items-center justify-center text-[0.6875rem] ${
                    evalStep > 0 ? 'bg-success text-foreground font-bold' : 'bg-slate-800 border border-border text-muted-foreground'
                  }`}>
                    {evalStep > 0 ? '✓' : '1'}
                  </div>
                  <span className={evalStep > 0 ? 'text-success font-semibold' : 'text-muted-foreground'}>
                    Uploading verbal waveforms...
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <div className={`w-4 h-4 rounded-full flex items-center justify-center text-[0.6875rem] ${
                    evalStep > 1 ? 'bg-success text-foreground font-bold' : 'bg-slate-800 border border-border text-muted-foreground'
                  }`}>
                    {evalStep > 1 ? '✓' : '2'}
                  </div>
                  <span className={evalStep > 1 ? 'text-success font-semibold' : 'text-muted-foreground'}>
                    AI parsing answer contextual keywords...
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <div className={`w-4 h-4 rounded-full flex items-center justify-center text-[0.6875rem] ${
                    evalStep > 2 ? 'bg-success text-foreground font-bold' : 'bg-slate-800 border border-border text-muted-foreground'
                  }`}>
                    {evalStep > 2 ? '✓' : '3'}
                  </div>
                  <span className={evalStep > 2 ? 'text-success font-semibold' : 'text-muted-foreground'}>
                    Generating Strength & Weakness report...
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <div className={`w-4 h-4 rounded-full flex items-center justify-center text-[0.6875rem] ${
                    evalStep > 3 ? 'bg-success text-foreground font-bold' : 'bg-slate-800 border border-border text-muted-foreground'
                  }`}>
                    {evalStep > 3 ? '✓' : '4'}
                  </div>
                  <span className={evalStep > 3 ? 'text-success font-semibold' : 'text-muted-foreground'}>
                    Finalizing overall candidate scorecard...
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* 6. Complete Screen */}
          {step === 'COMPLETE' && (
            <div className="p-8 md:p-12 flex-1 flex flex-col justify-center text-center space-y-6">
              <div className="mx-auto w-14 h-14 bg-success/10 border border-success/30 rounded-full flex items-center justify-center text-success animate-bounce">
                <CheckCircle className="w-8 h-8" />
              </div>
              
              <div>
                <h4 className="text-xl font-semibold tracking-tight">Assessment Simulation Complete!</h4>
                <p className="text-xs text-muted-foreground mt-1.5 max-w-sm mx-auto">
                  Excellent! You have successfully completed the test flow for <span className="font-bold text-white">{candidate.name}</span>. The evaluation has compiled instantly.
                </p>
              </div>

              <div className="p-4 bg-card/60 border border-border rounded-xl max-w-md mx-auto w-full text-left space-y-2">
                <div className="text-xs text-muted-foreground font-bold uppercase tracking-wider text-center border-b border-border pb-2">
                  Simulation Metadata Log
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Evaluation Mode:</span>
                  <span className="font-semibold text-accent font-mono">AI Sandbox Engine</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Questions Answered:</span>
                  <span className="font-semibold text-slate-200">{Object.keys(answers).length} / {questions.length}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Status Output:</span>
                  <span className="font-bold text-success">GENERATED</span>
                </div>
              </div>

              <div className="pt-2">
                <Button variant="ghost"
                  onClick={onClose}
                  className="bg-primary hover:bg-primary text-primary-foreground font-bold py-2.5 px-6 rounded-lg text-xs transition cursor-pointer flex items-center gap-1.5 mx-auto shadow-md"
                >
                  Return to Recruiter Dashboard & View Report <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
