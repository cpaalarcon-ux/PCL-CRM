// Temporary owner-approved staging performance buffer while slow requests are
// investigated. Keep recording timings and restore tighter limits after
// performance improvements are verified across all five roles.
export const limits=Object.freeze({home:10000,cold:10000,warm:10000,search:10000,profile:10000,save:10000});

export function performanceLimit(role,kind,view){
  return limits[kind];
}
