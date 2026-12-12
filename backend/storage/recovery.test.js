import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverMigration} from './recovery.js';
const asset={id:186,operation_id:11,destination:'coritan',provider:'github',object_key:'PDFs/test.pdf',sha256:'a'.repeat(64)};
function fake(responses){const calls=[];const sql=async(parts,...values)=>{calls.push({query:parts.join('?'),values});return responses.shift()??[];};return {sql,calls};}
test('empty queue does not read or write',async()=>{const f=fake([[]]);assert.deepEqual(await recoverMigration(f.sql,{verify:()=>assert.fail()}),{queued:0});assert.equal(f.calls.length,1);});
test('verified source is queued once',async()=>{const f=fake([[asset],[{id:12}]]);let verified=false;const result=await recoverMigration(f.sql,{verify:async a=>{assert.equal(a,asset);verified=true;}});assert.ok(verified);assert.deepEqual(result,{queued:1,operationId:12});assert.match(f.calls[0].query,/storage_upload_reservations/);assert.match(f.calls[0].query,/count\(\*\)/);assert.match(f.calls[1].query,/ON CONFLICT DO NOTHING/);});
test('integrity failure prevents queue insertion',async()=>{const f=fake([[asset]]);await assert.rejects(recoverMigration(f.sql,{verify:async()=>{throw Error('Content integrity mismatch');}}),/integrity/);assert.equal(f.calls.length,1);});
test('concurrent insertion produces no duplicate operation',async()=>{const f=fake([[asset],[]]);assert.deepEqual(await recoverMigration(f.sql,{verify:async()=>{}}),{queued:0,operationId:null});});
