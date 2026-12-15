import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CAROUSEL } from '../../frontend/editorial-config.js';
import { validateCarousel } from './carousel-config.js';
const draft=()=>structuredClone(DEFAULT_CAROUSEL);
test('defaults and reordered pages are valid',()=>{
  const c=draft();c.slides.reverse();
  assert.deepEqual(validateCarousel(c),c);
});
test('rejects duplicates, missing pages and an entirely disabled carousel',()=>{
  let c=draft();c.slides[1].id=c.slides[0].id;assert.throws(()=>validateCarousel(c));
  c=draft();c.slides.pop();assert.throws(()=>validateCarousel(c));
  c=draft();c.slides.forEach(s=>s.enabled=false);assert.throws(()=>validateCarousel(c));
});
test('rejects unsafe image protocols and allows site paths and HTTPS',()=>{
  for(const url of ['javascript:alert(1)','data:image/svg+xml,foo','//evil.test/x','/\\evil.test/x','http://example.org/photo.jpg']){
    const c=draft();c.authors[0].photo=url;assert.throws(()=>validateCarousel(c));
  }
  const c=draft();c.authors[0].photo='https://example.org/photo.jpg';c.slides[0].background='/img/bg.jpg';
  assert.deepEqual(validateCarousel(c),c);
});
test('enforces author limits, required fields and uniqueness',()=>{
  let c=draft();c.authors[0].name=' ';assert.throws(()=>validateCarousel(c));
  c=draft();c.authors.push(c.authors[0]);assert.throws(()=>validateCarousel(c));
  c=draft();c.authors[0].bio='x'.repeat(1801);assert.throws(()=>validateCarousel(c));
  c=draft();c.authors=Array.from({length:41},(_,i)=>({...c.authors[0],name:String(i)}));assert.throws(()=>validateCarousel(c));
});
