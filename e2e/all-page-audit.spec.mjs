import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import {test,expect} from '@playwright/test';
import {waitForPublicOverview} from './helpers/public-overview-ready.mjs';

const workspace = process.env.AMAANA_APP_WORKSPACE ?? process.cwd();
const seed = JSON.parse(execFileSync(process.execPath,['scripts/seed-ui-route-audit.mjs'],{cwd:workspace,env:{...process.env,AMAANA_UI_AUDIT_TARGET:'isolated-ci'},encoding:'utf8'}));
function pages(directory) {return fs.readdirSync(directory,{withFileTypes:true}).flatMap(item=>item.isDirectory()?pages(path.join(directory,item.name)):item.name==='page.tsx'?[path.join(directory,item.name)]:[]);}
const sourcePages = pages(path.join(workspace,'src/app'));
const normalize = file=>'/'+path.relative(path.join(workspace,'src/app'),path.dirname(file)).split(path.sep).filter(p=>p&&!p.startsWith('(')).join('/');
const sourceRoutes = sourcePages.map(file=>({file:path.relative(workspace,file),route:normalize(file)}));
const staticRoutes = sourceRoutes.filter(r=>!r.route.includes('[')).map(r=>r.route);
const adminDetail = [`/admin/requests/${seed.requestId}`,`/admin/appeals/${seed.appealId}`,`/admin/appeals/${seed.draftId}`,`/admin/donations/${seed.donationId}`];
// Closed (a real 404) until the owner sets FUND_GIVING_ENABLED; covered meanwhile by e2e/fund-giving.spec.mjs via synthetic fixture routes.
const gatedRoutes = new Set(process.env.FUND_GIVING_ENABLED === 'true' ? [] : ['/give','/funds']);
const routes = [...new Set([...staticRoutes,...seed.publicRoutes,...adminDetail,'/programmes/medical-financial-relief','/programmes/emergency-relief','/programmes/ramadan-eid','/programmes/seasonal-relief','/donations/invalid/acknowledgement'])].filter(route=>!gatedRoutes.has(route)).sort();
test.describe.configure({retries:0});
function renderErrorSource(sourceFile) {
 return execFileSync(process.execPath,['--input-type=module','-'],{
  cwd:workspace,
  encoding:'utf8',
  env:{...process.env,AMAANA_ERROR_SOURCE:sourceFile},
  input:`
    import fs from 'node:fs';
    import path from 'node:path';
    import {pathToFileURL} from 'node:url';
    import ts from 'typescript';
    import React from 'react';
    import server from 'react-dom/server';

    const sourceFile=process.env.AMAANA_ERROR_SOURCE;
    if(!sourceFile)throw new Error('AMAANA_ERROR_SOURCE is required');
    // This isolated static renderer runs outside Next.js. Resolve its Link component
    // to a semantic anchor here; production imports and navigation remain untouched.
    const source=fs.readFileSync(sourceFile,'utf8').replace(
      /^import Link from ["']next\\/link["'];?$/m,
      'import React from "react"; const Link = ({href,children,...props}) => React.createElement("a",{...props,href},children);'
    );
    const code=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
    const tempDir=fs.mkdtempSync(path.join(process.cwd(),'.amaana-source-audit-'));
    const tempFile=path.join(tempDir,'module.mjs');
    try{
      fs.writeFileSync(tempFile,code,'utf8');
      const mod=await import(pathToFileURL(tempFile).href);
      process.stdout.write(server.renderToStaticMarkup(React.createElement(mod.default,{error:new Error('Synthetic layout audit'),reset:()=>{}})));
    }finally{
      fs.rmSync(tempDir,{recursive:true,force:true});
    }
  `
 });
}

