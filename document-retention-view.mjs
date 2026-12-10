// Plain-language retention note for a document row. Pure function, no page access.
export function retentionNote(d,shortDate=v=>String(v||'').slice(0,10)){
 if(d.file_removed_at)return `<small>Stored copy removed ${shortDate(d.file_removed_at)} after mapping. Record and mapped rows kept.</small>`;
 if(d.retention_class==='PERMANENT'&&d.keep_until)return `<small>Kept until ${shortDate(d.keep_until)} · cannot be deleted · update by uploading a new version</small>`;
 if(d.retention_class==='TRANSIENT'&&d.category==='Import Sources'&&d.import_purpose!=='Opening TB')return '<small>Temporary storage — the file is removed after mapping is finished and the return is locked.</small>';
 return '';
}
