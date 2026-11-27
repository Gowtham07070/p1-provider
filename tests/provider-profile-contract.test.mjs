import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

async function loadProfileClient() {
  const source=await readFile(new URL('../services/provider-profile.ts',import.meta.url),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const calls=[];
  const fakeApi={
    get:async(path,opts)=>{calls.push({method:'GET',path,opts});return{data:{id:'provider-profile-id',businessName:'Existing Events',city:'Bengaluru'}};},
    patch:async(path,body)=>{calls.push({method:'PATCH',path,body});return{data:{id:'provider-profile-id',businessName:body.businessName}};},
  };
  const module={exports:{}};
  vm.runInNewContext(compiled,{module,exports:module.exports,require:name=>{
    if(name==='./api')return{api:fakeApi};
    throw new Error('Unexpected import '+name);
  }});
  return {client:module.exports.providerProfile,calls};
}
test('provider profile ID is resolved through its authenticated own-profile route, never a user ID',async()=>{
  const {client,calls}=await loadProfileClient();
  const mine=await client.mine();
  const saved=await client.save(mine.id,{businessName:'Updated Events',description:'New description',startingPrice:'10000.00'});
  assert.equal(mine.id,'provider-profile-id');
  assert.equal(saved.businessName,'Updated Events');
  assert.deepEqual(calls.map(c=>[c.method,c.path]),[
    ['GET','/providers/me/location'],
    ['PATCH','/providers/provider-profile-id'],
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[1].body)),{
    businessName:'Updated Events',description:'New description',startingPrice:'10000.00',
  });
});
test('provider form guards against duplicate saves and false verification',async()=>{
  const source=await readFile(new URL('../app/(onboarding)/business.tsx',import.meta.url),'utf8');
  assert.match(source,/savingRef\.current/);
  assert.match(source,/does not verify or publish your business/);
  assert.match(source,/ownerRef\.current/);
  assert.match(source,/Discard unsaved changes/);
});