const horizontalOverflowDetails=()=>{
 const viewportWidth=document.documentElement.clientWidth;
 const scrollWidth=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth);
 const offenders=[...document.body.querySelectorAll('*')].flatMap(node=>{
  const rect=node.getBoundingClientRect();
  if(rect.width<=0||(rect.right<=viewportWidth+1&&rect.left>=-1))return [];
  let scrollAncestor=null;
  for(let parent=node.parentElement;parent&&parent!==document.body;parent=parent.parentElement){
   const style=getComputedStyle(parent);
   if(['auto','scroll','hidden','clip'].includes(style.overflowX)){
    const parentRect=parent.getBoundingClientRect();
    scrollAncestor={tag:parent.tagName.toLowerCase(),className:parent.className||'',overflowX:style.overflowX,left:Math.round(parentRect.left),right:Math.round(parentRect.right)};
    break;
   }
  }
  return [{tag:node.tagName.toLowerCase(),id:node.id||'',className:typeof node.className==='string'?node.className:'',text:(node.textContent||'').trim().replace(/\\s+/g,' ').slice(0,96),left:Math.round(rect.left),right:Math.round(rect.right),width:Math.round(rect.width),scrollAncestor}];
 }).slice(0,12);
 return {overflow:scrollWidth>viewportWidth+1,viewportWidth,scrollWidth,offenders};
};
for(const [device,width,height] of [['mobile',390,844],['desktop',1440,1000]])for(const route of routes)test(`complete page audit ${device} ${route}`,async({page,context})=>{
 test.setTimeout(60000);
 await page.setViewportSize({width,height});await page.emulateMedia({reducedMotion:'reduce'});
 await page.route('**/api/analytics/page-view',r=>r.fulfill({status:204}));
 if(route.startsWith('/admin')&&route!=='/admin/login'&&route!=='/admin/forbidden')await context.addCookies([{name:'amaana_admin_session',value:seed.token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Strict'}]);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const response=await page.goto(route,{waitUntil:'load'});
 await waitForPublicOverview(page,route);
 await page.evaluate(async()=>{await document.fonts.ready;});
 if (route.startsWith('/admin/requests/') && route.split('/').length===4) {
  // The synthetic authenticated request must keep checkbox titles and helper
  // text on separate lines with usable control geometry at both breakpoints.
  const formLayout = await page.locator('.admin-detail-grid form:has(label.checkbox)').first().evaluate(form => {
    const checkbox = form.querySelector('label.checkbox');
    const span = checkbox?.querySelector('span');
    const title = span?.querySelector('strong');
    const description = span?.querySelector('small');
    const control = checkbox?.querySelector('input[type="checkbox"]');
    return {
      formGap: parseFloat(getComputedStyle(form).rowGap),
      textLayout: span ? getComputedStyle(span).display : '',
      nameToDescriptionGap: title && description
        ? description.getBoundingClientRect().top-title.getBoundingClientRect().bottom : -1,
      controlWidth: control?.getBoundingClientRect().width ?? 0,
    };
  });
  expect(formLayout.formGap,'form controls need distinct groups and breathing room').toBeGreaterThanOrEqual(10);
  expect(formLayout.textLayout,'checkbox title and helper text must stack').toBe('grid');
  expect(formLayout.nameToDescriptionGap,'checkbox helper text must not collide with label').toBeGreaterThanOrEqual(4);
  expect(formLayout.controlWidth,'checkbox must have a usable visible target').toBeGreaterThanOrEqual(18);
 }
 const overflowDetails=await page.evaluate(horizontalOverflowDetails);
 const metrics=await page.evaluate(()=>{
  const visible=n=>n.getBoundingClientRect().width>0&&!n.closest('[hidden],[inert],[aria-hidden="true"]');
  return {overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)>document.documentElement.clientWidth+1,
   headings:[...document.querySelectorAll('main h1')].map(n=>n.textContent.trim()),
   oversizedH2:[...document.querySelectorAll('main h2')].filter(n=>visible(n)&&!n.closest('.v3-home-banner,.page-hero')&&parseFloat(getComputedStyle(n).fontSize)>56.1).map(n=>({text:n.textContent,size:getComputedStyle(n).fontSize})),
   images:[...document.querySelectorAll('main img')].filter(n=>n.complete&&n.naturalWidth===0).map(n=>n.getAttribute('src')),
   brokenAnchors:[...document.querySelectorAll('main a[href^="#"]')].filter(n=>n.hash.length>1&&!document.getElementById(decodeURIComponent(n.hash.slice(1)))).map(n=>n.hash)};
 });
 const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag2aaa']).analyze();
 const resizeStyle=await page.addStyleTag({content:'html{font-size:200%!important}'});
 const textResizeDetails=await page.evaluate(horizontalOverflowDetails);
 const textResizeOverflow=textResizeDetails.overflow;
 await resizeStyle.evaluate(n=>n.remove());
 const violations=audit.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}));
 const prohibitedAria=audit.incomplete.filter(i=>i.id==='aria-prohibited-attr').flatMap(i=>i.nodes.map(n=>n.target));
 await page.addStyleTag({content:'*{content-visibility:visible!important}'});
 await page.evaluate(()=>{for(const image of document.querySelectorAll('img[loading="lazy"]'))image.loading='eager';window.scrollTo(0,0);});
 const directory=path.resolve('site-audit',device);fs.mkdirSync(directory,{recursive:true});
 const slug='complete-'+(route==='/'?'home':route.slice(1).replaceAll('/','--'));
 await page.screenshot({path:path.join(directory,slug+'.jpg'),type:'jpeg',quality:65,fullPage:true,animations:'disabled'});
 fs.writeFileSync(path.join(directory,slug+'.json'),JSON.stringify({route,sourceRoutes,status:response?.status(),finalPath:new URL(page.url()).pathname,width,height,metrics,overflowDetails,textResizeOverflow,textResizeDetails,violations,incomplete:audit.incomplete.map(i=>({id:i.id,targets:i.nodes.map(n=>n.target)})),errors},null,2));
 const expectedStatus=route==='/donate/synthetic-ui-audit'?404:200;
 expect(response?.status(),route).toBe(expectedStatus);
 expect(new URL(page.url()).pathname,route).toBe(route==='/admin/requests'?'/admin':route==='/taleem'?'/our-work/taleem':route==='/our-work/medical-financial-assistance'?'/programmes/medical-financial-relief':route);
 if(!route.startsWith('/browser-acceptance/')){expect(metrics.headings,route).toHaveLength(1);expect(metrics.headings.join(' ')).not.toMatch(/platform is temporarily unavailable|page could not complete/i);}
 expect(metrics.overflow,`${route}: ${JSON.stringify(overflowDetails)}`).toBe(false);expect(textResizeOverflow,`200% text resizing: ${route}: ${JSON.stringify(textResizeDetails)}`).toBe(false);expect(metrics.oversizedH2,route).toEqual([]);expect(metrics.brokenAnchors,route).toEqual([]);expect(errors,route).toEqual([]);
 expect(violations.filter(v=>['serious','critical'].includes(v.impact)),route).toEqual([]);
 expect(prohibitedAria,`aria-prohibited-attr: ${route}`).toEqual([]);
});

