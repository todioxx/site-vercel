import test from 'node:test';
import assert from 'node:assert/strict';
import {validKey,signS3} from './providers/s3.js';
import {pdfReference} from './manager.js';
const hash='a'.repeat(64), suffix='b'.repeat(32);
const legacy='PDFs/'+hash+'.pdf', unique='PDFs/'+hash+'-'+suffix+'.pdf';
const base='https://site-vercel-vert.vercel.app/api/pdf-file?key=';
test('legacy and unique keys accepted; malformed keys rejected',()=>{
 for(const key of [legacy,unique]) assert.equal(validKey(key),true);
 for(const key of [unique+'/extra','../'+legacy,'PDFs/'+hash+'-short.pdf']) assert.equal(validKey(key),false);
});
test('canonical B2 references and legacy Coritan references',()=>{
 for(const key of [legacy,unique]) assert.deepEqual(pdfReference(base+encodeURIComponent(key)),{provider:'backblaze',key});
 assert.equal(pdfReference(base+encodeURIComponent(unique)+'&provider=coritan'),null);
 assert.deepEqual(pdfReference(base+encodeURIComponent(legacy)+'&provider=coritan'),{provider:'coritan',key:legacy});
});
test('B2 unique PUT omits unsupported condition; Coritan signs condition',()=>{
 const cfg={endpoint:'https://s3.example.com',expectedHost:'s3.example.com',region:'test',bucket:'test',id:'fake',secret:'fake'};
 const b2=new URL(signS3(cfg,'PUT',unique,60));
 const coritan=new URL(signS3(cfg,'PUT',legacy,60,new Date(),null,true));
 assert.equal(b2.searchParams.get('X-Amz-SignedHeaders'),'content-type;host');
 assert.equal(coritan.searchParams.get('X-Amz-SignedHeaders'),'content-type;host;if-none-match');
});
