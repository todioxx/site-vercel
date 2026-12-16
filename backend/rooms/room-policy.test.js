import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateRoom,canEnterRoom,canEditRoom,setRoomGuest} from './room-policy.js';
test('one deterministic private room per owner, closed by default',()=>{const r=createPrivateRoom('a');assert.equal(r.id,createPrivateRoom('a').id);assert.equal(canEnterRoom(r,'b'),false);assert.equal(canEnterRoom(r,'a'),true);});
test('only owner grants and revokes access',()=>{let r=createPrivateRoom('a');assert.throws(()=>setRoomGuest(r,'b','c',true));r=setRoomGuest(r,'a','b',true);assert.equal(canEnterRoom(r,'b'),true);assert.equal(canEditRoom(r,'b'),false);r=setRoomGuest(r,'a','b',false);assert.equal(canEnterRoom(r,'b'),false);});
