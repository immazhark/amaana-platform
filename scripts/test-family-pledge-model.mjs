import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFamilyPledge } from './family-pledge-model.mjs';
const group = 'synthetic-family-a';
const member = n => ({ id: `synthetic-member-${n}`, group, revision: 1, consent: 'granted', expiresAt: 2000, pledgePaise: 100*n });
const plan = () => ({ group, revision: 1, state: 'planning', members: [1,2,3,4,5].map(member) });
const request = () => ({ group, revision: 1, member: 'synthetic-member-1', now: 1000 });
const run = (p = plan(), r = request()) => evaluateFamilyPledge(p,r);
const deny = { outcome: 'unavailable' };
test('self view and unanimous consent group pledge summary never enable collection',()=>{
 assert.deepEqual(run(),{outcome:'synthetic-plan',ownPledgePaise:100,report:{plannedPaise:1500,participants:5},collectionAllowed:false});
});
test('member sees only own pledge plus permitted aggregate; no identifiers in response',()=>{
 const v=run(plan(),{...request(),member:'synthetic-member-2'});
 assert.equal(v.ownPledgePaise,200);assert.equal(JSON.stringify(v).includes('synthetic-member'),false);
 assert.deepEqual(v.report,{plannedPaise:1500,participants:5});
});
test('wrong group, unknown member, stale revision, expired or revoked own consent deny identically',()=>{
 for(const r of [{...request(),group:'synthetic-family-b'},{...request(),member:'synthetic-member-9'},{...request(),revision:2},{...request(),now:2000}])assert.deepEqual(run(plan(),r),deny);
 const p=plan();p.members[0].consent='withdrawn';assert.deepEqual(run(p),deny);
});
test('withdrawn, pending, expired, or stale other consent withholds whole report',()=>{
 for(const edit of [{consent:'withdrawn'},{consent:'pending'},{expiresAt:1000},{revision:2}]){const p=plan();Object.assign(p.members[1],edit);assert.deepEqual(run(p),{outcome:'synthetic-plan',ownPledgePaise:100,report:null,collectionAllowed:false});}
});
test('small groups never reveal aggregate or member counts',()=>{const p=plan();p.members=p.members.slice(0,4);assert.deepEqual(run(p),{outcome:'synthetic-plan',ownPledgePaise:100,report:null,collectionAllowed:false});});
test('closed and cancelled plans withhold all data',()=>{for(const state of ['closed','cancelled','paid'])assert.deepEqual(run({...plan(),state}),deny);});
test('duplicates, foreign group, real identifiers, private fields and wrong shapes fail closed',()=>{
 for(const change of [{id:'synthetic-member-1'},{group:'synthetic-family-b'},{id:'member-live-1'},{email:'private@example.invalid'},{pledgePaise:'100'}]){const p=plan();Object.assign(p.members[1],change);assert.deepEqual(run(p),deny);}
 assert.deepEqual(run({...plan(),collectionAllowed:true}),deny);assert.deepEqual(run(plan(),{...request(),email:'private@example.invalid'}),deny);
});
test('negative, fractional, infinite and unsafe pledge inputs or aggregate fail closed',()=>{
 for(const pledgePaise of [-1,0.1,Infinity,NaN,Number.MAX_SAFE_INTEGER+1]){const p=plan();p.members[1].pledgePaise=pledgePaise;assert.deepEqual(run(p),deny);}
 const p=plan();p.members[1].pledgePaise=Number.MAX_SAFE_INTEGER;assert.deepEqual(run(p),deny);
});
test('accessors, hidden fields, sparse arrays and custom prototypes are denied without invoking accessors',()=>{
 let calls=0;const p=plan();Object.defineProperty(p.members[1],'pledgePaise',{enumerable:true,get(){calls++;return 200;}});assert.deepEqual(run(p),deny);assert.equal(calls,0);
 const hidden=plan();Object.defineProperty(hidden.members[1],'private',{value:'secret'});assert.deepEqual(run(hidden),deny);
 const sparse=plan();delete sparse.members[1];assert.deepEqual(run(sparse),deny);
 assert.deepEqual(run(Object.assign(Object.create(null),plan())),deny);
});
test('bounded immutable results and order invariance',()=>{
 const p=plan();p.members.reverse();p.members.forEach(Object.freeze);Object.freeze(p.members);Object.freeze(p);const v=run(p);assert.equal(Object.isFrozen(v),true);assert.equal(Object.isFrozen(v.report),true);assert.deepEqual(v,run());
 const huge=plan();huge.members=Array.from({length:101},(_,i)=>member(i+1));assert.deepEqual(run(huge),deny);
});
