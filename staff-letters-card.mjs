// Official letters have one register. A client page and a project page open the same list, already filtered: there is no second copy.
import {canUseAction} from './staff-action-rights.mjs';
export const lettersCard=(me,action,id,text)=>!['PARTNER','MANAGER','SUPERVISOR','ASSISTANT'].includes(me.category_code)||!canUseAction(me.restricted_rights,{action:'correspondence_list'})?'':`<section class="section-space"><h3>Official letters</h3><p class="muted">${text}</p><div class="actions"><button type="button" data-suite="${action}" data-id="${id}">Open official letters</button></div></section>`;
