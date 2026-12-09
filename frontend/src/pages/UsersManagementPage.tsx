import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {AppSelect} from '@/src/components/ui/AppSelect';
import {Textarea} from '@/components/ui/textarea';
import {Modal} from '../components/ui/Modal';
import {CompanySettingsDialog} from '../components/CompanySettingsDialog';
import {JobAccessEditor} from '../components/JobAccessControls';
import {JobAccess,defaultJobAccess,isJobAdmin} from '../lib/jobAccess';
import React, { useState, useEffect } from 'react';
import { useAuth } from '../lib/authContext';
import { authFetch } from '../lib/authFetch';
import { teamInvitationUrl } from '../lib/teamInvitation';
import {StaticTeamAvatar,avatarRole,teamRoleLabel} from '../components/StaticTeamAvatar';
import {LoadingState} from '../components/ui/LoadingState';
import { User, Role } from '../lib/authTypes';
import {
  Users,
  UserPlus,
  Shield,
  Eye,
  Trash2,
  CheckCircle,
  XCircle,
  Copy,
  Check,
  AlertCircle,
  Loader2,
  RefreshCw,
} from 'lucide-react';

type CompanyDirectory = {
  companies: {orgId:string; name:string; members:(User & {permissionRequests?:string[]})[]}[];
  catalog:string[]; granted:string[]; pending:string[];
};
const permissionLabel = (key:string) => key === 'whatsapp.campaign' ? 'WhatsApp campaigns' : key.replace(/[._]/g,' ');

