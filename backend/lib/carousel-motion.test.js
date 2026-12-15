import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardPosition,cardAppearance,dragProgress,releaseDelta,wrapIndex } from '../../frontend/editorial-motion.js';
test('swipe tracks the pointer and the next card moves toward the center',()=>{
  const progress=dragProgress(-150,300);
  assert.equal(progress,.5);
  assert.equal(cardPosition(0,0,3,progress),-.5);
  assert.equal(cardPosition(1,0,3,progress),.5);
  assert.equal(cardAppearance(0).scale,1);
  assert.ok(cardAppearance(.5).opacity>cardAppearance(1).opacity);
});
test('wraps in both directions without a visible outer jump',()=>{
  assert.equal(cardPosition(2,0,3,-1),0);
  assert.equal(cardPosition(0,2,3,1),0);
  assert.equal(wrapIndex(-1,3),2);
  assert.ok(cardAppearance(1.5).opacity<1e-9);
  assert.ok(cardAppearance(-1.5).opacity<1e-9);
});
test('two pages work both directions, tiny drags snap back and fast swipes advance',()=>{
  assert.equal(cardPosition(1,0,2,-1,-1),0);
  assert.equal(cardPosition(1,0,2,1,1),0);
  assert.equal(releaseDelta(.1,0,150),0);
  assert.equal(releaseDelta(.6,0,150),1);
  assert.equal(releaseDelta(-.1,.9,40),-1);
  assert.equal(releaseDelta(-.1,-.9,40),0);
  assert.equal(releaseDelta(.8,0,0,true),0);
});
