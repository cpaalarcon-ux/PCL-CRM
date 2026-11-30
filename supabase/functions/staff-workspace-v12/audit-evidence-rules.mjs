const key=value=>String(value??'').normalize('NFKD').toUpperCase().replace(/[^A-Z0-9]+/g,'-').replace(/^-|-$/g,'');
const location=value=>/^\d+$/.test(value)?value.padStart(2,'0'):key(value);

export function auditLocationRef(name,endsOn,box,file){
 const year=endsOn instanceof Date?endsOn.getUTCFullYear():String(endsOn).slice(0,4);
 const client=key(name).split('-')[0].slice(0,16)||'CLIENT';
 return `AUD-${client}-${year}-BOX${location(box)}-FILE${location(file)}`;
}

export function auditEvidenceIssue(row){
 const physical=row.evidence_storage==='Physical'||row.evidence_storage==='Both';
 const digital=row.evidence_storage==='Digital'||row.evidence_storage==='Both';
 if(physical&&(!row.evidence_box_ref?.trim()||!row.evidence_file_ref?.trim()))return 'Record both the box and file references for physical audit evidence.';
 if(digital&&!row.evidence_document_id)return 'Link the digital working-paper document for this audit engagement.';
 return '';
}
