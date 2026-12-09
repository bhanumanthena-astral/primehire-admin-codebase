import {useEffect, useState, type FormEvent} from 'react';
import {Link, useLocation, useNavigate} from 'react-router-dom';
import {PasswordInput} from '../components/PasswordInput';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {apiErrorMessage} from '../lib/requestFeedback';

export default function PasswordRecoveryPage({reset = false}: {reset?: boolean}) {
  const location = useLocation();
  const navigate = useNavigate();
  const {email = '', companyId = ''} = (location.state ?? {}) as {email?: string; companyId?: string};
  const [token] = useState(() => reset ? new URLSearchParams(location.hash.slice(1)).get('token') : null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (reset && location.hash) navigate('/reset-password', {replace: true});
  }, [reset, location.hash, navigate]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');

    const form = new FormData(event.currentTarget);
    const newPassword = form.get('newPassword');
    if (reset && newPassword !== form.get('confirmPassword')) {
      setError('Passwords do not match.');
      return;
    }

    const orgId = String(form.get('companyId') ?? '').trim();
    const payload = reset ? {token, newPassword} : {email: String(form.get('email')).trim(), orgId: orgId || undefined};
    setBusy(true);
    try {
      const endpoint = reset ? 'reset-password' : 'reset-password-request';
      const response = await fetch(`/api/auth/${endpoint}`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        setError(await apiErrorMessage(response));
        return;
      }
      setDone(true);
    } catch {
      setError('We could not connect. Please check your internet and try again.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="flex min-h-dvh items-center justify-center bg-background p-6">
    <section aria-labelledby="password-recovery-heading" className="w-full max-w-md space-y-5 rounded-2xl border border-border bg-card p-7 shadow-sm sm:p-9">
      <h1 id="password-recovery-heading" className="text-2xl font-semibold tracking-tight">
        {done ? (reset ? 'Password updated' : 'Check your email') : (reset ? 'Choose a new password' : 'Forgot password?')}
      </h1>
      {done ? <p role="status" className="text-sm text-muted-foreground">
        {reset ? 'Sign in with your new password.' : 'If there is an account for this email, we will send you a link to reset your password. The link works for 30 minutes.'}
      </p> : reset && !token ? <p role="alert" className="text-sm text-destructive">This reset link is not valid. Please ask for a new one.</p> :
        <form onSubmit={submit} className="space-y-5">
          {reset ? <>
            <div className="space-y-2">
              <label htmlFor="reset-new-password" className="block text-sm font-medium">New password</label>
              <PasswordInput id="reset-new-password" name="newPassword" autoComplete="new-password" required minLength={12} maxLength={128} aria-describedby="password-policy" aria-label="New password" className="ehr-input p-3" />
              <p id="password-policy" className="text-sm text-muted-foreground">Use at least 12 characters and avoid common passwords.</p>
            </div>
            <div className="space-y-2">
              <label htmlFor="reset-confirm-password" className="block text-sm font-medium">Confirm password</label>
              <PasswordInput id="reset-confirm-password" name="confirmPassword" autoComplete="new-password" required maxLength={128} aria-label="Confirm password" className="ehr-input p-3" />
            </div>
          </> : <>
            <div className="space-y-2">
              <label htmlFor="recovery-email" className="block text-sm font-medium">Work email</label>
              <Input id="recovery-email" type="email" name="email" autoComplete="email" required maxLength={254} defaultValue={email.includes('@') ? email.trim() : ''} />
            </div>
            <div className="space-y-2">
              <label htmlFor="recovery-company" className="block text-sm font-medium">Company ID (optional)</label>
              <Input id="recovery-company" name="companyId" maxLength={128} defaultValue={companyId} aria-describedby="recovery-company-help" />
              <p id="recovery-company-help" className="text-sm text-muted-foreground">If you use this email for more than one company, enter your Company ID.</p>
            </div>
          </>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy}>
            {reset ? (busy ? 'Updating…' : 'Update password') : (busy ? 'Sending…' : 'Send reset link')}
          </Button>
        </form>}
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-primary">
        <Link to="/login" className="underline-offset-4 hover:underline">{done && reset ? 'Go to sign in' : 'Back to sign in'}</Link>
        {reset && !done && <Link to="/forgot-password" className="underline-offset-4 hover:underline">Request a new link</Link>}
      </div>
    </section>
  </main>;
}
