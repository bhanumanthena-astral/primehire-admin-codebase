import {test, expect, Page} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';

const fixture = (kind:string) => execFileSync(existsSync('backend/.venv-v2/Scripts/python.exe')?'backend/.venv-v2/Scripts/python.exe':'backend/.venv/Scripts/python.exe',['backend/tests/intake_browser_fixtures.py',kind]);
async function login(page:Page,email='admin@example.com') {
  await page.goto('/login');
  await page.getByPlaceholder('Enter Email / Phone No').fill(email);
  await page.getByPlaceholder('Passcode').fill('Browser-test-only-2026!');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.getByRole('button',{name:/^Resume Upload/}).click();
  await expect(page.getByLabel('Resume intake workspace')).toBeVisible();
}
async function upload(page:Page,name:string,kind:string,mime:string) {
  await page.getByLabel('Resume files',{exact:true}).setInputFiles({name,mimeType:mime,buffer:fixture(kind)});
  await page.getByRole('checkbox',{name:'Candidate consent confirmed'}).check();
  await page.getByRole('button',{name:'Upload resumes',exact:true}).click();
  await expect(page.getByRole('tab',{name:'Processing & review'})).toHaveAttribute('aria-selected','true');
}
async function centered(page:Page) {
  const dialog=page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const rect=(await dialog.boundingBox())!;
  const viewport=page.viewportSize()!;
  expect(Math.abs(rect.x+rect.width/2-viewport.width/2)).toBeLessThan(3);
  expect(Math.abs(rect.y+rect.height/2-viewport.height/2)).toBeLessThan(3);
  expect(rect.height).toBeLessThan(viewport.height);
}

async function signInFixtureRole(page:Page, role:'admin'|'leadership') {
  await page.route('**/api/auth/login', async route=>{
    const response=await route.fetch();
    const session=await response.json();
    await route.fulfill({response,json:{...session,user:{...session.user,role}}});
  });
  await page.goto('/login');
  await page.getByPlaceholder('Enter Email / Phone No').fill('admin@example.com');
  await page.getByPlaceholder('Passcode').fill('Browser-test-only-2026!');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
}

