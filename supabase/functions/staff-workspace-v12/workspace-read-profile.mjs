// Per-list timing for the main workspace read (step 1 of the ERP speed plan).
// The workspace read is one SQL statement, so its lists cannot be timed from
// the edge function. On request, a Partner runs the same statement once under
// EXPLAIN ANALYZE with the same RLS identity; this module turns that plan into
// "list -> milliseconds". It never runs on a normal workspace load.

const PREFIX='explain (analyze, verbose, format json) ';

// Wraps a postgres.js-style tagged template so the statement is explained instead of returned.
export function explainTag(tx){
 return (strings,...values)=>{
  const raw=[PREFIX+strings.raw[0],...strings.raw.slice(1)];
  const cooked=Object.assign([PREFIX+strings[0],...strings.slice(1)],{raw});
  return tx(cooked,...values);
 };
}

function planOf(rows){
 const row=Array.isArray(rows)?rows[0]:rows;
 let value=row&&typeof row==='object'?(row['QUERY PLAN']??Object.values(row)[0]):row;
 if(typeof value==='string')value=JSON.parse(value);
 const top=Array.isArray(value)?value[0]:value;
 if(!top?.Plan)throw Object.assign(Error('The read plan could not be measured.'),{code:'PROFILE_UNREADABLE'});
 return top;
}

function walk(node,visit){
 if(!node)return;visit(node);
 for(const child of node.Plans||[])walk(child,visit);
}

// Splits "jsonb_build_object(a, b, ...)" into its top-level arguments (quotes and brackets respected).
export function topLevelArguments(expression){
 const start=expression.indexOf('(');if(start<0)return [];
 const out=[];let depth=0,quoted=false,current='';
 for(let i=start;i<expression.length;i++){
  const ch=expression[i];
  if(quoted){current+=ch;if(ch==="'"){if(expression[i+1]==="'"){current+=expression[++i];}else quoted=false;}continue;}
  if(ch==="'"){quoted=true;current+=ch;continue;}
  if(ch==='('){depth++;if(depth===1)continue;}
  else if(ch===')'){depth--;if(depth===0){out.push(current);break;}}
  else if(ch===','&&depth===1){out.push(current);current='';continue;}
  current+=ch;
 }
 return out.map(x=>x.trim());
}

const ms=node=>Math.round(Number(node['Actual Total Time']||0)*Number(node['Actual Loops']||1));

// Returns {total_ms, lists:[{list,ms}], shared:[{name,ms}]}, slowest first.
// `lists` are the keys of the top-level jsonb_build_object. `shared` are the
// materialized CTEs, whose time is also inside the lists that first read them.
export function listTimings(rows){
 const top=planOf(rows),root=top.Plan;
 const named=new Map();
 walk(root,node=>{const name=node['Subplan Name'];if(name)named.set(name.replace(/^CTE /,'CTE:'),ms(node));});
 const args=topLevelArguments((root.Output||[])[0]||'');
 const lists=[];
 for(let i=0;i+1<args.length;i+=2){
  const key=/^'([^']+)'(?:::text)?$/.exec(args[i].trim());if(!key)continue;
  const refs=[...args[i+1].matchAll(/\((InitPlan|SubPlan) (\d+)\)/g)].map(m=>`${m[1]} ${m[2]}`);
  lists.push({list:key[1],ms:[...new Set(refs)].reduce((sum,ref)=>sum+(named.get(ref)||0),0)});
 }
 const shared=[...named].filter(([name])=>name.startsWith('CTE:')).map(([name,time])=>({name:name.slice(4),ms:time}));
 const bySlowest=(x,y)=>y.ms-x.ms;
 return {total_ms:Math.round(Number(top['Execution Time']||root['Actual Total Time']||0)),planning_ms:Math.round(Number(top['Planning Time']||0)),lists:lists.sort(bySlowest),shared:shared.sort(bySlowest)};
}
