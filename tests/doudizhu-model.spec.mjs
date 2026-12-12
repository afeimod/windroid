import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const ctx=vm.createContext({window:{}});vm.runInContext(readFileSync('app/src/main/assets/www/doudizhu-model.js','utf8'),ctx);
const M=ctx.window.XP.landlordModel;
const cards=ranks=>ranks.map((rank,id)=>({id,rank,suit:rank<16?id%4:-1}));
test('54 distinct cards and seeded deals preserve every card',()=>{
 const a=M.create(123),b=M.create(123);expect(JSON.stringify(a)).toBe(JSON.stringify(b));
 expect(a.hands.map(h=>h.length)).toEqual([17,17,17]);expect(a.kitty).toHaveLength(3);
 expect(new Set([...a.hands.flat(),...a.kitty].map(c=>c.id)).size).toBe(54);
 expect(a.hands.flat().every(c=>c.label)).toBe(true);
});
test('all standard patterns and bomb precedence are recognized',()=>{
 const examples={single:[3],pair:[3,3],triple:[4,4,4],tripleSingle:[4,4,4,5],triplePair:[4,4,4,5,5],straight:[3,4,5,6,7],pairSeq:[3,3,4,4,5,5],airplane:[3,3,3,4,4,4],airplaneSingle:[3,3,3,4,4,4,6,7],airplanePair:[3,3,3,4,4,4,6,6,7,7],fourTwoSingles:[6,6,6,6,7,8],fourTwoPairs:[6,6,6,6,7,7,8,8],bomb:[8,8,8,8],rocket:[16,17]};
 for(const [type,ranks] of Object.entries(examples))expect(M.detect(cards(ranks))?.type).toBe(type);
 expect(M.detect(cards([11,12,13,14,15]))).toBeNull();expect(M.detect(cards([3,3,4]))).toBeNull();
 expect(M.beats(cards([9,9,9,9]),M.detect(cards([17])))).toBe(true);
 expect(M.beats(cards([16,17]),M.detect(cards([15,15,15,15])))).toBe(true);
 expect(M.beats(cards([3,3]),M.detect(cards([4])))).toBe(false);
});
test('highest bid gets kitty, bid must increase, and all-pass actually redeals',()=>{
 const s=M.create(7);expect(M.bid(s,0,1)).toBe(true);expect(M.bid(s,1,1)).toBe(false);expect(M.bid(s,1,2)).toBe(true);expect(M.bid(s,2,0)).toBe(true);expect(s.landlord).toBe(1);expect(s.hands[1]).toHaveLength(20);expect(s.multiplier).toBe(2);
 const r=M.create(7),old=r.hands[0].map(c=>c.id).join(',');M.bid(r,0,0);M.bid(r,1,0);M.bid(r,2,0);expect(r.phase).toBe('bidding');expect(r.redeals).toBe(1);expect(r.hands[0].map(c=>c.id).join(',')).not.toBe(old);
});
test('invalid plays do not mutate state; two passes restore lead',()=>{
 const s=M.create(11);M.bid(s,0,3);const before=JSON.stringify(s);expect(M.play(s,0,[999])).toBe(false);expect(JSON.stringify(s)).toBe(before);
 const ids=M.hint(s,0),unchanged=JSON.stringify(s);expect(ids.length).toBeGreaterThan(0);expect(JSON.stringify(s)).toBe(unchanged);expect(M.play(s,0,ids)).toBe(true);expect(M.pass(s,1)).toBe(true);expect(M.pass(s,2)).toBe(true);expect(s.current).toBe(0);expect(s.last).toBeNull();
});
test('downstream farmer takes cheap control instead of passing every teammate play',()=>{
 const s=M.create(1);s.phase='playing';s.landlord=0;s.current=2;
 s.hands=[cards([3,4,5]),cards([8,9,10,11]),cards([6,6,9,12])];
 s.last={player:1,cards:cards([5,5]),pattern:M.detect(cards([5,5]))};s.lastPlayer=1;
 const action=M.aiTurn(s);expect(action.kind).toBe('play');expect(s.last.player).toBe(2);expect(s.last.pattern.rank).toBe(6);
});
test('farmer still protects a teammate close to winning but can finish its own hand',()=>{
 const s=M.create(1);s.phase='playing';s.landlord=0;s.current=2;
 s.hands=[cards([3,4,5]),cards([8]),cards([6,6,9])];
 s.last={player:1,cards:cards([5,5]),pattern:M.detect(cards([5,5]))};s.lastPlayer=1;
 expect(M.aiTurn(s).kind).toBe('pass');
 s.current=2;s.hands[2]=cards([6,6]);expect(M.aiTurn(s).kind).toBe('play');expect(s.winner).toBe(2);
});
test('robots play 25 complete legal games without stalled turns and scores sum to zero',()=>{
 for(let seed=1;seed<=25;seed++){
  const s=M.create(seed);let turns=0;
  while(s.phase!=='ended'&&turns++<600){const before=JSON.stringify(s);expect(M.aiTurn(s)).not.toBeNull();expect(JSON.stringify(s)).not.toBe(before);}
  expect(s.phase,`seed ${seed} stalled`).toBe('ended');expect(s.scores.reduce((a,b)=>a+b,0)).toBe(0);
  const played=s.history.filter(x=>x.kind==='play').flatMap(x=>x.cards),remaining=s.hands.flat().map(x=>x.id);
  expect(new Set([...played,...remaining]).size).toBe(54);expect(played.length+remaining.length).toBe(54);
 }
});
