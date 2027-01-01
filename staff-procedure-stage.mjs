// A compilation is reviewed inside the firm and nothing has been delivered, so its stage says so. The stored stage does not change.
export const stageLabel=w=>w?.stage==='Delivered - pending closure'&&w.profile==='Compilation review'?'Reviewed, pending closure':w?.stage||'';
