import React from 'react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter,Routes,Route,useLocation} from 'react-router-dom';
import {LoginPage} from './LoginPage';
import {useAuth} from '../lib/authContext';
import {recentSignInMethod} from '../lib/googleConnection';
import PasswordRecoveryPage from './PasswordRecoveryPage';
vi.mock('../lib/authContext',()=>({useAuth:vi.fn()}));
vi.mock('../components/StaticTeamAvatar',()=>({StaticTeamAvatar:()=>null}));
const login=vi.fn(),verifyMfa=vi.fn();
function open(){render(<MemoryRouter initialEntries={['/login']}><Routes><Route path="/login" element={<LoginPage/>}/><Route path="/forgot-password" element={<PasswordRecoveryPage/>}/><Route path="/" element={<h1>Workspace home</h1>}/></Routes></MemoryRouter>);}
beforeEach(()=>{vi.clearAllMocks();vi.mocked(useAuth).mockReturnValue({login,verifyMfa} as any);login.mockResolvedValue({mfaRequired:false});verifyMfa.mockResolvedValue(undefined);});
afterEach(()=>vi.unstubAllGlobals());

it('requests a reset email from sign-in using the entered work email and company', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response('{}'));
  vi.stubGlobal('fetch', fetch);
  open();
  fireEvent.change(screen.getByLabelText('Email or phone number'), {target: {value: 'staff@example.test'}});
  fireEvent.change(screen.getByLabelText('Company ID'), {target: {value: 'company-1'}});
  fireEvent.click(screen.getByRole('link', {name: 'Forgot password?'}));
  expect(screen.getByLabelText('Work email')).toHaveValue('staff@example.test');
  fireEvent.click(screen.getByRole('button', {name: 'Send reset link'}));
  expect(await screen.findByRole('status')).toHaveTextContent('If there is an account for this email');
  expect(fetch).toHaveBeenCalledWith('/api/auth/reset-password-request', expect.objectContaining({
    method: 'POST', body: JSON.stringify({email: 'staff@example.test', orgId: 'company-1'}),
  }));
  expect(login).not.toHaveBeenCalled();
});

it('removes the reset token from the URL and submits it only with matching passwords', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response('{}'));
  vi.stubGlobal('fetch', fetch);
  const token = 'synthetic-password-reset-token';
  const password = 'Synthetic-new-password!';
  function Path() {
    const {pathname, hash} = useLocation();
    return <output aria-label="Current URL">{pathname}{hash}</output>;
  }
  render(<MemoryRouter initialEntries={[`/reset-password#token=${token}`]}>
    <Path/><Routes><Route path="/reset-password" element={<PasswordRecoveryPage reset/>}/></Routes>
  </MemoryRouter>);
  expect(screen.getByLabelText('Current URL')).toHaveTextContent(/^\/reset-password$/);
  fireEvent.change(screen.getByLabelText('New password', {exact: true}), {target: {value: password}});
  const confirmation = screen.getByLabelText('Confirm password', {exact: true});
  fireEvent.change(confirmation, {target: {value: 'Synthetic-different-password!'}});
  fireEvent.click(screen.getByRole('button', {name: 'Update password'}));
  expect(screen.getByRole('alert')).toHaveTextContent('Passwords do not match');
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(confirmation, {target: {value: password}});
  fireEvent.click(screen.getByRole('button', {name: 'Update password'}));
  expect(await screen.findByRole('heading', {name: 'Password updated'})).toBeVisible();
  expect(fetch).toHaveBeenCalledWith('/api/auth/reset-password', expect.objectContaining({
    method: 'POST', body: JSON.stringify({token, newPassword: password}),
  }));
});

it('preserves credential validation and explicit password visibility',async()=>{
  open();fireEvent.click(screen.getByRole('button',{name:'Sign in'}));
  expect(screen.queryByRole('button',{name:/Sign in with Google/i})).not.toBeInTheDocument();
  expect(login).not.toHaveBeenCalled();
  expect(await screen.findByText('Please enter your email address or phone number.')).toBeVisible();
  const password=screen.getByPlaceholderText('Passcode');
  expect(password).toHaveAttribute('type','password');
  fireEvent.click(screen.getByRole('button',{name:'Show passcode'}));
  expect(password).toHaveAttribute('type','text');
  fireEvent.click(screen.getByRole('button',{name:'Hide passcode'}));
  expect(password).toHaveAttribute('type','password');
});
it('signs in with the existing auth service and redirects to the workspace',async()=>{
  open();fireEvent.change(screen.getByPlaceholderText('Enter Email / Phone No'),{target:{value:' synthetic@example.test '}});
  fireEvent.change(screen.getByPlaceholderText('Passcode'),{target:{value:'Synthetic-passcode'}});
  fireEvent.click(screen.getByRole('button',{name:'Sign in'}));
  expect(await screen.findByRole('heading',{name:'Workspace home'})).toBeVisible();
  expect(login).toHaveBeenCalledWith('synthetic@example.test','Synthetic-passcode',undefined);
});
it('retains MFA verification and displays server errors without losing the input',async()=>{
  login.mockResolvedValue({mfaRequired:true,mfaToken:'synthetic-token'});
  verifyMfa.mockRejectedValueOnce(new Error('That verification code is not correct. Please try again.'));
  open();fireEvent.change(screen.getByPlaceholderText('Enter Email / Phone No'),{target:{value:'synthetic@example.test'}});
  fireEvent.change(screen.getByPlaceholderText('Passcode'),{target:{value:'Synthetic-passcode'}});
  fireEvent.click(screen.getByRole('button',{name:'Sign in'}));
  expect(await screen.findByRole('heading',{name:'Two-Factor Authentication'})).toBeVisible();
  fireEvent.change(screen.getByLabelText('Verification code'),{target:{value:'123456'}});
  fireEvent.click(screen.getByRole('button',{name:'Confirm and sign in'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('That verification code is not correct');
  expect(screen.getByLabelText('Verification code')).toHaveValue('123456');
  fireEvent.click(screen.getByRole('button',{name:'Confirm and sign in'}));
  await waitFor(()=>expect(screen.getByRole('heading',{name:'Workspace home'})).toBeVisible());
  expect(verifyMfa).toHaveBeenCalledWith('synthetic-token','123456');
});

it('marks Google as recently used only after its MFA verification succeeds',async()=>{
  localStorage.clear();verifyMfa.mockRejectedValueOnce(new Error('That verification code is not correct'));
  render(<MemoryRouter initialEntries={[{pathname:'/login',state:{googleMfaToken:'synthetic-google-mfa'}}]}><Routes>
    <Route path="/login" element={<LoginPage/>}/><Route path="/" element={<h1>Workspace home</h1>}/>
  </Routes></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Verification code'),{target:{value:'123456'}});
  fireEvent.click(screen.getByRole('button',{name:'Confirm and sign in'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('That verification code is not correct');
  expect(recentSignInMethod()).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Confirm and sign in'}));
  await screen.findByRole('heading',{name:'Workspace home'});
  expect(recentSignInMethod()).toBe('google');localStorage.clear();
});
