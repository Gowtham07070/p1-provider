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
    delete:async(url)=>{calls.push({method:'DELETE',url});return {data:{removed:true}};},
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
  // Areas are managed on the Location and areas screen, through the ServiceAreas component.
  const areas=await readFile(new URL('../components/ServiceAreas.tsx',import.meta.url),'utf8');
  assert.match(areas,/isAreaListed\(profile\.areas/);
  assert.match(areas,/savingRef\.current/);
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
  const [list,search]=await Promise.all(['ServiceAreas','AreaSearch'].map(name=>readFile(new URL(`../components/${name}.tsx`,import.meta.url),'utf8')));
  const screen=list+search;
  // Several areas are ticked at once from the searchable list; each is sent by its id.
  // Areas are found with the search box (no separate "Browse all areas" list).
  assert.match(screen,/placeholder="Search area or pincode"/);
  assert.doesNotMatch(screen,/<MultiSelectField|Browse all areas/);
  assert.match(screen,/areaRequest\(\{ ?choice, catalog, name: '', pincode: '' ?\}\)/);
  assert.match(screen,/label="Pincode"[\s\S]*?keyboardType="number-pad"/);
  assert.doesNotMatch(screen,/label="City"|Locality \(optional\)/);
  assert.match(screen,/areaRequest\(input\)/);
  // The Location and areas screen shows it.
  const location=await readFile(new URL('../app/(onboarding)/location.tsx',import.meta.url),'utf8');
  assert.match(location,/<ServiceAreas profile=\{profile\} onProfile=\{setProfile\}/);
});

