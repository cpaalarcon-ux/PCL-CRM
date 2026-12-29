// KRA company return (IT2C, file version 17.0.12), section B: which return row each account of the Nexus chart belongs to. Pure rules.
// The result is a copy sheet: staff type the figures into KRA's own file. Nexus never writes into that file.
export const IT2C_VERSION='17.0.12';
export const IT2C_ROWS=[['1.1','Gross turnover: general trading / manufactured goods'],['1.2','Gross turnover: profession / consultancy fees'],['2.1.1','Opening stock: raw materials'],['2.1.2','Opening stock: work in progress'],['2.1.3','Opening stock: trading / finished goods'],
 ['2.2.1','Local purchases'],['2.2.2','Imported goods'],['2.2.3','Imported services'],['2.3.1','Direct wages'],['2.3.2','Direct expenses'],['2.4.6','Factory overheads: other'],['2.5.1','Closing stock: raw materials'],['2.5.2','Closing stock: work in progress'],['2.5.3','Closing stock: trading / finished goods'],
 ['4.2','Commission income'],['4.6','Profit on disposal of assets'],['4.7','Realised exchange gain'],['4.11','Other income'],['5.1','Advertisement'],['5.2','Airline passenger ticketing'],['5.3','Audit expenses'],['5.4','Bad debts written off'],['5.6','Computer expenses'],['5.7','Consumption of stores and spare parts'],['5.9','Donations'],['5.10','Entertainment'],['5.11','Freight and transport'],
 ['5.14','Legal expenses'],['5.15','Power and fuel'],['5.16','Provision for bad and doubtful debts'],['5.17','Rent for premises'],['5.18','Repairs of building'],['5.19','Repairs of machinery'],['5.20','Sales promotion'],['5.21','Staff welfare'],['5.23','Stationery and printing'],['5.25','Telephone'],['5.26','Training'],['5.27','Travelling'],
 ['6.1','Depreciation'],['6.2','Loss on disposal of assets'],['6.4','Management fees'],['6.5.1','Salaries and wages'],['6.5.2','Bonus'],['6.5.7','Contribution to retirement fund'],['6.5.8','Contribution to any other fund'],['6.5.9','Any other employment cost'],['7.1','Interest expense'],['7.2','Fees charged by financial institutions'],['7.3','Commitment fees'],['7.4','Insurance'],['7.5','Realised exchange loss'],['8.0','Other expenses (listed by name in Part I)'],['10.0','Income tax expense']];
const LABEL=new Map(IT2C_ROWS),DIRECT={
 40050:'1.2',40060:'4.2',40070:'1.1',40080:'4.11',40090:'4.11',40100:'1.1',40110:'4.6',40120:'4.7',40130:'4.11',40140:'4.11',
 50030:'2.3.2',50070:'2.3.1',50080:'2.4.6',50150:'2.3.2',51010:'5.11',51080:'5.11',
 60000:'6.5.1',60010:'6.5.1',60020:'6.5.1',60030:'6.5.1',60040:'6.5.2',60050:'6.5.7',60060:'6.5.8',60070:'6.5.8',60080:'6.5.7',60090:'6.5.9',60100:'5.21',60110:'6.5.9',60120:'6.5.9',60130:'6.5.9',60140:'5.26',60150:'6.5.1',60160:'6.5.9',60170:'6.5.9',
 61000:'5.17',61010:'5.15',61030:'5.15',61040:'5.18',61050:'5.19',61070:'5.15',61080:'7.4',61120:'5.7',61130:'5.23',61140:'5.25',61150:'5.11',61190:'5.27',61200:'5.1',61210:'5.20',61240:'5.17',
 62000:'7.1',62010:'7.1',62020:'7.1',62030:'7.1',62040:'7.1',62050:'7.5',62060:'7.3',62500:'7.2',62510:'7.2',62520:'7.2',62530:'7.2',62540:'7.2',62550:'7.2',62560:'7.2',62570:'7.2',
 63010:'5.3',63030:'5.14',63040:'6.4',64000:'5.23',64010:'5.17',64020:'5.15',64070:'5.23',64080:'5.6',64090:'5.6',64110:'5.26',64120:'5.27',64140:'5.18',65000:'5.9',65010:'5.10',65020:'5.4',65030:'5.16',65060:'6.2',65070:'7.5',65090:'5.9',69000:'10.0',69010:'10.0'};
