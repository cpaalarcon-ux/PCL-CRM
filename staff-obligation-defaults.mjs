// Default obligations for a client with PAYE (Partner decision, 29 Nov 2026).
// PAYE brings the four payroll companions below. Every other obligation is left for staff to enter by hand. A default is a suggestion:
// it is never a confirmed obligation, and staff can amend it, remove it with a reason or add any other obligation.
export const PAYE_COMPANIONS=['Housing levy','SHIF','NSSF','NITA'];
// held: the obligation codes the client has selected. Returns the companions still missing, or nothing when PAYE is not held.
export const missingPayeCompanions=held=>{const set=new Set(held||[]);return set.has('PAYE')?PAYE_COMPANIONS.filter(c=>!set.has(c)):[];};