test('an area the business serves can be removed, and the screen offers it on each area',async()=>{
  const {api,calls}=await client();
  await api.removeArea('provider-1','area 7');
  assert.deepEqual(calls.map(c=>[c.method,c.url]),[['DELETE','/providers/provider-1/areas/area%207']]);
  const screen=await readFile(new URL('../components/ServiceAreas.tsx',import.meta.url),'utf8');
  assert.match(screen,/providerManagement\.removeArea\(profile\.id, ?area\.id\)/);
  // An area Keystone already lists (409) counts as added rather than failing the batch.
  assert.match(screen,/statusOf\(cause\) ?=== ?409/);
});
test('services are chosen several at a time, each with its own price',async()=>{
  const screen=await readFile(new URL('../app/(onboarding)/services.tsx',import.meta.url),'utf8');
  assert.match(screen,/<MultiSelectField label="Services"[^>]*values=\{selected\}/);
  assert.match(screen,/basePrice:\(prices\[category\.id\]\?\?''\)\.trim\(\)/);
});
test('Location and service areas: the address has its own Update button, areas show as removable chips and confirm each change',async()=>{
  const [screen,areas]=await Promise.all(['../app/(onboarding)/location.tsx','../components/ServiceAreas.tsx'].map(path=>readFile(new URL(path,import.meta.url),'utf8')));
  assert.match(screen,/title: 'Location and service areas'/);
  // The buttons sit in the fixed bottom bar.
  assert.match(screen,/footer=\{footer\}/);
  // The tabs name each step, so the pages repeat no heading and the header has no "Step 1 of 2" line.
  assert.doesNotMatch(screen,/<SectionHeading|Step 1 of 2|Step 2 of 2/);
  assert.match(areas,/accessibilityLabel=\{`Remove \$\{servedAreaLabel\(area\)\}`\}/);
  // A quiet one-line empty state, and the whole city as a switch that hides single-area tools when on.
  assert.match(areas,/No areas yet\. Customers find you only in the areas you add below\./);
  assert.match(areas,/accessibilityRole="switch"/);
  assert.match(areas,/\{cityOn \? \(/);
  assert.match(areas,/setNotice\(`Removed \$\{servedAreaLabel\(area\)\}`\)/);
});
test('the area picker works like a services app: your areas, a search page with tick rows, suggestions and the whole city',async()=>{
  const areas=await readFile(new URL('../components/ServiceAreas.tsx',import.meta.url),'utf8');
  assert.match(areas,/onPress=\{\(\) => setFinding\('search'\)\}/);
  assert.match(areas,/accessibilityRole="checkbox"/);
  assert.match(areas,/suggestionsFor\(catalog, homePincode, profile\.areas, areaChoices\)/);
  assert.match(areas,/Serve all of \{catalog\.city\}/);
  const {suggestedAreas}=await import('../services/area-choice.mjs');
  const catalog={city:'Bengaluru',wholeCityId:'bengaluru',areas:[{id:'k',name:'Koramangala',pincode:'560034'},{id:'k1',name:'Koramangala 1st Block',pincode:'560034'},{id:'i',name:'Indiranagar',pincode:'560038'},{id:'b',name:'Banashankari',pincode:'560070'},{id:'d',name:'Domlur',pincode:'560071'}]};
  // Same pincode as the business first (really next door), then popular areas; served ones left out. Never "nearest pincode number".
  assert.deepEqual(suggestedAreas(catalog,'560034',[{city:'Bengaluru',locality:'Koramangala'}],3).map(a=>a.name),['Koramangala 1st Block','Indiranagar','Banashankari']);
  assert.deepEqual(suggestedAreas(catalog,'560071',[],2).map(a=>a.name),['Domlur','Koramangala']);
});
test('saved and picked areas stay compact: short chips, the first eight then "+N more"',async()=>{
  const areas=await readFile(new URL('../components/ServiceAreas.tsx',import.meta.url),'utf8');
  assert.match(areas,/const COLLAPSED_AREAS = 8;/);
  assert.match(areas,/\(showAll \? served : served\.slice\(0, COLLAPSED_AREAS\)\)/);
  assert.match(areas,/`\+\$\{served\.length - COLLAPSED_AREAS\} more`/);
  assert.match(areas,/\(showAllPicked \? pendingAreas : pendingAreas\.slice\(0, COLLAPSED_AREAS\)\)/);
  // Chips show the name only; the full name with pincode is still read out and shown when removing.
  assert.match(areas,/\{shortAreaLabel\(area\)\}/);
  assert.match(areas,/accessibilityLabel=\{`Remove \$\{servedAreaLabel\(area\)\}`\}/);
});
test('picking a suggested area brings the areas next to it into the suggestions, right after it',async()=>{
  const {AREA_NEIGHBOURS,relatedAreas,suggestionsFor}=await import('../services/area-choice.mjs');
  const catalog={city:'Bengaluru',wholeCityId:'all-bengaluru',areas:[
    {id:'k',name:'Koramangala',pincode:'560034'},{id:'k1',name:'Koramangala 1st Block',pincode:'560034'},{id:'h',name:'HSR Layout',pincode:'560102'},
    {id:'e',name:'Ejipura',pincode:'560047'},{id:'i',name:'Indiranagar',pincode:'560038'},{id:'j',name:'J P Nagar',pincode:'560078'},{id:'j3',name:'JP Nagar 3rd Phase',pincode:'560078'}]};
  // Blocks or phases of the same name first, then known neighbours.
  assert.deepEqual(relatedAreas(catalog,catalog.areas[0]).map(a=>a.name),['Koramangala 1st Block','HSR Layout','Ejipura']);
  assert.deepEqual(relatedAreas(catalog,catalog.areas[5]).map(a=>a.name),['JP Nagar 3rd Phase']);
  const before=suggestionsFor(catalog,'',[],[]).map(a=>a.name);
  const after=suggestionsFor(catalog,'',[],['k']).map(a=>a.name);
  assert.ok(!before.includes('Koramangala 1st Block'));
  assert.deepEqual(after.slice(after.indexOf('Koramangala'),after.indexOf('Koramangala')+3),['Koramangala','Koramangala 1st Block','Ejipura']);
  // Served areas never come back as suggestions.
  assert.ok(!suggestionsFor(catalog,'',[{city:'Bengaluru',locality:'Ejipura'}],['k']).some(a=>a.name==='Ejipura'));
  // Every neighbour named is a real catalogue area (checked against the backend's list).
  const backend=await readFile(new URL('../../keystone-backend/src/services/providers/service-area-catalog.ts',import.meta.url),'utf8').catch(()=>null);
  if(backend)for(const [name,next] of Object.entries(AREA_NEIGHBOURS))for(const item of [name,...next])assert.ok(backend.includes(`['${item}',`),`${item} is not in the area catalogue`);
  const areas=await readFile(new URL('../components/ServiceAreas.tsx',import.meta.url),'utf8');
  assert.match(areas,/suggestionsFor\(catalog, homePincode, profile\.areas, areaChoices\)/);
});
test('"Serve all of Bengaluru" sits at the top of Add areas, above the search',async()=>{
  const areas=await readFile(new URL('../components/ServiceAreas.tsx',import.meta.url),'utf8');
  const at=mark=>areas.indexOf(mark);
  assert.ok(at('>Add areas</Text>')<at('Serve all of {catalog.city}'));
  assert.ok(at('Serve all of {catalog.city}')<at('accessibilityLabel="Search area or pincode"'));
});
test('typing an area never happens inside the service areas page, where the keyboard would cover the results',async()=>{
  const [page,search]=await Promise.all(['ServiceAreas','AreaSearch'].map(name=>readFile(new URL(`../components/${name}.tsx`,import.meta.url),'utf8')));
  assert.doesNotMatch(page,/<Field\b|<TextInput\b/);
  assert.match(page,/<AreaSearch visible=\{finding !== null\}/);
  // On the search page the box is above the results, and the Save bar is below them, lifted onto the keyboard.
  assert.match(search,/<KeyboardAvoidingView behavior=\{keyboardBehavior\('modal'\)\}/);
  assert.ok(search.indexOf('label="Search areas"')<search.indexOf('<FlatList'));
  assert.ok(search.indexOf('<FlatList')<search.indexOf('`Save ${picked.length} areas`'));
  // The first tap ticks a row instead of only closing the keyboard.
  assert.match(search,/keyboardShouldPersistTaps="handled"\n\s*keyboardDismissMode="on-drag"/);
});
test('a search that finds nothing fills in the new area: digits as the pincode, anything else as the name',async()=>{
  const {newAreaFrom}=await import('../services/area-choice.mjs');
  assert.deepEqual(newAreaFrom('  Kodichikkanahalli  Main '),{name:'Kodichikkanahalli Main',pincode:''});
  assert.deepEqual(newAreaFrom('560 076'),{name:'',pincode:'560076'});
  assert.deepEqual(newAreaFrom(''),{name:'',pincode:''});
});
