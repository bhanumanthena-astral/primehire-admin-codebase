import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {useAuth} from '../../lib/authContext';
import {authFetch} from '../../lib/authFetch';

/** Uses the existing self-service MFA endpoints; secrets remain in component memory. */
export function GoogleMfaSetup(){
  const {user,refreshUser,impersonatingUser}=useAuth();
  const [secret,setSecret]=useState(''),[code,setCode]=useState(''),[recovery,setRecovery]=useState<string[]>([]);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [enabledHere,setEnabledHere]=useState(false);
  if(!user||!['super_admin','admin'].includes(user.role))return null;
  async function request(path:string,body?:unknown){
    const response=await authFetch(`/api/auth/mfa/${path}`,{method:'POST',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
    const result=await response.json();if(!response.ok)throw new Error(result.detail||'We could not set up two-step verification');return result;
  }
  async function begin(){setBusy(true);setError('');try{setSecret((await request('enroll')).secret);}catch(cause){setError(cause instanceof Error?cause.message:'Setup failed');}finally{setBusy(false);}}
  async function confirm(){setBusy(true);setError('');try{
    const result=await request('confirm',{secret,code});setRecovery(result.recoveryCodes);setEnabledHere(true);setSecret('');setCode('');
  }catch(cause){setError(cause instanceof Error?cause.message:'Verification failed');}finally{setBusy(false);}}
  return <section className="mt-5 space-y-3 border-t border-border pt-4 text-sm">
    <h3 className="font-medium">Two-factor authentication</h3>
    {recovery.length?<>
      <p>Two-step verification is on. Save these backup codes somewhere safe before closing. Each code can be used once.</p>
      <div aria-label="Recovery codes" className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-3 font-mono text-xs">{recovery.map(value=><code key={value}>{value}</code>)}</div>
      <Button variant="outline" disabled={busy} onClick={()=>{setBusy(true);void refreshUser().finally(()=>{setRecovery([]);setBusy(false);});}}>I have saved my backup codes</Button>
    </>:user.mfaEnabled||enabledHere?<p className="text-muted-foreground">Turned on. Signing in with Google will also ask for your verification code.</p>:<>
      <p className="text-xs text-muted-foreground">Administrators need two-step verification to sign in with Google. Set it up here while you are signed in.</p>
      {!secret?<Button variant="outline" disabled={busy||!!impersonatingUser} onClick={()=>void begin()}>{busy?'Preparing…':'Set up two-step verification'}</Button>:<>
        <p className="text-xs">In your authenticator app, add a new account using this setup key. Keep the key private.</p>
        <Input aria-label="Setup key" readOnly value={secret} className="font-mono"/>
        <Input aria-label="Verification code" value={code} onChange={event=>setCode(event.target.value)} autoComplete="one-time-code" inputMode="numeric" placeholder="6-digit code" maxLength={6}/>
        <Button disabled={busy||code.length!==6} onClick={()=>void confirm()}>{busy?'Verifying…':'Verify and turn on'}</Button>
      </>}
    </>}
    {error&&<p role="alert" className="text-destructive">{error}</p>}
  </section>;
}
