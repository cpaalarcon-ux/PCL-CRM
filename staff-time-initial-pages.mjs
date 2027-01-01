// Only prefetch the Assistant's default, bounded Time pages. These are
// independently authorized requests, not a replacement for workspace/access validation.
export function initialTimePageRequests({previous,role,route,tab,defaultTab,firmId,today}){
 if(previous||role!=='ASSISTANT'||route?.view!=='time'||route.scope||route.scoped||route.record||tab&&tab!==defaultTab)return [];
 const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));
 return [
  {action:'workspace_section',section:'timesheet_register',kind:'timesheet_page',page:0,week:d.toISOString().slice(0,10),firm_id:firmId||null,approvals:false},
  {action:'workspace_section',section:'people_registers',kind:'people_page',page:0,register:'own_leave'}
 ];
}
export const timePageRequestKey=p=>JSON.stringify([p.section,p.kind,p.page,p.week??null,p.firm_id??null,p.approvals??null,p.register??null,...['view:all','sort:newest','size:25','staff_id:','from:','to:'].map(x=>{const [k,plain]=x.split(':');return String(p[k]??plain)===plain?null:p[k];})]);
