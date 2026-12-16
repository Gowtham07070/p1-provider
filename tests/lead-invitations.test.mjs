import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

async function loadMockClient() {
  const source = await readFile(new URL('../services/client.ts', import.meta.url),'utf8');
  const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const calls=[];
  const fakeApi={
    get: async (url,config)=>{calls.push({method:'GET',url,config});return {data:url.includes('/mine')?[]:{id:'invite-1'}};},
    post: async (url,body)=>{calls.push({method:'POST',url,body});return {data:{id:'invite-1',status:'INTERESTED'}};},
  };
  const module={exports:{}};
  vm.runInNewContext(js,{
    module,exports:module.exports,
    require:(name)=>{if(name==='./api')return{api:fakeApi};throw new Error('Unexpected dependency: '+name);},
  });
  return {leads:module.exports.leads,calls};
}

test('provider lead invitation methods match the actual NestJS routes',async()=>{
  const {leads,calls}=await loadMockClient();
  await leads.list();
  await leads.get('invite/1');
  await leads.view('invite-1');
  await leads.interest('invite-1','  Ready  ');
  await leads.decline('invite-1','  Cannot travel  ');
  await leads.clarification('invite-1','  What is the venue?  ');
  assert.deepEqual(calls.map(item=>[item.method,item.url]),[
    ['GET','/inquiries/leads/mine'],
    ['GET','/inquiries/leads/invite%2F1'],
    ['POST','/inquiries/leads/invite-1/view'],
    ['POST','/inquiries/leads/invite-1/interest'],
    ['POST','/inquiries/leads/invite-1/decline'],
    ['POST','/inquiries/leads/invite-1/clarification'],
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[3].body)),{note:'Ready'});
  assert.deepEqual(JSON.parse(JSON.stringify(calls[4].body)),{note:'Cannot travel'});
  assert.deepEqual(JSON.parse(JSON.stringify(calls[5].body)),{note:'What is the venue?'});
});

test('provider screens expose a protected lead flow, confirm state changes and block rapid resubmission',async()=>{
  const [layout,list,detail,enquiries]=await Promise.all([
    readFile(new URL('../app/_layout.tsx',import.meta.url),'utf8'),
    readFile(new URL('../app/leads/index.tsx',import.meta.url),'utf8'),
    readFile(new URL('../app/leads/[id].tsx',import.meta.url),'utf8'),
    readFile(new URL('../app/(tabs)/enquiries.tsx',import.meta.url),'utf8'),
  ]);
  assert.match(layout,/<Stack\.Protected guard=\{!!user\}>[\s\S]*PRIVATE_ROUTES\.map/);
  assert.match(layout,/'leads\/index','leads\/\[id\]'/);
  assert.match(enquiries,/title="Lead invitations"[^\n]*router\.push\('\/leads'/);
  assert.match(list,/leads\.list\(/);
  assert.match(detail,/leads\.get\(/);
  assert.match(detail,/Alert\.alert\(/);
  assert.match(detail,/submitting\.current/);
  assert.match(detail,/Create quotation/);
  assert.match(detail,/expiresAt/);
});