for (const [device,width,height] of [['compact-mobile',320,844],['mobile',390,844],['desktop',1440,1000]]) {
  test.describe(`isolated recovery document ${device}`, () => {
  test.use({isMobile:device!=='desktop'});
  test(`source-rendered root interruption ${device}`, async ({page}) => {
    await page.setViewportSize({width,height});
    const html = '<!doctype html>'+renderErrorSource('src/app/global-error.tsx');
    // Use a script-free origin document. Hydrating /about can mutate the isolated
    // recovery fixture after setContent and duplicate its action during zoom.
    await page.goto('/robots.txt');await page.setContent(html);
    expect(await page.evaluate(()=>document.documentElement.clientWidth),'standalone recovery viewport').toBe(width);
    const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag2aaa']).analyze();
    const geometry=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth+1,heading:document.querySelector('h1')?.textContent}));
    const directory=path.resolve('site-audit',device==='compact-mobile'?'mobile':device);fs.mkdirSync(directory,{recursive:true});
    const evidenceName=device==='compact-mobile'?'complete-global-error-320':'complete-global-error';
    await page.screenshot({path:path.join(directory,`${evidenceName}.jpg`),type:'jpeg',quality:65,fullPage:true});
    fs.writeFileSync(path.join(directory,`${evidenceName}.json`),JSON.stringify({route:'global-error.tsx',evidence:'Source-rendered isolated layout; recovery callback is reviewed in source, not exercised by this static render.',width,height,geometry,violations:audit.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))},null,2));
    expect(geometry.overflow).toBe(false);
    await expect(page.getByRole('button',{name:'Try again →',exact:true})).toHaveCount(1);
    await expect(page.getByRole('button',{name:'Try again →',exact:true})).toBeVisible();
    expect(audit.violations.filter(v=>['serious','critical'].includes(v.impact))).toEqual([]);
    await page.addStyleTag({content:'html { font-size: 200% !important; }'});
    const resized=await page.evaluate(()=>{
      const heading=document.querySelector('h1');
      const style=getComputedStyle(heading);
      return {
        overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)>innerWidth+1,
        bodyFont:getComputedStyle(document.body).fontFamily,
        headingFont:style.fontFamily,
        lineHeight:parseFloat(style.lineHeight),fontSize:parseFloat(style.fontSize),
      };
    });
    expect(resized.overflow,'200% text resizing on isolated global error').toBe(false);
    expect(resized.bodyFont).toContain('Arial');
    expect(resized.headingFont).toContain('Georgia');
    expect(resized.lineHeight).toBeGreaterThanOrEqual(resized.fontSize * 1.14);
    await page.getByRole('button',{name:'Try again →',exact:true}).scrollIntoViewIfNeeded();
    await expect(page.getByRole('button',{name:'Try again →',exact:true})).toBeInViewport();
  });
  });
}

