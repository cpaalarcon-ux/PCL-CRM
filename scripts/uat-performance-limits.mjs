// Temporary owner-approved exception while Audit and Firms are separated and
// their cold-load performance is improved. Remove this exception after that work
// and staging performance is revalidated; all other limits remain unchanged.
export const limits=Object.freeze({home:4000,cold:6000,warm:1500,search:3000,profile:3000,save:3000});

export function performanceLimit(role,kind,view){
  if(role==='MANAGER'&&kind==='cold'&&(view==='audit'||view==='firms'))return 10000;
  // Temporary owner-approved exception pending Manager follow-up investigation.
  if(role==='MANAGER'&&kind==='warm'&&view==='communications')return 2000;
  return limits[kind];
}
