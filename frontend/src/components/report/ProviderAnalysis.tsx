import type {ReactNode} from 'react';

const label = (key:string) => key.replace(/_/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,value=>value.toUpperCase());

function Evidence({value}:{value:unknown}):ReactNode {
  if(value==null)return <p className="text-sm text-muted-foreground">Unavailable from the provider.</p>;
  if(Array.isArray(value))return <ul className="list-disc space-y-2 pl-5">{value.map((item,index)=><li key={index}><Evidence value={item}/></li>)}</ul>;
  if(typeof value==='object')return <dl className="grid gap-4 sm:grid-cols-2">{Object.entries(value).map(([key,item])=><div key={key}><dt className="text-sm font-semibold">{label(key)}</dt><dd className="mt-1 whitespace-pre-wrap text-sm"><Evidence value={item}/></dd></div>)}</dl>;
  return <span className="whitespace-pre-wrap break-words">{String(value)}</span>;
}

export function ProviderAnalysis({analysis,showEmpty=false}:{analysis:Record<string,unknown>;showEmpty?:boolean}) {
  const blocks=[['personalityInsights','personality_insights','Personality insights'],['hrCompetencyAnalysis','hr_competency_analysis','HR competencies'],['vilsCompetencyAnalysis','vils_competency_analysis','VILS competencies']] as const;
  return <div className="space-y-5">{blocks.map(([camel,snake,title])=>{
    const value=analysis[camel]??analysis[snake];
    if(value==null&&!showEmpty)return null;
    return <section key={camel} aria-label={title} className="rounded-2xl border border-border bg-card p-5"><h2 className="mb-4 text-lg font-semibold">{title}</h2><Evidence value={value}/></section>;
  })}</div>;
}

export function AnswerAnalysis({analysis}:{analysis?:Record<string,unknown>|null}) {
  if(!analysis)return null;
  const summary=analysis.summary;
  const takeaways=analysis.takeAway??analysis.take_away;
  const concerns=analysis.negativePoint??analysis.negative_point;
  return <div className="space-y-4">{[['Provider summary',summary],['Provider takeaways',takeaways],['Provider concerns',concerns]].map(([title,value])=>value==null?null:<section key={String(title)}><h4 className="mb-2 text-sm font-semibold">{String(title)}</h4><Evidence value={value}/></section>)}</div>;
}
