import test from 'node:test';
import assert from 'node:assert/strict';
import {openingTbBlocks,OPENING_TB_MESSAGE} from '../supabase/functions/staff-workspace-v12/opening-tb-gate-rules.mjs';
test('ledger-based service without a posted opening TB is blocked',()=>assert.equal(openingTbBlocks({needsOpeningTb:true,clientStatus:'Pending',openingPosted:false,kind:'Adjustment'}),true));
test('posted opening TB clears the gate',()=>assert.equal(openingTbBlocks({needsOpeningTb:true,clientStatus:'Pending',openingPosted:true,kind:'Adjustment'}),false));
test('services without the flag are never blocked',()=>assert.equal(openingTbBlocks({needsOpeningTb:false,clientStatus:'Pending',openingPosted:false,kind:'Payroll'}),false));
test('No opening balances exemption clears the gate',()=>assert.equal(openingTbBlocks({needsOpeningTb:true,clientStatus:'No opening balances',openingPosted:false,kind:'Adjustment'}),false));
test('the opening journal itself is not blocked',()=>assert.equal(openingTbBlocks({needsOpeningTb:true,clientStatus:'Pending',openingPosted:false,kind:'Opening'}),false));
test('message is the agreed wording',()=>assert.equal(OPENING_TB_MESSAGE,'Opening Trial Balance required before posting transactions for this service.'));
