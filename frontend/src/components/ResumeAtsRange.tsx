import {useEffect, useState} from 'react';
import {ElasticRangeSlider} from './ElasticRangeSlider';
import {Input} from '@/components/ui/input';
import {SlidersHorizontal, Loader2} from 'lucide-react';
import {IntakeBatch, intakeMutate} from '../lib/resumeIntakeApi';
import {PAButton} from './ui/primitives';

export function ResumeAtsRange({batch, onSaved}: {batch: IntakeBatch; onSaved: () => void}) {
  const [values, setValues] = useState([batch.atsRange?.minimum ?? 60, batch.atsRange?.maximum ?? 100]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    setValues([batch.atsRange?.minimum ?? 60, batch.atsRange?.maximum ?? 100]);
    setError('');
  }, [batch.batchId, batch.atsRangeRevision]);
  const changed = !batch.atsRange || values[0] !== batch.atsRange.minimum || values[1] !== batch.atsRange.maximum;
  const allowed = batch.canSetAtsRange === true;
  async function save() {
    setBusy(true); setError('');
    try {
      await intakeMutate(`/batches/${batch.batchId}/ats-range`, {minimum: values[0], maximum: values[1], expectedRevision: batch.atsRangeRevision ?? 0}, 'PUT');
      onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : 'We could not save the score range. Please try again.'); }
    finally { setBusy(false); }
  }
  return <section aria-label="Match score range" className="m-5 rounded-2xl border border-primary/30 bg-primary/5 p-5 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-4"><div>
      <h3 className="flex items-center gap-2 text-base font-bold"><SlidersHorizontal size={18} className="text-primary"/>{batch.atsRange ? 'Match score range for this upload' : 'Choose your ATS range'}</h3>
      <p className="mt-2 max-w-2xl text-xs leading-relaxed text-muted-foreground">Choose the lowest and highest match scores you want to accept before candidate profiles are created. Both numbers are included. You can use any score from 0 to 100.</p>
    </div><output aria-live="polite" className="rounded-xl border border-primary/30 bg-card px-4 py-2 text-xl font-bold tabular-nums">{values[0]}–{values[1]}<span className="ml-1 text-sm text-muted-foreground">%</span></output></div>
    <ElasticRangeSlider value={values} disabled={busy || !allowed} onChange={setValues} label="ATS score"/>
    <div className="flex flex-wrap items-end gap-3">
      <label className="flex flex-col gap-1.5 text-xs font-semibold">Minimum (%)<Input aria-label="Minimum match score (%)" type="number" min={0} max={values[1]} step={1} value={values[0]} disabled={busy || !allowed} className="w-28 bg-card" onChange={e => {if(e.target.value !== '')setValues([Math.max(0,Math.min(values[1],Math.round(Number(e.target.value)))), values[1]]);}}/></label>
      <label className="flex flex-col gap-1.5 text-xs font-semibold">Maximum (%)<Input aria-label="Maximum match score (%)" type="number" min={values[0]} max={100} step={1} value={values[1]} disabled={busy || !allowed} className="w-28 bg-card" onChange={e => {if(e.target.value !== '')setValues([values[0],Math.min(100,Math.max(values[0],Math.round(Number(e.target.value))))]);}}/></label>
      {allowed && <PAButton disabled={busy || !changed || batch.bulkApprovalRunning} onClick={() => void save()}>{busy && <Loader2 size={14} className="animate-spin"/>}{batch.atsRange ? 'Apply ATS range' : 'Save range and score resumes'}</PAButton>}
    </div>
    {error && <p role="alert" className="mt-3 text-xs text-destructive">{error}</p>}
    {!allowed && <p className="mt-3 text-xs text-muted-foreground">Only the person who uploaded these resumes, or an administrator, can set the score range.</p>}
    <p role="status" className="mt-4 text-xs leading-relaxed text-muted-foreground">{batch.atsRange ? `Saved range: ${batch.atsRange.minimum}–${batch.atsRange.maximum}%. ${batch.atsStats?.within ?? 0} matching · ${batch.atsStats?.below ?? 0} below · ${batch.atsStats?.above ?? 0} above · ${batch.atsStats?.pending ?? 0} awaiting a current score.` : 'Save a range to start scoring. Candidate profiles are only created after you confirm.'}</p>
    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Resumes outside the range stay in the list below. You can change the range at any time. Profiles already created are kept.</p>
  </section>;
}
