// The model ranks hypotheses. None of its outputs are inputs to the test gate.
const words=s=>s.replace(/([a-z0-9])([A-Z])/g,'$1 $2').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu,' ').replace(/\b(?:test|tests|spec|should)\b/g,' ').replace(/\s+/g,' ').trim();
const domains=[
  ['Payments','payments credit card transactions charges refunds billing','Verify both accepted and declined transactions in a sandbox.'],
  ['Access control','login authentication password access token verification permissions','Verify both allowed and denied requests with the intended credentials.'],
  ['Data integrity','delete records data loss backup recovery database corruption','Check stored records and rollback behavior with disposable data.']
];
const opposites=[['valid','invalid expired'],['allow allowed accept accepts accepted','deny denied reject rejected forbid forbidden'],
  ['true enabled success','false disabled failure'],['with','without'],['create add','delete remove'],['active','inactive']];
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
function conflict(a,b){
  const has=(s,group)=>group.split(' ').some(w=>s.split(' ').includes(w));
  return has(a,'not no never')!==has(b,'not no never') ||
    opposites.some(([yes,no])=>has(a,yes)&&has(b,no)||has(a,no)&&has(b,yes)) ||
    String(a.match(/\d+/g))!==String(b.match(/\d+/g));
}

const fixes={
  filter:['Test selection changed','Remove the exclusion in a trial run and compare the collected test list before restoring a narrower filter.'],
  shard:['Parallel job configuration changed','Check the matrix against the uploaded reports. Restore the omitted job or include its XML in the merge.'],
  skip:['A skip condition was added','Check whether the condition applies on this runner. Restore the fixture or correct the guard and rerun the test.'],
  removed:['A test definition was removed','Compare the removed assertions with the replacement. Restore any checks that no longer run.'],
  changed:['Related code changed','Reproduce the failure on the parent commit and this revision under the same runner settings.']
};
function changes(diff){
  let file='',oldFile='',before=0,after=0,inside=false;
  const evidence=[];
  for(const line of diff.slice(0,64000).split(/\r?\n/)){
    if(line.startsWith('diff --git ')){inside=false;file=oldFile='';continue;}
    if(line.startsWith('--- ')){oldFile=line.slice(4).split('\t')[0].replace(/^a\//,'');inside=false;continue;}
    if(line.startsWith('+++ ')){file=line.slice(4).split('\t')[0].replace(/^b\//,'');continue;}
    const hunk=/^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if(hunk){before=+hunk[1];after=+hunk[2];inside=true;continue;}
    if(!inside)continue;
    if(line.startsWith(' ')){before++;after++;continue;}
    const plus=line[0]==='+';
    if(!plus&&line[0]!=='-')continue;
    const num=plus?after++:before++, path=(plus?file:oldFile).slice(0,180);
    const code=line.slice(1,401).trim();
    if(!path||!code||code.startsWith('#')||code.startsWith('//'))continue;
    let type;
    if(plus&&/(?:--ignore|--exclude|--deselect|--filter|--testpathignorepatterns|\bexclude\b|(?:^|\s)-[km]\s|testpaths\s*=)/i.test(code))type='filter';
    else if(plus&&/(?:@disabled|\bskip(?:if|ped)?\b|@ignore|\bxit\s*\(|\bxfail\b)/i.test(code))type='skip';
    else if(/\b(?:shards?|matrix|parallelism|test_split)\b/i.test(code))type='shard';
    else if(!plus&&/\b(?:def test_|test\(|it\(|func Test|void test)/i.test(code))type='removed';
    else if(plus&&/\.(?:py|js|tsx?|jsx|go|java|kt|rb|rs|cs)$/i.test(path))type='changed';
    if(type)evidence.push({type,ref:path+':'+num+(plus?'':' (before)'),tokens:words(path+' '+code),code});
  }
  return evidence.sort((a,b)=>Number(a.type==='changed')-Number(b.type==='changed')).slice(0,20);
}

export async function investigate(run,diff,encode){
  const rows=[];
  for(const kind of ['Missing','Failed','Skipped','Added']){
    for(const [suite,name] of run.examples[kind].slice(0,20)){
      const test=words(name);
      rows.push({kind,suite,name,test,testContext:(words(suite)+' '+test).trim()});
    }
  }
  const candidates=changes(diff);
  const inputs=[...new Set([...domains.map(d=>d[1]),...rows.map(r=>r.test),
    ...rows.filter(r=>r.kind!=='Added').map(r=>r.testContext),...candidates.map(c=>c.tokens)])];
  const vectors=await encode(inputs);
  const byText=new Map(inputs.map((t,i)=>[t,vectors[i]]));
  const sim=(a,b)=>dot(byText.get(a),byText.get(b));
  const lost=rows.filter(r=>r.kind==='Missing');
  const added=rows.filter(r=>r.kind==='Added');
  const issues=rows.filter(r=>r.kind!=='Added');
  const pairs=[];
  for(const a of lost)for(const b of added){
    if(!a.test||!b.test||conflict(a.test,b.test))continue;
    const same=a.suite&&a.suite===b.suite;
    const score=sim(a.test,b.test);
    if(score>=(same ? .54 : .79))pairs.push({a,b,score});
  }
  const findings=issues.map(r=>{
    const near=pairs.filter(p=>p.a===r).sort((a,b)=>b.score-a.score)[0];
    const match=near&&!pairs.some(p=>p!==near&&(p.a===r||p.b===near.b)&&p.score>near.score-.045)?near:null;
    const area=domains.map(([name,phrase,action])=>({name,action,score:sim(r.testContext,phrase)}))
      .sort((a,b)=>b.score-a.score)[0];
    const sensitive=area.score>=.39;
    const evidence=[];
    for(const c of candidates){
      if(c.type==='skip'&&r.kind==='Failed'||c.type==='changed'&&r.kind!=='Failed'||
        ['removed','shard','filter'].includes(c.type)&&r.kind!=='Missing')continue;
      const exact=r.name.length>=4&&c.code.includes(r.name);
      const overlap=r.testContext.split(' ').some(s=>s.length>=4&&c.tokens.split(' ').includes(s));
      const score=sim(r.testContext,c.tokens);
      if(exact||score>=(overlap ? .23 : .53))evidence.push({...c,score:score+(exact ? .8 : 0)});
    }
    const change=evidence.sort((a,b)=>b.score-a.score)[0];
    let title,action,reason;
    if(match){
      title='Possible rename';
      reason='Similar name to '+[match.b.suite,match.b.name].filter(Boolean).join(' / ')+
        ' (cosine similarity '+Math.min(1,match.score).toFixed(2)+').';
      action='Compare assertions and parameters side by side. Update the baseline only after confirming equivalent coverage.';
    }else if(r.kind==='Failed'){
      title='Failure to reproduce';
      reason='The report records a failure. The test did run.';
      action='Rerun this test in isolation and compare the first failing assertion with the last passing revision.';
    }else if(r.kind==='Skipped'){
      title='Execution skipped';
      reason='The runner discovered the test but did not execute it.';
      action='Check the skip reason, fixture availability and runner environment. Rerun with the required fixture enabled.';
    }else{
      title='Missing from the report';
      reason='No clear rename was found in this sample.';
      action='Compare collected test names with the baseline and check every job uploaded its XML before changing protection.';
    }
    if(change){
      const [headline,fix]=fixes[change.type];
      reason+=' '+headline+' near '+change.ref+'. Verify this link in the diff.';
      if(!match)title=headline;
      action=fix+(match?' Confirm identical coverage before accepting a rename.':'');
    }
    if(sensitive)action+=' '+area.action;
    return {kind:r.kind,identity:[r.suite,r.name].filter(Boolean).join(' / '),title,reason,action,
      area:sensitive?area.name:'',priority:(sensitive?4:0)+(change?2:0)+(r.kind==='Failed'?1:0)};
  });
  findings.sort((a,b)=>b.priority-a.priority);
  return {findings,examined:rows.length,total:Object.values(run.counts).reduce((s,n)=>s+n,0),
    changes:candidates.length,hasDiff:Boolean(diff.trim())};
}

export function reviewText(result){
  const parts=['Runparity · AI review','Advisory only. Check the original assertions before changing test protection.',
    'Analyzed '+result.examined+' of '+result.total+' findings and new passes.'];
  for(const item of result.findings){
    parts.push('',item.kind+' · '+item.identity,item.title+(item.area?' · '+item.area+' risk to verify':''),item.reason,item.action);
  }
  return parts.join('\n');
}
