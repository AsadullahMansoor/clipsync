// The optional handoff contains fixed categories and counts only.
export function buildPrompt(record,result){
  const values={};
  for(const k of ['Missing','Skipped','Failed','Added']){
    const n=record.counts[k];
    if(!Number.isSafeInteger(n)||n<0||n>30000)throw Error('Invalid count');
    values[k]=n;
  }
  const groups=new Map();
  for(const item of result.findings){
    // These are built-in labels, never include a test name, path, diff or free text.
    const label=[item.kind,item.title,item.area||'Unclassified'].join(' / ');
    groups.set(label,(groups.get(label)||0)+1);
  }
  return [
    'Act as a CI reviewer. Given this summarized JUnit comparison, suggest a short investigation plan.',
    'Distinguish observations from hypotheses. Prioritize risky gaps, propose one reversible diagnostic per likely cause, and explain how to verify recovery. Do not assume a rename is safe or recommend bypassing the gate.',
    'No source code, test names, logs or repository details are provided. Do not invent them.',
    '',
    'Observed counts: '+Object.entries(values).map(([k,n])=>k+' '+n).join(', ')+'.',
    'Local MiniLM hypotheses from a sample of up to 20 tests per category:',
    ...[...groups].map(([label,n])=>'- '+label+' ('+n+')')
  ].join('\n');
}
