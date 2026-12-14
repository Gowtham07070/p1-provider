import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

const CATALOG={city:'Bengaluru',wholeCityId:'all-bengaluru',areas:[{id:'koramangala',name:'Koramangala',pincode:'560034'}]};
async function client(catalog=CATALOG) {
  const source=await readFile(new URL('../services/provider-management.ts',import.meta.url),'utf8');
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const calls=[];
  const fakeApi={
    get:async(url)=>{calls.push({method:'GET',url});return {data:url==='/service-areas/catalog'?catalog:[{id:'category-1',name:'Decoration'}]};},
    post:async(url,body)=>{calls.push({method:'POST',url,body});return {data:{id:'saved-1',...body}};},
  };
  const module={exports:{}};
  vm.runInNewContext(js,{module,exports:module.exports,require:name=>{
    if(name==='./api')return{api:fakeApi};throw new Error('Unexpected import '+name);
  }});
  return{api:module.exports.providerManagement,calls};
}

test('provider categories, service upsert and areas match real backend endpoints',async()=>{
  const {api,calls}=await client();
  assert.equal((await api.categories())[0].name,'Decoration');
  assert.equal((await api.saveService('provider/1',{categoryId:'category-1',basePrice:'5000.00'})).id,'saved-1');
  assert.equal((await api.addArea('provider/1',{city:'Bengaluru',locality:'HSR Layout'})).id,'saved-1');
  assert.deepEqual(calls.map(c=>[c.method,c.url]),[
    ['GET','/categories'],
    ['POST','/providers/provider%2F1/services'],
    ['POST','/providers/provider%2F1/areas'],
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[1].body)),{categoryId:'category-1',basePrice:'5000.00'});
});
test('a service under Other sends the partner\'s own name with it',async()=>{
  const {api,calls}=await client();
  const saved=await api.saveService('provider-1',{categoryId:'other-1',customName:'Balloon decor'});
  assert.equal(saved.customName,'Balloon decor');
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].body)),{categoryId:'other-1',customName:'Balloon decor'});
});
test('provider coverage form avoids duplicate areas and does not claim public approval',async()=>{
  const screen=await readFile(new URL('../app/(onboarding)/services.tsx',import.meta.url),'utf8');
  assert.match(screen,/isAreaListed\(profile\.areas/);
  assert.match(screen,/savingRef\.current/);
  assert.match(screen,/Customers see it once your business is verified/);
  assert.match(screen,/Services you saved before show here once your business is verified/);
  assert.doesNotMatch(screen,/public endpoint|signed-in provider profile/);
});
test('the area list comes from the server catalogue, and a listed area is sent by its id alone',async()=>{
  const {api,calls}=await client();
  assert.deepEqual(await api.areaCatalog(),CATALOG);
  await api.addArea('provider-1',{areaId:'koramangala'});
  await api.addArea('provider-1',{city:'Bengaluru',locality:'Kodichikkanahalli',pincode:'560076'});
  assert.deepEqual(calls.map(c=>[c.method,c.url]),[['GET','/service-areas/catalog'],['POST','/providers/provider-1/areas'],['POST','/providers/provider-1/areas']]);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[1].body)),{areaId:'koramangala'});
  assert.deepEqual(JSON.parse(JSON.stringify(calls[2].body)),{city:'Bengaluru',locality:'Kodichikkanahalli',pincode:'560076'});
});
test('an area list without pincodes or ids is refused rather than shown',async()=>{
  for(const bad of [null,[],{city:'Bengaluru',wholeCityId:'all',areas:[{id:'x',name:'X',pincode:'56003'}]},{city:'Bengaluru',areas:[]},{city:'Bengaluru',wholeCityId:'all',areas:[{name:'X',pincode:'560034'}]}]){
    const {api}=await client(bad);
    await assert.rejects(api.areaCatalog(),/invalid list of service areas/);
  }
});
test('the coverage form picks areas from a searchable dropdown with Other area, not free-text city fields',async()=>{
  const screen=await readFile(new URL('../app/(onboarding)/services.tsx',import.meta.url),'utf8');
  assert.match(screen,/<SelectField label="Area"[\s\S]*?searchable/);
  assert.match(screen,/label="Pincode"[\s\S]*?keyboardType="number-pad"/);
  assert.doesNotMatch(screen,/label="City"|Locality \(optional\)/);
  assert.match(screen,/areaRequest\(input\)/);
});