export const UsersManagementPage: React.FC<{ onViewAs?: () => void }> = ({ onViewAs }) => {
  const { user: currentUser, viewAs } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [settingsCompany,setSettingsCompany] = useState<{orgId:string;name:string}|null>(null);
  const [directory,setDirectory] = useState<CompanyDirectory|null>(null);
  const [companyName,setCompanyName] = useState('');
  const [inviteOrg,setInviteOrg] = useState('');
  const [permissions,setPermissions] = useState<string[]>([]);
  const [requested,setRequested] = useState('');
  const [saving,setSaving] = useState(false);
  async function loadDirectory() {
    const res = await authFetch('/api/companies');
    if (!res.ok) throw new Error(res.status===404 ? 'Company details are not available right now. Please try again later or contact support.' : 'We could not load companies and permissions. Please try again.');

    setDirectory(await res.json());
  }
  async function changeCompany(path:string, method:string, body?:unknown) {
    setSaving(true);
    setError(null);
    try {
      const res = await authFetch(path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      if (!res.ok) throw new Error((await res.json()).detail || 'We could not save your change. Please try again.');
      await loadDirectory();
      setRequested('');
      setCompanyName('');
    } catch (err) { setError(err instanceof Error ? err.message : 'We could not save your change. Please try again.'); }
    finally { setSaving(false); }
  }

  // Invite modal state
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('hr');
  const [inviteAccess,setInviteAccess]=useState<JobAccess[]>(['view','upload']);
  const [accessUser,setAccessUser]=useState<User|null>(null);
  const [userAccess,setUserAccess]=useState<JobAccess[]>([]);
  const [accessSaving,setAccessSaving]=useState(false);
  const [accessError,setAccessError]=useState('');
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  function openInvite(orgId = currentUser?.orgId || '') {
    setShowInviteModal(true);
    setInviteUrl(null);
    setInviteEmail('');
    setInviteName('');
    setInviteOrg(orgId);setPermissions([]);
    setInviteRole('hr');setInviteAccess(['view','upload']);
  }

  // View-as modal state
  const [targetUser, setTargetUser] = useState<User | null>(null);
  const [viewAsReason, setViewAsReason] = useState('');
  const [viewAsLoading, setViewAsLoading] = useState(false);

  const fetchUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/users');
      if (res.status === 403 && currentUser?.role === 'admin') {setUsers([]); return;}
      if (!res.ok) {
        throw new Error('We could not load the team. Please try again.');
      }
      const data = await res.json();
      setUsers(data);
    } catch (err: any) {
      setError(err.message || 'We could not load the team. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
    void loadDirectory().catch(err=>setError(err.message));
  }, [currentUser?.userId]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: inviteEmail,
          name: inviteName,
          role: inviteRole,
          jobAccess: inviteAccess,
          ...(inviteOrg && currentUser?.role === 'super_admin' ? {orgId:inviteOrg} : {}),
          ...(inviteRole === 'admin' ? {adminPermissions:permissions} : {}),
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({ detail: 'We could not send the invitation. Please try again.' }));
        throw new Error(errData.detail || 'We could not send the invitation. Please try again.');
      }

      const data = await res.json();
      const fullInviteUrl = teamInvitationUrl(data.inviteUrl);
      setInviteUrl(fullInviteUrl);
      void loadDirectory().catch(err=>setError(err.message));
      fetchUsers();
    } catch (err: any) {
      setError(err.message || 'We could not send the invitation. Please try again.');
    } finally {
      setInviteLoading(false);
    }
  };

  const handleToggleActive = async (target: User) => {
    try {
      const res = await authFetch(`/api/users/${target.userId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !target.isActive }),
      });
      if (res.ok) {
        fetchUsers();
      }
    } catch {
      // Ignore
    }
  };

  const reissueInvite = async (target: User) => {
    setError(null);
    try {
      const res = await authFetch(`/api/users/${target.userId}/invite`, {method:'POST'});
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'We could not create the invitation. Please try again.');
      setInviteEmail(target.email);
      setInviteName(target.name);
      setInviteUrl(teamInvitationUrl(data.inviteUrl));
      setCopied(false);
      setShowInviteModal(true);
    } catch (err: any) { setError(err.message); }
  };

  const handleDelete = async (userId: string) => {
    if (!window.confirm('Are you sure you want to delete this user?')) return;
    try {
      const res = await authFetch(`/api/users/${userId}`, { method: 'DELETE' });
      if (res.ok) {
        fetchUsers();
      }
    } catch {
      // Ignore
    }
  };

  const handleConfirmViewAs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUser) return;
    setViewAsLoading(true);
    try {
      await viewAs(targetUser.userId, viewAsReason);
      setTargetUser(null);
      setViewAsReason('');
      onViewAs?.();
    } catch (err: any) {
      alert(err.message || 'We could not switch the view. Please try again.');
    } finally {
      setViewAsLoading(false);
    }
  };

  const copyInviteToClipboard = () => {
    if (!inviteUrl) return;
    navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {accessUser&&<Modal onClose={()=>setAccessUser(null)} dismissible={!accessSaving} labelledBy="team-access-title"><h2 id="team-access-title" className="text-xl font-bold">Access for {accessUser.name}</h2><p className="my-4 text-sm text-muted-foreground">Choose what this person can do in their assigned jobs.</p><JobAccessEditor value={userAccess} onChange={setUserAccess} allowed={defaultJobAccess(accessUser.role)}/>{accessError&&<p role="alert" className="mt-3 text-sm text-destructive">{accessError}</p>}<div className="mt-6 flex justify-end gap-2"><Button variant="ghost" className="rounded-lg border border-border px-4 py-2 text-sm" disabled={accessSaving} onClick={()=>setAccessUser(null)}>Cancel</Button><Button variant="ghost" className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground" disabled={accessSaving} onClick={async()=>{setAccessSaving(true);try{const r=await authFetch(`/api/users/${accessUser.userId}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({jobAccess:userAccess})});if(!r.ok){const d=await r.json();throw new Error(d.detail||'We could not update access. Please try again.');}setAccessUser(null);void fetchUsers();}catch(e){setAccessError(e instanceof Error?e.message:'We could not update access. Please try again.');}finally{setAccessSaving(false);}}}>{accessSaving?'Saving…':'Save access'}</Button></div></Modal>}
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b pb-5 border-border dark:border-border">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground dark:text-white flex items-center gap-2.5">
            <Users className="h-6 w-6 text-warning dark:text-warning" />
            Team and Access
          </h1>
          <p className="text-sm text-muted-foreground dark:text-muted-foreground mt-1">
            Add team members, choose what each person can do, and send invitation links.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button variant="ghost"
            onClick={()=>{void fetchUsers();void loadDirectory().catch(err=>setError(err.message));}}
            disabled={loading}
            className="p-2 border border-border dark:border-border rounded-lg hover:bg-muted dark:hover:bg-muted text-muted-foreground dark:text-muted-foreground transition-colors"
            title="Refresh users"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          <Button variant="ghost"
            disabled={!!directory?.granted && !directory.granted.includes('users.manage')}
            onClick={() => openInvite()}
            className="flex items-center gap-2 px-4 py-2 bg-warning hover:bg-primary text-primary-foreground rounded-lg text-sm font-medium shadow-sm transition-all"
          >
            <UserPlus className="h-4 w-4" />
            Invite Member
          </Button>
        </div>
      </div>

      {directory?.companies && <section className="space-y-3 rounded-xl border p-4">
        {currentUser?.role === 'super_admin' ? <>
          <h2 className="text-lg font-semibold">Company hierarchy</h2>
          <form className="flex gap-2" onSubmit={e=>{e.preventDefault();void changeCompany('/api/companies','POST',{name:companyName.trim()});}}>
            <Input aria-label="Company name" value={companyName} maxLength={160} onChange={e=>setCompanyName(e.target.value)} placeholder="Company name"/>
            <Button type="submit" disabled={saving || !companyName.trim()}>Create company</Button>
          </form>

        </> : <>
          <h2 className="font-semibold">{directory.companies[0]?.name} · Administrator permissions</h2>
          <select aria-label="Requested permission" value={requested} onChange={e=>setRequested(e.target.value)}>
            <option value="">Choose a permission</option>
            {directory.catalog.filter(p=>!directory.granted.includes(p)&&!directory.pending.includes(p)).map(p=><option key={p} value={p}>{permissionLabel(p)}</option>)}
          </select>
          <Button disabled={saving||!requested} onClick={()=>void changeCompany('/api/companies/requests/'+requested,'POST')}>Request from a Super Admin</Button>
          {directory.pending.length>0&&<p>Pending approval · {directory.pending.map(permissionLabel).join(', ')}</p>}
        </>}
      </section>}

      {error && (
        <div className="p-4 bg-[var(--destructive-soft)] dark:bg-[var(--destructive-soft)]/30 border border-destructive/30 dark:border-destructive/50 rounded-xl text-destructive dark:text-destructive text-sm flex items-center gap-3">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Users table */}
      <div className="bg-card dark:bg-card border border-border dark:border-border rounded-xl shadow-sm overflow-hidden">
        {loading ? (
          <LoadingState compact label="Loading team members…"/>
        ) : users.length === 0 && !directory?.companies?.length ? (
          <div className="text-center p-12 text-muted-foreground">
            <Users className="h-10 w-10 mx-auto mb-2 text-muted-foreground dark:text-foreground" />
            <p>No team members found.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className="space-y-6" aria-label="Companies">
              {(directory?.companies ?? []).map(company=><section key={company.orgId} className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm" aria-label={company.name}>
                <div className="flex items-center justify-between gap-4 border-b bg-muted/40 px-6 py-5">
                  <div><h2 className="text-xl font-bold">{company.name}</h2><p className="mt-1 text-sm text-muted-foreground">{company.members.length} employees</p></div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(currentUser?.role==='super_admin'||directory?.granted.includes('users.manage'))&&<Button variant="outline" onClick={()=>openInvite(company.orgId)}>Add member</Button>}
                    {currentUser?.role==='super_admin'?<Button variant="outline" onClick={()=>setSettingsCompany(company)}>Company settings</Button>:<Users className="h-6 w-6 text-warning"/>}
                  </div>
                </div>
                <div className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3">
                  {company.members.map(u=><article key={u.userId} className="flex flex-col gap-4 rounded-xl border border-border bg-background p-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <StaticTeamAvatar accountId={u.userId} role={avatarRole(u.role)} portrait className="team-member-picture"/>
                      <div className="min-w-0"><h3 className="font-semibold">{u.name}</h3><p className="break-all text-xs text-muted-foreground">{u.email}</p></div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-md bg-muted px-2 py-1">{teamRoleLabel(u.role)}</span>
                      <span className={u.isActive?'text-success':'text-destructive'}>{u.isActive?(u.passwordSetupRequired?'Awaiting password':'Active'):'Inactive'}</span>
                      <span className="text-muted-foreground">MFA {u.mfaEnabled?'enabled':'off'}</span>
                    </div>
                    {u.permissionRequests?.map(permission=><div key={permission} className="space-y-2 rounded border p-2 text-sm">
                      <p>Requested {permissionLabel(permission)}</p>
                      {[true,false].map(approve=><Button key={String(approve)} disabled={saving} variant="outline" onClick={()=>void changeCompany(
                        `/api/companies/${company.orgId}/requests/${u.userId}/${permission}`,'PUT',{approve})}>{approve?'Approve':'Deny'}</Button>)}
                    </div>)}
                    <div className="mt-auto flex flex-wrap items-center gap-1 border-t pt-3">
                      {!isJobAdmin(u)&&<Button variant="ghost" className="text-xs font-bold underline" onClick={()=>{setAccessError('');setAccessUser(u);setUserAccess(u.jobAccess??defaultJobAccess(u.role));}}>Access</Button>}
                      {u.isActive && u.passwordSetupRequired && <Button variant="ghost" className="text-xs underline" onClick={() => reissueInvite(u)}>New invitation</Button>}
                      {currentUser?.role === 'super_admin' && u.isActive !== false && u.userId !== currentUser.userId && (
                        <Button variant="ghost"
                          onClick={() => setTargetUser(u)}
                          className="px-2.5 py-1 text-xs font-medium text-warning dark:text-warning hover:bg-[var(--warning-soft)] dark:hover:bg-[var(--warning-soft)]/50 rounded border border-warning/30 dark:border-warning/30 inline-flex items-center gap-1 transition-colors"
                        >
                          <Eye className="h-3 w-3" /> View As
                        </Button>
                      )}
                      {u.userId !== currentUser?.userId && (
                        <>
                          <Button variant="ghost"
                            onClick={() => handleToggleActive(u)}
                            className="p-1 text-muted-foreground hover:text-muted-foreground dark:hover:text-slate-200 rounded"
                            title={u.isActive ? 'Deactivate user' : 'Activate user'}
                          >
                            {u.isActive ? <XCircle className="h-4 w-4" /> : <CheckCircle className="h-4 w-4" />}
                          </Button>
                          <Button variant="ghost"
                            onClick={() => handleDelete(u.userId)}
                            className="p-1 text-muted-foreground hover:text-destructive rounded"
                            title="Delete user"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </>
                      )}

                    </div>
                  </article>)}
                  {!company.members.length&&<p className="text-sm text-muted-foreground">No team members yet. Invite someone to this company.</p>}
                </div>
              </section>)}
            </div>
          </div>
        )}
      </div>

      {/* Invite Member Modal */}
      {settingsCompany&&currentUser?.role==='super_admin'&&<CompanySettingsDialog company={settingsCompany} catalog={directory?.catalog??[]} onClose={()=>setSettingsCompany(null)}/>}
      {showInviteModal && (
        <Modal onClose={() => setShowInviteModal(false)} label="Invite Team Member" dismissible={!inviteLoading} className="max-w-md p-6 space-y-4">
            <h2 className="text-lg font-bold text-foreground dark:text-white">Invite Team Member</h2>

            {!inviteUrl ? (
              <form onSubmit={handleInvite} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground dark:text-muted-foreground mb-1">
                    Full Name
                  </label>
                  <Input
                    type="text"
                    required
                    aria-label="Full name"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="Jane Doe"
                    className="w-full px-3 py-2 border rounded-lg text-sm bg-background dark:bg-background dark:border-border text-foreground dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-muted-foreground dark:text-muted-foreground mb-1">
                    Email Address
                  </label>
                  <Input
                    type="email"
                    required
                    aria-label="Email address"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="jane@company.com"
                    className="w-full px-3 py-2 border rounded-lg text-sm bg-background dark:bg-background dark:border-border text-foreground dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-muted-foreground dark:text-muted-foreground mb-1">
                    Role
                  </label>
                  <AppSelect
                    aria-label="Role"
                    value={inviteRole}
                    onValueChange={(e) => {const role=e as Role;setInviteRole(role);setInviteAccess(['hr','recruiter'].includes(role)?['view','upload']:defaultJobAccess(role));}}
                    className="w-full px-3 py-2 border rounded-lg text-sm bg-background dark:bg-background dark:border-border text-foreground dark:text-white"
                  >
                    <option value="hr">HR</option>
                    <option value="recruiter">Recruiter</option><option value="viewer">Read-only User</option>
                    <option value="technical_interviewer">Developer (Technical Interviewer)</option>
                    <option value="managerial_interviewer">Manager (Managerial Interviewer)</option>
                    <option value="leadership">Leadership (Hiring Intelligence)</option>
                    {currentUser?.role === 'super_admin' && <option value="admin">Admin</option>}
                    {currentUser?.role === 'super_admin' && <option value="super_admin">Super Admin</option>}
                  </AppSelect>
                </div>

                {currentUser?.role==='super_admin' && <>
                  <label className="block">Company
                    <select required className="block w-full rounded border p-2" value={inviteOrg} onChange={e=>setInviteOrg(e.target.value)}>
                      {directory?.companies?.map(company=><option key={company.orgId} value={company.orgId}>{company.name}</option>)}
                    </select>
                  </label>
                  {inviteRole==='admin' && <fieldset className="max-h-52 overflow-y-auto rounded border p-3">
                    <legend>Company administrator permissions</legend>
                    <label className="flex items-center gap-2 py-1 font-medium"><input type="checkbox" checked={!!directory?.catalog.length && permissions.length===directory.catalog.length} onChange={e=>setPermissions(e.target.checked?(directory?.catalog??[]):[])}/>Select all permissions</label>
                    {directory?.catalog?.map(p=><label key={p} className="flex items-center gap-2 py-1">
                      <input type="checkbox" checked={permissions.includes(p)} onChange={e=>setPermissions(e.target.checked?[...permissions,p]:permissions.filter(value=>value!==p))}/>
                      {permissionLabel(p)}
                    </label>)}
                  </fieldset>}
                </>}
                {inviteRole==='leadership'?<p className="rounded-lg border border-border bg-muted p-3 text-xs text-muted-foreground">A leadership dashboard that shows hiring numbers only. It does not include candidate contact details, review comments or any settings.</p>:<JobAccessEditor value={inviteAccess} onChange={setInviteAccess} allowed={defaultJobAccess(inviteRole)} disabled={['admin','super_admin'].includes(inviteRole)}/>}
                <div className="flex justify-end gap-2.5 pt-2">
                  <Button variant="ghost"
                    type="button"
                    onClick={() => setShowInviteModal(false)}
                    disabled={inviteLoading}
                    className="px-4 py-2 border rounded-lg text-sm font-medium text-muted-foreground hover:bg-background dark:text-muted-foreground dark:hover:bg-muted"
                  >
                    Cancel
                  </Button>
                  <Button variant="ghost"
                    type="submit"
                    disabled={inviteLoading}
                    className="px-4 py-2 bg-warning hover:bg-primary text-primary-foreground rounded-lg text-sm font-medium disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {inviteLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                    Generate Invitation
                  </Button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="p-3 bg-[var(--success-soft)] dark:bg-[var(--success-soft)]/40 border border-success/30 dark:border-success/30 rounded-xl text-success dark:text-success text-xs">
                  Invitation created! Copy the link below and share it with {inviteName}:
                </div>

                <div className="flex items-center gap-2">
                  <Input
                    type="text"
                    readOnly
                    value={inviteUrl}
                    className="w-full px-3 py-2 bg-muted dark:bg-background border border-input dark:border-border rounded-lg text-xs font-mono text-foreground dark:text-muted-foreground truncate"
                  />
                  <Button variant="ghost"
                    onClick={copyInviteToClipboard}
                    className="px-3 py-2 bg-primary text-primary-foreground rounded-lg text-xs font-medium hover:bg-warning flex items-center gap-1 shrink-0"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>

                <div className="flex justify-end pt-2">
                  <Button variant="ghost"
                    onClick={() => setShowInviteModal(false)}
                    className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary-glow"
                  >
                    Done
                  </Button>
                </div>
              </div>
            )}
        </Modal>
      )}

      {/* SuperAdmin View-As Confirmation Modal */}
      {targetUser && (
        <Modal onClose={() => setTargetUser(null)} label="View as this person" dismissible={!viewAsLoading} className="max-w-md p-6 space-y-4">
            <h2 className="text-lg font-bold text-foreground dark:text-white flex items-center gap-2">
              <Eye className="h-5 w-5 text-warning" />
              View as this person
            </h2>
            <p className="text-xs text-muted-foreground dark:text-muted-foreground">
              You are about to switch to the view of <strong className="text-foreground dark:text-foreground">{targetUser.name}</strong> ({targetUser.email}).
              For security, everything you do while viewing as someone else is recorded, and you can only look, not change anything.
            </p>

            <form onSubmit={handleConfirmViewAs} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground dark:text-muted-foreground mb-1">
                  Reason for Impersonation (Required for audit log)
                </label>
                <Textarea
                  required
                  rows={3}
                  value={viewAsReason}
                  onChange={(e) => setViewAsReason(e.target.value)}
                  placeholder="e.g. Looking into a problem a candidate reported with their assessment"
                  className="w-full px-3 py-2 border rounded-lg text-sm bg-background dark:bg-background dark:border-border text-foreground dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <Button variant="ghost"
                  type="button"
                  onClick={() => setTargetUser(null)}
                  disabled={viewAsLoading}
                  className="px-4 py-2 border rounded-lg text-sm font-medium text-muted-foreground hover:bg-background dark:text-muted-foreground dark:hover:bg-muted"
                >
                  Cancel
                </Button>
                <Button variant="ghost"
                  type="submit"
                  disabled={viewAsLoading || viewAsReason.trim().length < 5}
                  className="px-4 py-2 bg-warning hover:bg-primary text-primary-foreground rounded-lg text-sm font-medium disabled:opacity-50 flex items-center gap-1.5"
                >
                  {viewAsLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                  Confirm & View As
                </Button>
              </div>
            </form>
        </Modal>
      )}
    </div>
  );
};