test('Executive Overview searches candidates and Jobs keeps account and status controls clear',async({page})=>{
  await page.route('**/api/recruitment/applications?**',async route=>{
    const search=new URL(route.request().url()).searchParams.get('search');
    await route.fulfill({json:search==='Alex'?{total:1,items:[{applicationId:'fixture-app',jobTitle:'Seeded Demo Engineer',candidate:{name:'Alex Example'}}]}:{total:0,items:[]}});
  });
  await signInFixtureRole(page,'admin');
  const header=page.getByRole('banner');
  await expect(header.getByRole('link',{name:'Account profile'})).toHaveCount(1);
  await expect(header.getByText('Demo Admin',{exact:true})).toHaveCount(0);
  await header.getByRole('textbox',{name:'Search candidates'}).fill('Alex');
  await expect(page.getByRole('region',{name:'Candidate search results'})).toContainText('Alex Example · Seeded Demo Engineer');
  await page.getByRole('button',{name:'Manage jobs',exact:true}).click();
  await page.getByRole('article',{name:'Seeded Demo Engineer'}).getByRole('button',{name:'Open workspace'}).click();
  await expect(page.getByRole('heading',{name:'Seeded Demo Engineer',exact:true})).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  const owner=page.locator('dt').filter({hasText:/^Assignee$/}).locator('xpath=following-sibling::dd');
  await expect(owner).toContainText('Demo HR');
  await expect(owner).toContainText('hr@example.com');
  expect(await owner.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
  await page.getByRole('combobox',{name:'Change status for Seeded Demo Engineer'}).click();
  const open=page.getByRole('option',{name:'Open · Accepting Applications'});
  await expect(open).toBeVisible();
  const optionText=await open.locator('[data-slot=select-item-text]').boundingBox();
  const selectedIcon=await open.locator('svg').boundingBox();
  expect(optionText!.x+optionText!.width).toBeLessThanOrEqual(selectedIcon!.x);
});

test('Leadership role filter keeps long duplicate headings readable on mobile',async({page})=>{
  const title='Engineering and Platform Operations Leadership and Delivery Manager';
  await page.setViewportSize({width:390,height:844});
  await page.route('**/api/leadership/dashboard?**',async route=>{
    const selectedJobId=new URL(route.request().url()).searchParams.get('jobId');
    await route.fulfill({json:{generatedAt:'2026-12-01T00:00:00Z',windowStart:'2026-11-01T00:00:00Z',days:30,selectedJobId,
      jobOptions:[{jobId:'first',jobKey:'JOB-FIRST',title},{jobId:'second',jobKey:'JOB-SECOND',title}],
      summary:{},stages:[],roles:[],trend:[],timing:[],aging:[],quality:{limited:false,notes:[]}}});
  });
  await signInFixtureRole(page,'leadership');
  const filter=page.getByRole('combobox',{name:'Filter by role'});
  await filter.click();
  const first=page.getByRole('option',{name:`${title} · JOB-FIRST`});
  const second=page.getByRole('option',{name:`${title} · JOB-SECOND`});
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  expect(await second.locator('[data-slot=select-item-text]').evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
  await second.click();
  await expect(filter).toContainText('JOB-SECOND');
});

test('DOCX review, correction, confirmation, ATS and responsive candidate dialog',async({page})=>{
  await login(page);
  await expect(page.getByRole('button',{name:'Upload resumes',exact:true})).toBeDisabled();
  await upload(page,'browser.docx','docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const row=page.getByRole('table',{name:'Resume and score review'}).getByRole('row').filter({hasText:'browser.docx'});
  await expect(row.getByText('Review required',{exact:true})).toBeVisible();
  await page.getByLabel('Minimum match score (%)').fill('0');
  await page.getByRole('button',{name:'Save range and score resumes'}).click();
  await expect(row.getByText('Within ATS range',{exact:true})).toBeVisible();
  await row.getByRole('button',{name:'Review profile'}).click();
  await centered(page);
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByLabel('Email',{exact:true})).toHaveValue('browser.candidate@example.com');
  await dialog.getByLabel('Candidate name',{exact:true}).fill('Corrected Browser Candidate');
  await dialog.getByRole('button',{name:'Save corrections'}).click();
  await expect(dialog.getByText('Profile saved.')).toBeVisible();
  await dialog.getByRole('button',{name:'Confirm candidate and application'}).click();
  await expect(dialog.getByRole('region',{name:'Application match score'})).toBeVisible();
  await expect(dialog.getByText('Completed',{exact:true})).toBeVisible();
  await dialog.getByRole('button',{name:'Recalculate score'}).click();
  await expect(dialog.getByText('The match score was recalculated.')).toBeVisible();
  const download=page.waitForEvent('download');
  await dialog.getByRole('button',{name:'Download original'}).click();
  expect((await download).suggestedFilename()).toBe('browser.docx');
  await dialog.getByRole('button',{name:'Close dialog'}).click();
  await page.getByRole('tab',{name:'Candidate database'}).click();
  await expect(page.getByText('Corrected Browser Candidate',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'View candidate profile'}).click();
  await page.setViewportSize({width:390,height:844});
  await centered(page);
  await page.screenshot({path:'test-results/intake/mobile-review.png',fullPage:true});
});

test('ZIP keeps valid resumes, identifies unsafe entries and downloads its error report',async({page})=>{
  await login(page);
  await page.getByRole('radio',{name:'ZIP archive',exact:true}).check();
  const uploader=page.getByLabel('Resume intake workspace').getByRole('form',{name:'Module 2 upload'});
  const pickedFiles=uploader.getByText(/Selected files/);
  const consent=uploader.getByRole('checkbox',{name:'Candidate consent confirmed'});
  await uploader.getByLabel('Resume files',{exact:true}).setInputFiles({name:'batch.zip',mimeType:'application/zip',buffer:fixture('zip')});
  await expect(pickedFiles).toBeVisible();
  expect((await consent.boundingBox())!.y).toBeGreaterThan((await pickedFiles.boundingBox())!.y);
  await expect(uploader.getByRole('button',{name:'Upload resumes',exact:true})).toBeDisabled();
  await upload(page,'batch.zip','zip','application/zip');
  await expect(page.getByRole('table',{name:'Resume and score review'}).getByRole('row').filter({hasText:'valid.docx'}).getByRole('button',{name:'Review profile'})).toBeVisible();
  await expect(page.getByRole('table',{name:'Resume and score review'}).getByRole('row').filter({hasText:'../unsafe.docx'}).getByText('Rejected',{exact:true})).toBeVisible();
  await expect(page.getByRole('table',{name:'Resume and score review'}).getByRole('row').filter({hasText:'invalid.png'}).getByText('Unsupported format',{exact:true})).toBeVisible();
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Error report',exact:true}).click();
  expect((await download).suggestedFilename()).toBe('resume-errors.csv');
  await page.screenshot({path:'test-results/intake/zip-results.png',fullPage:true});
});

test('Excel template, partial validation and ATS-range profile creation',async({page})=>{
  await login(page);
  await page.getByRole('radio',{name:'Excel import',exact:true}).check();
  const template=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download Excel template'}).click();
  expect((await template).suggestedFilename()).toBe('primehire-candidate-template.xlsx');
  await upload(page,'profiles.xlsx','excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  await expect(page.getByRole('table',{name:'Resume and score review'}).getByRole('row').filter({hasText:'Excel row 2'}).getByText('Review required',{exact:true})).toBeVisible();
  await expect(page.getByRole('table',{name:'Resume and score review'}).getByRole('row').filter({hasText:'Excel row 3'}).getByText('Rejected',{exact:true})).toBeVisible();
  await page.getByLabel('Minimum match score (%)').fill('0');
  await page.getByRole('button',{name:'Save range and score resumes'}).click();
  await expect(page.getByRole('button',{name:'Create profiles in ATS range',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'Create profiles in ATS range',exact:true}).click();
  await centered(page);
  const dialog=page.getByRole('dialog',{name:'Candidate creation progress'});
  await expect(dialog.getByRole('heading',{name:'Candidate profile creation'})).toBeVisible();
  await expect(dialog.getByText('All done. Profiles that need a closer look are still in the list.',{exact:true})).toBeVisible();
  await page.screenshot({path:'test-results/intake/profile-creation-progress.png',fullPage:true});
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await expect(page.getByRole('table',{name:'Resume and score review'}).getByRole('row').filter({hasText:'Excel row 2'}).getByText('Completed',{exact:true})).toBeVisible();
});

test('viewer gets a read-only workspace and cannot upload',async({page})=>{
  await login(page,'viewer@example.com');
  await expect(page.getByRole('tab',{name:'Processing results'})).toBeVisible();
  await expect(page.getByRole('tab',{name:'Upload resumes'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Settings',exact:true})).toHaveCount(0);
  await page.getByRole('tab',{name:'Candidate database'}).click();
  await expect(page.getByLabel('Job profile')).toContainText('Viewer Assigned Engineer');
});


test('ATS range keeps excluded resumes visible and lowering to 50 changes eligibility on desktop and mobile',async({page})=>{
  await login(page);
  await page.getByRole('radio',{name:'Excel import',exact:true}).check();
  await upload(page,'ats-range.xlsx','ats-range','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const row45=page.getByRole('table',{name:'Resume and score review'}).getByRole('row').filter({hasText:'Excel row 2'});
  const row55=page.getByRole('table',{name:'Resume and score review'}).getByRole('row').filter({hasText:'Excel row 3'});
  const row85=page.getByRole('table',{name:'Resume and score review'}).getByRole('row').filter({hasText:'Excel row 4'});
  await expect(row55.getByText('Review required',{exact:true})).toBeVisible();
  const panel=page.getByRole('region',{name:'Match score range'});
  await expect(panel.getByRole('slider')).toHaveCount(2);
  await panel.getByRole('button',{name:'Save range and score resumes'}).click();
  await expect(row55.getByText('Below the minimum score (kept)',{exact:true})).toBeVisible();
  await expect(row85.getByText('Within ATS range',{exact:true})).toBeVisible();
  await expect(row45).toBeVisible();
  const minimum=panel.getByRole('slider',{name:'Minimum ATS score'});
  await minimum.focus();
  for(let i=0;i<10;i++)await minimum.press('ArrowLeft');
  await expect(minimum).toHaveAttribute('aria-valuenow','50');
  await panel.getByRole('button',{name:'Apply ATS range'}).click();
  await expect(row55.getByText('Within ATS range',{exact:true})).toBeVisible();
  await expect(row45.getByText('Below the minimum score (kept)',{exact:true})).toBeVisible();
  await panel.getByLabel('Maximum match score (%)').fill('80');
  await panel.getByRole('button',{name:'Apply ATS range'}).click();
  await expect(row85.getByText('Above the maximum score (kept)',{exact:true})).toBeVisible();
  await expect(row55.getByText('Within ATS range',{exact:true})).toBeVisible();
  await page.screenshot({path:'test-results/intake/ats-range-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:'test-results/intake/ats-range-mobile.png',fullPage:true});
});