for (const [device,width,height] of [['mobile',390,844],['desktop',1440,1000]]) {
  test(`source-rendered route interruption ${device}`, async ({page}) => {
    await page.setViewportSize({width,height});
    const html = renderErrorSource('src/app/error.tsx');
    await page.goto('/about');const head=await page.locator('head').innerHTML();await page.setContent('<!doctype html><html lang="en"><head>'+head+'</head><body><main>'+html+'</main></body></html>');await page.evaluate(async()=>{await document.fonts.ready;});
    const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag2aaa']).analyze();
    const geometry=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth+1,heading:document.querySelector('h1')?.textContent}));
    const directory=path.resolve('site-audit',device);fs.mkdirSync(directory,{recursive:true});
    await page.screenshot({path:path.join(directory,'complete-route-error.jpg'),type:'jpeg',quality:65,fullPage:true});
    fs.writeFileSync(path.join(directory,'complete-route-error.json'),JSON.stringify({route:'error.tsx',evidence:'Source-rendered isolated layout; recovery callback is reviewed in source, not exercised by this static render.',width,height,geometry,violations:audit.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))},null,2));
    expect(geometry.overflow).toBe(false);
    const headingLeading = await page.locator('.v2-error-page h1').evaluate(node => {
      const style = getComputedStyle(node);
      return parseFloat(style.lineHeight) / parseFloat(style.fontSize);
    });
    expect(headingLeading,'AF-R025 route error heading wraps with readable leading').toBeGreaterThanOrEqual(1.14);
    await expect(page.getByRole('button',{name:'Try again',exact:true})).toBeVisible();
    expect(audit.violations.filter(v=>['serious','critical'].includes(v.impact))).toEqual([]);
  });
}

