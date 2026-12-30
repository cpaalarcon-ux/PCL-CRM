// Staff numbers beside names (30 Dec 2026): the everyday pages show one name and the staff number, such as "Esther · PCL0002", and never a category.
// The server adds staff_number to the people it lists (staff-numbers.ts). Without a number the full name is shown, so two people are never confused.
const TITLES=/^(?:CPA|FCPA|CPS|CS|CIFA|CISA|MR|MRS|MS|MISS|DR|PROF|ENG|ADV|HON|REV|PST|PASTOR|SIR|MADAM|MADAME)$/i;
export const numberOf=person=>String(person?.staff_number||'').toUpperCase();
// The first name in the record that is neither a title nor an initial.
export function oneName(fullName){
 const words=String(fullName||'').trim().split(/\s+/).filter(Boolean),plain=w=>w.replace(/[.,]/g,'');
 return words.find(w=>plain(w).length>1&&!TITLES.test(plain(w)))||words.join(' ');
}
export const shortName=person=>{const full=person?.full_name||person?.staff_name||'';return numberOf(person)?oneName(full):full;};
export const nameAndNumber=person=>[shortName(person),numberOf(person)].filter(Boolean).join(' · ');
