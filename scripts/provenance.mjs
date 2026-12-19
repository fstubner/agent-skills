import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const sha=/^[a-f0-9]{40}$/;
const decimal=/^[1-9][0-9]*$/;
const policies=Object.freeze({
  ci:['tests','linux','windows'],
  runtime:['native','gemini'],
  release:['tests','runtime']
});
export function bind(env=process.env) {
  const {GITHUB_SHA:commit,GITHUB_REPOSITORY:repository,GITHUB_RUN_ID:run,GITHUB_RUN_ATTEMPT:attempt,GITHUB_EVENT_NAME:event,GITHUB_REF:ref,RECEIPT_PR_HEAD:head=''}=env;
  if(!sha.test(commit??'')||!decimal.test(run??'')||!decimal.test(attempt??'')||! /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository??'')) throw Error('missing or malformed CI identity');
  if(event==='pull_request'){
    if(!/^refs\/pull\/[1-9][0-9]*\/merge$/.test(ref??'')||!sha.test(head)) throw Error('invalid PR merge identity');
  } else if(!['push','workflow_dispatch','schedule'].includes(event)||head||!/^refs\/(heads|tags)\/.+/.test(ref??'')) throw Error('unsupported event or ref');
  return {repository,commit,run,attempt,event,ref,prHead:head||null};
}
export function stamp(identity,checked) {
  if(checked!==identity.commit) throw Error('checked-out commit differs from run commit');
  return [identity.commit,identity.run,identity.attempt].join(':');
}
export function create(policy,identity,env=process.env) {
  if(!Object.hasOwn(policies,policy)) throw Error('unknown receipt policy');
  if(policy==='release'&&(identity.event!=='push'||!identity.ref.startsWith('refs/tags/v'))) throw Error('release evidence must belong to a tag push');
  const required=policies[policy], expected=stamp(identity,identity.commit);
  for(const name of required){
    const upper=name.toUpperCase();
    if(env['RECEIPT_'+upper+'_RESULT']!=='success') throw Error(name+' did not succeed');
    if(env['RECEIPT_'+upper+'_STAMP']!==expected) throw Error(name+' missing, stale or conflicting evidence');
  }
  return {schema:1,policy,...identity,jobs:required};
}
export function verify(raw,policy,identity,env=process.env) {
  if(typeof raw!=='string'||raw.length>4096) throw Error('invalid receipt size');
  const expected=JSON.stringify(create(policy,identity,env))+'\n';
  if(raw!==expected) throw Error('receipt differs from exact current run and required jobs');
}
function cli(){
  const [cmd,policy,arg]=process.argv.slice(2), env=process.env, ctx=bind(env);
  if(cmd==='stamp'&&['linux','windows','native','gemini','gate'].includes(policy)&&arg){
    appendFileSync(env.GITHUB_OUTPUT,policy+'='+stamp(ctx,arg)+'\n');
  } else if(cmd==='emit'&&arg) {
    writeFileSync(arg,JSON.stringify(create(policy,ctx,env))+'\n',{flag:'wx'});
    if(env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT,'gate='+stamp(ctx,ctx.commit)+'\n');
  } else if(cmd==='verify'&&arg){
    verify(readFileSync(arg,'utf8'),policy,ctx,env);
  } else throw Error('expected stamp, emit or verify with exact policy/path');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{cli()}catch(e){console.error('CI receipt: '+e.message);process.exitCode=1}
}
