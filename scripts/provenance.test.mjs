import test from 'node:test';
import assert from 'node:assert/strict';
import {bind,create,verify,stamp} from './provenance.mjs';
const a='a'.repeat(40),b='b'.repeat(40);
const env={GITHUB_SHA:a,GITHUB_REPOSITORY:'owner/repo',GITHUB_RUN_ID:'92',GITHUB_RUN_ATTEMPT:'2',GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/tags/v1.0.0',RECEIPT_TESTS_RESULT:'success',RECEIPT_RUNTIME_RESULT:'success',RECEIPT_TESTS_STAMP:a+':92:2',RECEIPT_RUNTIME_STAMP:a+':92:2'};
const receipt=JSON.stringify(create('release',bind(env),env))+'\n';
test('exact release accepted',()=>verify(receipt,'release',bind(env),env));
for(const [field,value] of [['RECEIPT_TESTS_RESULT','skipped'],['RECEIPT_TESTS_RESULT','cancelled'],['RECEIPT_TESTS_RESULT','neutral'],['RECEIPT_TESTS_RESULT','failure'],['RECEIPT_RUNTIME_RESULT',undefined],['RECEIPT_TESTS_STAMP',b+':92:2'],['RECEIPT_RUNTIME_STAMP',a+':91:2'],['RECEIPT_RUNTIME_STAMP',a+':92:1'],['RECEIPT_RUNTIME_STAMP',undefined],['GITHUB_RUN_ID','93'],['GITHUB_RUN_ATTEMPT','3'],['GITHUB_REPOSITORY','other/repo'],['GITHUB_REF','refs/heads/main']])
 test('reject '+field+'='+value,()=>{const v={...env,[field]:value};assert.throws(()=>verify(receipt,'release',bind(v),v))});
for(const [name,mutate] of [['duplicate',s=>s.replace('{','{"schema":1,')],['malformed',()=>'{'],['missing job',s=>s.replace(',"runtime"','')],['extra job',s=>s.replace('"runtime"]','"runtime","other"]')]])
 test('reject '+name+' receipt',()=>assert.throws(()=>verify(mutate(receipt),'release',bind(env),env)));
test('PR receipt binds actual merge SHA and separate head',()=>{
 const p={...env,GITHUB_EVENT_NAME:'pull_request',GITHUB_REF:'refs/pull/42/merge',RECEIPT_PR_HEAD:b,RECEIPT_LINUX_RESULT:'success',RECEIPT_WINDOWS_RESULT:'success',RECEIPT_LINUX_STAMP:a+':92:2',RECEIPT_WINDOWS_STAMP:a+':92:2'};
 const id=bind(p);const r=create('ci',id,p);assert.equal(r.commit,a);assert.equal(r.prHead,b);
 assert.throws(()=>stamp(id,b));assert.throws(()=>create('release',id,p));
});
test('runtime requires both independent jobs for this attempt',()=>{
 const p={...env,RECEIPT_NATIVE_RESULT:'success',RECEIPT_GEMINI_RESULT:'success',RECEIPT_NATIVE_STAMP:a+':92:2',RECEIPT_GEMINI_STAMP:a+':92:2'};
 const id=bind(p);assert.doesNotThrow(()=>create('runtime',id,p));assert.throws(()=>create('runtime',id,{...p,RECEIPT_GEMINI_STAMP:a+':92:1'}));
});