// Purchases for resale go to the purchases row, stock movements to opening and closing stock, and everything without a row of its own to row 8 by name.
export function rowFor(code){
 const n=Number(code);
 if(n<40000||n>69999)return null;
 if(DIRECT[n])return DIRECT[n];
 if(n<50000)return n<40050||n>=40150&&n<40300?'1.1':'4.11';
 if(n<50100)return '2.2.1';
 if(n<51000)return '2.stock';
 if(n>=67010&&n<=68000)return '6.1';
 return '8.0';
}
const c=v=>Math.round(Number(v||0)*100),order=r=>r.split('.').map(x=>x.padStart(3,'0')).join('.');
const STOCK_ASSETS={10190:'.3',10220:'.3',10230:'.3',10240:'.3',10250:'.3',10200:'.1',10210:'.2'};
/** tb: trial balance rows {code,name,opening,net} of the year. Income is shown positive, costs positive. */
export function copySheet(tb){
 const rows=new Map(),add=(row,a,cents)=>{if(!cents)return;const r=rows.get(row)||{row,label:LABEL.get(row)||row,cents:0,accounts:[]};r.cents+=cents;r.accounts.push({code:a.code,name:a.name,amount:cents/100});rows.set(row,r);};
 let profit=0,expected=0,movement=0,opening=0,closing=0;
 for(const a of tb||[]){
  const stock=STOCK_ASSETS[Number(a.code)];
  if(stock){add('2.1'+stock,a,c(a.opening));add('2.5'+stock,a,c(a.net));opening+=c(a.opening);closing+=c(a.net);continue;}
  const row=rowFor(a.code);if(!row)continue;
  const value=c(a.net)-c(a.opening),income=Number(a.code)<50000;
  if(row!=='10.0')expected-=value;
  if(row==='2.stock'){movement+=value;continue;}
  add(row,a,income?-value:value);
  if(row!=='10.0')profit+=income?-value:value*-1;
 }
 // A client that records its stock purchases straight into the stock account has them in the stock movement, not in an account of their own.
 const intoStock=closing-opening+movement;
 if(intoStock>0){add('2.2.1',{code:'101xx',name:'Purchases recorded into stock'},intoStock);profit-=intoStock;}
 // KRA works out cost of sales as opening stock plus purchases and direct costs less closing stock. Nexus posts the stock movement to 501xx accounts instead.
 profit+=closing-opening;
 return {version:IT2C_VERSION,rows:[...rows.values()].sort((x,y)=>order(x.row).localeCompare(order(y.row))).map(({cents,...r})=>({...r,amount:cents/100})),
  profit:profit/100,ledger_profit:expected/100,difference:(profit-expected)/100,stock_posted:movement/100,stock_change:(opening-closing)/100};
}
/** The figures of KRA's draft return beside the copy sheet. draft: {row: amount}. */
export function compareReturn(sheet,draft){
 const mine=new Map(sheet.rows.map(r=>[r.row,c(r.amount)])),keys=[...new Set([...mine.keys(),...Object.keys(draft)])].filter(k=>LABEL.has(k));
 return keys.map(row=>({row,label:LABEL.get(row),nexus:(mine.get(row)||0)/100,draft:c(draft[row])/100,difference:(c(draft[row])-(mine.get(row)||0))/100})).filter(x=>x.difference).sort((x,y)=>order(x.row).localeCompare(order(y.row)));
}
