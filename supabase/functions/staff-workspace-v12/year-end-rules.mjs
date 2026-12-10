// A new client must say which month its financial year ends. There is no default and no blank-means-December.
// The year ends on the last day of the month; February is stored as 29 and every period calculation clamps it to the real last day of that year.
export const MONTH_LAST_DAY=Object.freeze([31,29,31,30,31,30,31,31,30,31,30,31]);
export const yearEndMonth=v=>{const s=String(v??'').trim();if(!/^\d{1,2}$/.test(s))return null;const m=Number(s);return m>=1&&m<=12?m:null;};
export const yearEndDayFor=month=>MONTH_LAST_DAY[Number(month)-1]||null;
export const YEAR_END_MESSAGE='Choose the month the financial year ends.';