const acknowledgementStates = [
  {tone:'captured',heading:'JazakAllahu Khairan.',summary:'Amaana Foundation recorded your contribution.',statusLabel:'Payment verified'},
  {tone:'pending',heading:'Your transfer is awaiting verification.',summary:'The transfer reference is recorded and will be reviewed.',statusLabel:'Awaiting verification'},
  {tone:'refunded',heading:'This donation has been refunded.',summary:'The private record remains available after the refund.',statusLabel:'Refund processed'},
];
for(const [device,width,height] of [['mobile',390,844],['desktop',1440,1000]])for(const presentation of acknowledgementStates)test(`private acknowledgement UI ${presentation.tone} ${device}`,async({page})=>{
 const reference='AFD-SYNTHETIC-UI-ACK';
 await page.setViewportSize({width,height});await page.emulateMedia({reducedMotion:'reduce'});
 await page.route('**/api/donations/acknowledgement',r=>r.fulfill({status:200,json:{found:true,presentation,donation:{referenceNumber:reference,receiptNumber:'ACK-SYNTHETIC',donorName:'Synthetic donor',givingIntent:'GENERAL',amount:100,refundedAmount:presentation.tone==='refunded'?100:0,recordDate:'2026-10-01T00:00:00.000Z',providerPaymentId:null,appeal:{title:'Synthetic UI audit appeal',slug:'synthetic-ui-audit'}}}}));
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`/donations/${reference}/acknowledgement#token=synthetic-private-acknowledgement-token`);
 await expect(page.getByRole('heading',{name:presentation.heading,exact:true})).toBeVisible();
 expect(await page.evaluate(()=>location.search+location.hash)).toBe('');
 const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag2aaa']).analyze();
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
 const directory=path.resolve('site-audit',device);fs.mkdirSync(directory,{recursive:true});
 await page.screenshot({path:path.join(directory,`complete-private-ack-${presentation.tone}.jpg`),type:'jpeg',quality:65,fullPage:true,animations:'disabled'});
 fs.writeFileSync(path.join(directory,`complete-private-ack-${presentation.tone}.json`),JSON.stringify({route:'/donations/[reference]/acknowledgement',state:presentation.tone,evidence:'Actual client UI with mocked API transport; server token gates retain existing unit/database coverage.',width,height,overflow,errors,violations:audit.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))},null,2));
 expect(overflow).toBe(false);expect(errors).toEqual([]);expect(audit.violations.filter(v=>['serious','critical'].includes(v.impact))).toEqual([]);
});

for(const status of [429,503])test(`temporary acknowledgement failure ${status} retains private retry credentials`,async({page})=>{
 const credentials={reference:'AFD-SYNTHETIC-RETRY',token:'synthetic-private-acknowledgement-retry-token'},requests=[];
 await page.route('**/api/donations/acknowledgement',r=>{
  requests.push(r.request().postDataJSON());
  if(requests.length===1)return r.fulfill({status,json:{error:'Temporarily unavailable'}});
  return r.fulfill({status:200,json:{found:true,presentation:acknowledgementStates[0],donation:{referenceNumber:credentials.reference,receiptNumber:'ACK-SYNTHETIC',donorName:'Synthetic donor',givingIntent:'GENERAL',amount:100,refundedAmount:0,recordDate:'2026-10-01T00:00:00.000Z',providerPaymentId:null,appeal:{title:'Synthetic UI audit appeal',slug:'synthetic-ui-audit'}}}});
 });
 await page.goto(`/donations/${credentials.reference}/acknowledgement#token=${credentials.token}`);
 // A rate limit gets its own wait-and-retry heading; any other temporary failure keeps the generic one.
 await expect(page.getByRole('heading',{name:status===429?'Too many attempts.':'Unable to open your acknowledgement.',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>location.search+location.hash)).toBe('');
 await page.getByRole('button',{name:'Try again',exact:true}).click();
 await expect(page.getByRole('heading',{name:'JazakAllahu Khairan.',exact:true})).toBeVisible();
 expect(requests).toEqual([credentials,credentials]);expect(await page.evaluate(()=>location.search+location.hash)).toBe('');
});
