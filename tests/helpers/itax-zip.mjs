// A fictional iTax VAT ZIP in the exact layout KRA uses: an empty return form beside an inner csv.zip, every VAT amount blank, a leading | on the invoice numbers.
import JSZip from 'jszip';
export const OWN='P000000001A',X='P000000002B',Y='P000000003C',SUP='P000000004D';
export const sale=(pin,no,date,net,orig='',od='')=>`${pin||'""'},,KRAMW0001,${date},|${no},ETIMS/TIMS sales,${net},,${orig&&'|'+orig},${od}`;
export const buy=(pin,name,no,date,net,orig='',od='')=>`Local,${pin},${name},${date},|${no},ETIMS/TIMS purchases,,${net},,${orig&&'|'+orig},${od}`;
export async function itaxZip(pin=OWN,x={}){
 const inner=new JSZip(),outer=new JSZip();
 const files={'SEC_B_WITH_VAT_PIN1.CSV':[sale(X,'001','02/12/2026','1000.00'),sale(Y,'002','03/12/2026','500.10')],
  'SEC_B_WITHOUT_PIN_AND_NON-VAT_PIN1.CSV':[sale('','003','04/12/2026','300.00'),sale('','004','05/12/2026','-100.00','003','04/12/2026'),sale('','005','06/12/2026','-50.00','002','03/12/2026')],
  'SEC_B_SELF_SUPPLY1.CSV':[sale(pin,'006','07/12/2026','40.00')],
  'SEC_F_WITH_VAT_PIN1.CSV':[buy(SUP,'Fictional Supplies','A-1','02/12/2026','2000.00'),buy(SUP,'Fictional Supplies','A-2','09/12/2026','-200.00','A-1','02/12/2026'),buy(SUP,'Fictional Supplies','A-3','10/12/2026','-30.00','OLD-9','20/11/2026')],
  'SEC_G_WITH_VAT_PIN1.CSV':[buy(SUP,'Fictional Supplies','G-1','11/12/2026','100.00')],...x};
 for(const [n,rows] of Object.entries(files))if(rows)inner.file(n,rows.join('\n')+'\n');
 outer.file(`VAT3_Return_${pin}.xls`,'not read');outer.file('csv.zip',await inner.generateAsync({type:'uint8array'}));return outer.generateAsync({type:'uint8array'});
}
