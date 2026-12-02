import {HiringTemplateSettings} from './HiringTemplateSettings';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Textarea} from '@/components/ui/textarea';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { MailTemplate } from '../types';
import { Mail, Plus, Edit2, Save, Eye, Sparkles, CheckCheck, Clock3, FilePenLine, CheckCircle2 } from 'lucide-react';
import { toast } from '@/components/ui/toast';
import { SectionHeader, Panel, PanelTitle, Pill, PAButton, IconSquare, EmptyNote } from './ui/primitives';
import { cn } from '@/lib/utils';

interface MailTemplatesProps {
  templates: MailTemplate[];
  onDeleteTemplate: (id: string) => void;
  onSaveTemplate: (template: MailTemplate) => void;
}

const TYPE_META: Record<string, { label: string; tone: 'info' | 'warning' | 'success'; icon: typeof Mail }> = {
  STANDARD_INVITATION: { label: 'Invitation', tone: 'info', icon: Mail },
  REMINDER: { label: 'Reminder', tone: 'warning', icon: Clock3 },
  CUSTOM: { label: 'Custom', tone: 'success', icon: FilePenLine },
};

export default function MailTemplates({ templates, onSaveTemplate, onDeleteTemplate }: MailTemplatesProps) {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(templates[0]?.id || '');
  const [isEditing, setIsEditing] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [copiedVar, setCopiedVar] = useState<string | null>(null);

  const [editSubject, setEditSubject] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editName, setEditName] = useState('');

  const sampleData: Record<string, string> = {
    '{{candidate_name}}': 'Leonard Hofstadter',
    '{{link}}': 'https://example.com/interview/sample',
    '{{password}}': 'SAMPLE-A9F8',
    '{{start_time}}': '7/1/2026, 9:00:00 AM',
    '{{end_time}}': '7/1/2026, 12:00:00 PM',
    '{{round_type}}': 'TECHNICAL',
    '{{job_title}}': 'Principal Software Engineer',
    '{{company}}': 'Example Company',
  };

  const variables = Object.keys(sampleData);
  const selectedTemplate = templates.find(t => t.id === selectedTemplateId);

  const startEdit = () => {
    if (!selectedTemplate) return;
    setEditName(selectedTemplate.name);
    setEditSubject(selectedTemplate.subject);
    setEditBody(selectedTemplate.body);
    setIsEditing(true);
    setIsCreating(false);
  };

  const startCreate = () => {
    setEditName('New Custom Template');
    setEditSubject('Subject: Assessment Invitation');
    setEditBody(`Hi {{candidate_name}},\n\nWrite your custom message here.\n\nAccess parameters:\nLink: {{link}}\nPassword: {{password}}`);
    setIsEditing(true);
    setIsCreating(true);
  };

  const insertVariable = (v: string) => {
    setEditBody(prev => prev + ' ' + v);
    setCopiedVar(v);
    setTimeout(() => setCopiedVar(null), 1500);
    toast.info(`Inserted: ${v}`);
  };

  const handleSave = () => {
    if (!editName.trim() || !editSubject.trim() || !editBody.trim()) {
      toast.error('All fields (Name, Subject, Body) are mandatory.');
      return;
    }
    const updated: MailTemplate = {
      id: isCreating ? 'tpl-custom-' + Math.random().toString(36).substring(2, 7) : selectedTemplateId,
      name: editName,
      type: isCreating ? 'CUSTOM' : (selectedTemplate?.type || 'CUSTOM'),
      subject: editSubject,
      body: editBody,
    };
    onSaveTemplate(updated);
    setIsEditing(false);
    setIsCreating(false);
    setSelectedTemplateId(updated.id);
    toast.success('Template saved successfully!');
  };

  const getPreview = (subj: string, bdy: string) => {
    let s = subj; let b = bdy;
    Object.entries(sampleData).forEach(([k, v]) => { s = s.replaceAll(k, v); b = b.replaceAll(k, v); });
    return { subject: s, body: b };
  };

  const preview = getPreview(
    isEditing ? editSubject : selectedTemplate?.subject || '',
    isEditing ? editBody : selectedTemplate?.body || '',
  );

  return (
    <div className="space-y-6 text-foreground font-sans">
      <HiringTemplateSettings/>
      <SectionHeader
        eyebrow="Communication templates"
        title="Mail Templates & Customizer"
        subtitle="Standardize candidate outreach, construct reminder sequences, and preview live simulations."
        icon={<Mail className="w-5 h-5" />}
        action={
          !isEditing ? (
            <PAButton onClick={startCreate} className="shrink-0">
              <Plus className="w-4 h-4" /> Custom Template
            </PAButton>
          ) : undefined
        }
      />

      <div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(240px,300px)_minmax(0,1fr)]">
        {/* Template list — selectable cards */}
        <div className="min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-semibold">Available templates</h3><span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">{templates.length}</span></div>
          <div className="space-y-3" role="group" aria-label="Templates">
            {templates.map((tpl) => {
              const isSelected = tpl.id === selectedTemplateId;
              const meta = TYPE_META[tpl.type] || TYPE_META.CUSTOM;
              const TypeIcon = meta.icon;
              return (
                <Button variant="ghost"
                  key={tpl.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => { setSelectedTemplateId(tpl.id); setIsEditing(false); setIsCreating(false); }}
                  className={cn(
                    'h-auto min-h-24 w-full min-w-0 justify-start whitespace-normal rounded-xl border p-4 text-left transition-colors flex items-start gap-3 cursor-pointer focus-visible:ring-2 focus-visible:ring-ring/40',
                    isSelected
                      ? 'border-primary bg-primary/5 shadow-sm hover:bg-primary/10'
                      : 'border-border bg-background shadow-none hover:border-primary/40 hover:bg-muted/50'
                  )}
                >
                  <div className={cn(
                    'w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-sm border',
                    isSelected ? 'bg-primary text-primary-foreground border-transparent' : 'bg-muted text-muted-foreground border-border'
                  )}>
                    <TypeIcon aria-hidden="true" className="h-5 w-5"/>
                  </div>
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="break-words text-sm font-semibold leading-5 text-foreground [overflow-wrap:anywhere]">
                      {tpl.name}
                    </div>
                    <div className="flex">
                      <Pill tone={meta.tone}><span className="text-[0.6875rem] font-medium">{meta.label}</span></Pill>
                    </div>
                  </div>
                  {isSelected && <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary"/>}
                </Button>
              );
            })}
          </div>
        </div>

        {/* Editor + Preview */}
        <div className="min-w-0">
          {selectedTemplate || isCreating ? (
            <div className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-2">
              {/* Editor */}
              <Panel className="min-w-0 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-border/60">
                  <span className="eyebrow">
                    {isEditing ? 'Editing Template' : 'Template Details'}
                  </span>
                  {!isEditing ? (
                    <div className="flex gap-2"><Button variant="ghost" onClick={() => {
                      if (!window.confirm('Delete this email template?')) return;
                      onDeleteTemplate(selectedTemplateId);
                      setSelectedTemplateId(templates.find(t => t.id !== selectedTemplateId)?.id || '');
                    }}>Delete</Button><Button variant="ghost"
                      onClick={startEdit}
                      className="text-xs font-semibold inline-flex items-center gap-1 text-accent hover:opacity-80 cursor-pointer transition"
                    >
                      <Edit2 className="w-3.5 h-3.5" /> Edit
                    </Button></div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <PAButton onClick={handleSave} className="!px-3 !py-1.5">
                        <Save className="w-3.5 h-3.5" /> Save
                      </PAButton>
                      <PAButton variant="secondary" onClick={() => { setIsEditing(false); setIsCreating(false); }} className="!px-3 !py-1.5">
                        Cancel
                      </PAButton>
                    </div>
                  )}
                </div>

                {isEditing ? (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="eyebrow block">Template Name</label>
                      <Input
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="e.g. Follow-up Invitation"
                        className="w-full text-sm font-semibold px-4 py-2 rounded-full border border-border/70 bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-ring/40 shadow-[var(--shadow-card)]"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="eyebrow block">Email Subject</label>
                      <Input
                        value={editSubject}
                        onChange={(e) => setEditSubject(e.target.value)}
                        placeholder="Subject Line"
                        className="w-full text-sm font-semibold px-4 py-2 rounded-full border border-border/70 bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-ring/40 shadow-[var(--shadow-card)]"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex justify-between items-center">
                        <label className="eyebrow block">Email Body</label>
                        <span className="text-[0.6875rem] uppercase tracking-wide text-muted-foreground">Plain text</span>
                      </div>
                      <Textarea
                        value={editBody}
                        onChange={(e) => setEditBody(e.target.value)}
                        rows={10}
                        className="w-full text-xs font-mono px-4 py-3 rounded-2xl border border-border/70 bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-ring/40 resize-none leading-relaxed shadow-[var(--shadow-card)]"
                      />
                    </div>
                    <div className="space-y-2 pt-3 border-t border-border/60">
                      <span className="eyebrow inline-flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5" /> Variable Tokens
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {variables.map((v) => (
                          <Button variant="ghost" key={v} onClick={() => insertVariable(v)} className="cursor-pointer transition-opacity hover:opacity-80">
                            <Pill tone="info"><span className="font-mono text-[0.6875rem]">{copiedVar === v ? `✓ ${v}` : v}</span></Pill>
                          </Button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <span className="eyebrow block">Template Name</span>
                      <div className="text-sm font-semibold text-foreground">{selectedTemplate?.name}</div>
                    </div>
                    <div className="space-y-1">
                      <span className="eyebrow block">Email Subject</span>
                      <div className="text-sm font-medium px-4 py-2.5 rounded-2xl bg-muted/40 border border-border/60 text-foreground">
                        {selectedTemplate?.subject}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <span className="eyebrow block">Raw Body Structure</span>
                      <pre className="text-xs font-mono px-4 py-3 rounded-2xl bg-muted/40 border border-border/60 text-foreground overflow-auto whitespace-pre-wrap leading-relaxed">
                        {selectedTemplate?.body}
                      </pre>
                    </div>
                  </div>
                )}
              </Panel>

              {/* Live preview — solid inner card (never nested glass) */}
              <Panel className="flex flex-col gap-4">
                <div className="flex items-center gap-2 pb-3 border-b border-border/60">
                  <Eye className="w-4 h-4 text-accent" />
                  <span className="eyebrow">Simulated Mail Client</span>
                  <span className="ml-auto"><Pill tone="success"><span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" /> Live Preview</Pill></span>
                </div>
                <div className="flex-1 rounded-2xl border border-border/60 bg-card flex flex-col min-h-[280px] overflow-hidden">
                  <div className="px-4 py-3 space-y-1.5 border-b border-border/60 bg-muted/40">
                    <div className="text-xs flex gap-2">
                      <span className="font-semibold w-14 text-accent shrink-0">From:</span>
                      <span className="text-muted-foreground">Recruitment team (sample sender)</span>
                    </div>
                    <div className="text-xs flex gap-2">
                      <span className="font-semibold w-14 text-accent shrink-0">To:</span>
                      <span className="text-muted-foreground">{sampleData['{{candidate_name}}']} &lt;l.hofstadter@caltech.edu&gt;</span>
                    </div>
                    <div className="text-xs flex gap-2 mt-1">
                      <span className="font-semibold w-14 text-accent shrink-0">Subject:</span>
                      <span className="font-semibold text-foreground">{preview.subject || '(Empty Subject)'}</span>
                    </div>
                  </div>
                  <div className="flex-1 p-4 overflow-auto whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                    {preview.body || '(Empty Body)'}
                  </div>
                </div>
                <p className="text-[0.6875rem] text-muted-foreground italic">
                  * Dynamic variables like <strong className="text-accent">{'{{candidate_name}}'}</strong> and <strong className="text-accent">{'{{link}}'}</strong> parse automatically.
                </p>
              </Panel>
            </div>
          ) : (
            <Panel><EmptyNote>No template selected. Click a template from the list on the left.</EmptyNote></Panel>
          )}
        </div>
      </div>
    </div>
  );
}
