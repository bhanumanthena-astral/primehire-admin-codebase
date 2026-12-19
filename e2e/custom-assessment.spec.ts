import {test,expect,Page} from '@playwright/test';

async function login(page:Page,email:string){
  await page.goto('/login');await page.getByPlaceholder('Enter Email / Phone No').fill(email);
  await page.getByPlaceholder('Passcode').fill('Browser-test-only-2026!');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
}

test('Super Admin links an assessment, generates access and emails everyone once',async({page})=>{
  await login(page,'admin@example.com');
  await page.getByRole('button',{name:/^Custom Assessment Creator/}).first().click();
  await page.getByRole('button',{name:'Link assessment',exact:true}).click();
  await page.getByRole('button',{name:'Link Browser Technical Assessment (BROWSER-ASSESS)'}).click();
  for(const name of ['Asha','Ravi']){
    await page.getByLabel('Candidate name').fill(name);await page.getByLabel('Candidate email').fill(name.toLowerCase()+'@example.test');
    await page.getByRole('button',{name:'Generate assessment'}).click();
    await expect(page.getByRole('dialog',{name:'Assessment link and password'})).toContainText('Fixture-code-only');
    await expect(page.getByRole('dialog',{name:'Assessment link and password'})).toContainText('https://assessment.example.test/opaque-session');
    if(name==='Asha')await page.screenshot({path:'test-results/custom-assessment-access.png'});
    await page.getByRole('dialog',{name:'Assessment link and password'}).getByRole('button',{name:'Close dialog'}).click();
  }
  await expect(page.getByRole('table')).not.toContainText('asha@example.test');
  await page.getByRole('button',{name:'Select all',exact:true}).click();
  await expect(page.getByRole('button',{name:'Send email (2)'})).toBeEnabled();
  await page.screenshot({path:'test-results/custom-assessment-selected.png',fullPage:true});
  await page.getByRole('button',{name:'Send email (2)'}).click();
  await expect(page.getByText('2 emails queued.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Select all',exact:true}).click();
  await expect(page.getByText('There are no candidates waiting for an email.')).toBeVisible();
  expect(await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage}))).not.toContain('Fixture-code-only');
  await page.getByRole('button',{name:'Sync status and reports'}).click();
  await expect(page.getByText(/Checking 2 candidates with PrimeHire/)).toBeVisible();
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await expect(page.getByRole('table').getByText('Submitted 18 Dec 2026, 6:35 pm IST')).toHaveCount(2);
  await page.getByLabel('Status').selectOption('report_ready');
  await expect(page.getByRole('button',{name:'View report for Asha'})).toBeVisible();
  await page.getByRole('button',{name:'View report for Asha'}).click();
  const report=page.getByRole('dialog',{name:'Assessment report for Asha'});
  await expect(report).toContainText('Asha · TECHNICAL report');
  await expect(report).toContainText('Explain Python');
  await page.screenshot({path:'test-results/custom-assessment-report.png'});
  await report.getByRole('button',{name:'Close dialog'}).first().click();
  await page.getByLabel('Status').selectOption('');
  await page.setViewportSize({width:768,height:1024});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.screenshot({path:'test-results/custom-assessment-tablet.png',fullPage:true});
});

test('HR does not see Custom Assessment Creator',async({page})=>{
  await login(page,'hr@example.com');
  await expect(page.getByRole('button',{name:/^Jobs/}).first()).toBeVisible();
  await expect(page.getByRole('button',{name:/Custom Assessment Creator/})).toHaveCount(0);
});
