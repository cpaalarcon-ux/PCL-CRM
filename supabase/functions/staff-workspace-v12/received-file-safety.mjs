// Checks on a file a client sent, before staff can open or keep it. This refuses files that can run something. It is not an antivirus and
// does not claim to be: a file that passes can still be harmful, so it is opened with the same care as any file from outside.
import {fail} from './validation.mjs';
import {checkFinalPdf} from './pdf-safety.mjs';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const INSIDE_ZIP = /\.(pdf|csv|xlsx|docx|png|jpe?g|txt|xml|json)$/i;
const RUNS = /(^|\/)(vbaProject[^/]*\.bin|vbaData\.xml|oleObject[^/]*\.bin)$|(^|\/)(activeX|macrosheets|dialogsheets)\//i;

// Returns {checked:false, note} for a password-protected PDF (M-Pesa and bank statements often are), which nothing can look inside.
export async function checkReceivedFile(file, {pdf, zip}) {
 if (file.mime === 'application/pdf') {
  try { await checkFinalPdf(file.bytes, pdf); }
  catch (e) {
   const m = String(e?.message);
   if (/password protected/.test(m)) return {checked: false, note: 'password protected, so Nexus could not check it'};
   fail(400, /could not be read|no pages/.test(m) ? 'This PDF could not be read, so it was not opened. Ask the sender to send it again.' : 'This PDF contains a script, an attachment or an automatic action, so it was not opened. Ask the sender for a plain PDF.');
  }
  return {checked: true};
 }
 if (![DOCX, XLSX, 'application/zip'].includes(file.mime)) return {checked: true};
 let box;
 try { box = await zip.loadAsync(file.bytes); }
 catch { fail(400, 'This file is damaged or has a password, so it was not opened. Ask the sender to send it again without a password.'); }
 const entries = Object.values(box.files).filter(f => !f.dir);
 if (file.mime === 'application/zip') {
  const bad = entries.find(f => !INSIDE_ZIP.test(f.name));
  if (!entries.length || entries.length > 500 || bad) fail(400, 'This ZIP holds a type of file that Nexus does not open. Ask the sender for PDF, Word, Excel, CSV or photo files.');
  return {checked: true};
 }
 if (!box.file(file.mime === DOCX ? 'word/document.xml' : 'xl/workbook.xml')) fail(400, 'This is not a valid Word or Excel file, so it was not opened.');
 const types = box.file('[Content_Types].xml'), links = box.file('word/_rels/settings.xml.rels'), read = async f => f && f._data?.uncompressedSize < 1048576 ? f.async('string') : f ? 'macroEnabled' : '';
 if (entries.some(f => RUNS.test(f.name)) || /macroEnabled/i.test(await read(types)) || /attachedTemplate[^>]*TargetMode="External"|TargetMode="External"[^>]*attachedTemplate|macroEnabled/i.test(await read(links)))
  fail(400, 'This Word or Excel file contains a macro or something else that can run, so it was not opened. Ask the sender for a plain copy or a PDF.');
 return {checked: true};
}
