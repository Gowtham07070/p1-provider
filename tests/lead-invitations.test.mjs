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
  const [layout,list,detail,enquiries,dashboard]=await Promise.all([
    readFile(new URL('../app/_layout.tsx',import.meta.url),'utf8'),
    readFile(new URL('../app/leads/index.tsx',import.meta.url),'utf8'),
    readFile(new URL('../app/leads/[id].tsx',import.meta.url),'utf8'),
    readFile(new URL('../app/(tabs)/enquiries.tsx',import.meta.url),'utf8'),
    readFile(new URL('../app/(tabs)/dashboard.tsx',import.meta.url),'utf8'),
  ]);
  assert.match(layout,/<Stack\.Protected guard=\{!!user\}>[\s\S]*PRIVATE_ROUTES\.map/);
  assert.match(layout,/'leads\/index','leads\/\[id\]'/);
  // The invitation list is still reached from Today; on the Leads tab every Invites card opens the real reply screen, and Quote opens the form.
  assert.match(dashboard,/title="Lead invitations"[^\n]*router\.push\('\/leads'/);
  assert.match(enquiries,/router\.push\(`\/leads\/\$\{encodeURIComponent\(/);
  assert.match(enquiries,/pathname: '\/quotations\/create', params: \{ inquiryId:/);
  assert.match(list,/leads\.list\(/);
  assert.match(detail,/leads\.get\(/);
  assert.match(detail,/Alert\.alert\(/);
  assert.match(detail,/submitting\.current/);
  assert.match(detail,/Create quotation/);
  assert.match(detail,/expiresAt/);
});

test('invitations read as a partner would: status, time left, deadline, event, guests and budget', async () => {
  const view = await import('../services/lead-invitation-view.mjs');
  const now = Date.parse('2026-12-16T06:00:00Z');
  const at = hours => new Date(now + hours * 3_600_000).toISOString();
  assert.equal(view.isOpenInvite({ status: 'VIEWED', expiresAt: at(2) }, now), true);
  assert.equal(view.isOpenInvite({ status: 'VIEWED', expiresAt: at(-1) }, now), false);
  assert.equal(view.isOpenInvite({ status: 'DECLINED', expiresAt: at(5) }, now), false);
  assert.deepEqual(view.inviteStatus({ status: 'INVITED', expiresAt: at(5) }, now), ['New', 'brand']);
  assert.deepEqual(view.inviteStatus({ status: 'VIEWED', expiresAt: at(-1) }, now), ['Expired', 'neutral']);
  assert.deepEqual(view.inviteStatus({ status: 'QUOTED', expiresAt: at(-1) }, now), ['Quote sent', 'ok']);
  assert.deepEqual(view.timeLeft(at(0.3), now), { label: '18 min left', tone: 'bad' });
  assert.deepEqual(view.timeLeft(at(5.5), now), { label: '5 h left', tone: 'warn' });
  assert.deepEqual(view.timeLeft(at(72), now), { label: '3 days left', tone: 'brand' });
  assert.equal(view.timeLeft(at(-1), now).label, 'Time’s up');
  const snapshot = { eventType: 'BIRTHDAY_PARTY', locality: 'Indiranagar', city: 'Bengaluru', eventDate: '2027-01-24', startTime: '18:00', endTime: '22:00', guestCount: 300, budgetMin: 50000, budgetMax: 80000, currency: 'INR' };
  assert.equal(view.inviteTitle(snapshot), 'Birthday party');
  assert.equal(view.inviteTitle({}), 'Event request');
  assert.equal(view.inviteWhere(snapshot), 'Indiranagar, Bengaluru');
  assert.deepEqual(view.inviteWhen(snapshot), { date: 'Sun 24 Jan 2027', time: '18:00 – 22:00' });
  assert.equal(view.inviteGuests(snapshot), '300 guests');
  assert.equal(view.inviteBudget(snapshot), '₹50,000 – ₹80,000');
  assert.equal(view.inviteBudget({ budgetMax: 80000 }), 'Up to ₹80,000');
  assert.equal(view.inviteBudget({}), '');
  // Newest invitation first, open or past, so one that just arrived is at the top.
  const invites = [{ id: 'older', createdAt: at(-30), expiresAt: at(18) }, { id: 'newest', createdAt: at(-1), expiresAt: at(47) }, { id: 'middle', createdAt: at(-5), expiresAt: at(43) }];
  assert.deepEqual(view.sortInvites(invites, true).map(item => item.id), ['newest', 'middle', 'older']);
  assert.deepEqual(view.sortInvites(invites, false).map(item => item.id), ['newest', 'middle', 'older']);
});

test('the invitation screens use the v2 layout: open and past tabs, and the reply in a bottom bar with notes only when needed', async () => {
  const [list, detail] = await Promise.all(['../app/leads/index.tsx', '../app/leads/[id].tsx'].map(path => readFile(new URL(path, import.meta.url), 'utf8')));
  assert.match(list, /<Segmented options=\{\[\{ value: 'open'/);
  assert.match(list, /<Tag icon="clock" label=\{left\.label\} tone=\{left\.tone\} \/>/);
  assert.doesNotMatch(list, /Wave|toLocaleString\(\)|‹ Back/);
  assert.match(detail, /footer=\{footer\}/);
  assert.match(detail, /label="I’m interested"/);
  assert.match(detail, /startCompose\('clarification'\)/);
  assert.match(detail, /startCompose\('decline'\)/);
  // Declining picks a reason from the dropdown, like a booking; a question is still typed.
  assert.match(detail, /<DeclineReason label="Reason for declining" reasons=\{LEAD_DECLINE_REASONS\}/);
  // Opening an unanswered invitation marks it viewed once, instead of a separate "Mark viewed" button.
  assert.match(detail, /lead\.status !== 'INVITED'[^\n]*seen\.current === lead\.id/);
  assert.doesNotMatch(detail, /Mark viewed|Invitation wave/);
});

test('remembered invitations belong to one account and are forgotten on sign-out or a different account', async () => {
  const { inviteCache } = await import('../services/invite-cache.ts');
  const a = { id: 'x1', status: 'INVITED', expiresAt: '2030-01-01T00:00:00Z' };
  inviteCache.setList('partner-a', [a]);
  assert.deepEqual(inviteCache.list('partner-a'), [a]);
  assert.equal(inviteCache.get('partner-a', 'x1'), a);
  // Answering one keeps the list in step.
  inviteCache.set('partner-a', { ...a, status: 'INTERESTED' });
  assert.equal(inviteCache.list('partner-a')[0].status, 'INTERESTED');
  // Another account never sees partner A's invitations.
  assert.equal(inviteCache.list('partner-b'), undefined);
  assert.equal(inviteCache.get('partner-a', 'x1'), undefined);
  inviteCache.setList('partner-a', [a]);
  inviteCache.clear();
  assert.equal(inviteCache.list('partner-a'), undefined);
  assert.equal(inviteCache.list(undefined), undefined);
  const auth = await readFile(new URL('../providers/AuthProvider.tsx', import.meta.url), 'utf8');
  assert.equal(auth.match(/eventCache\.clear\(\); inviteCache\.clear\(\);/g)?.length, 3, 'every session change must forget invitations');
});

test('the invitation screens slide in drawn: they start from the remembered copy and keep the header steady', async () => {
  const [tab, list, detail, controls] = await Promise.all(['../app/(tabs)/enquiries.tsx', '../app/leads/index.tsx', '../app/leads/[id].tsx', '../ui/Controls.tsx'].map(path => readFile(new URL(path, import.meta.url), 'utf8')));
  assert.match(tab, /inviteCache\.setList\(owner, rows\)/);
  // A failed reload keeps what is shown.
  assert.match(tab, /setInvites\(current => current \?\? null\)/);
  assert.match(tab, /setBooked\(current => current \?\? null\)/);
  assert.match(list, /useState<LeadInvitation\[\] \| undefined>\(\(\) => inviteCache\.list\(user\?\.id\)\)/);
  assert.match(detail, /useState<LeadInvitation \| undefined>\(\(\) => inviteCache\.get\(user\?\.id, id\)\)/);
  // The header shows the time left while open, so marking it viewed on arrival changes nothing on screen.
  assert.match(detail, /right: open \? <Tag icon="clock" label=\{left\.label\}/);
  // The switch highlight is drawn from the first frame.
  assert.match(controls, /on && !current && \{ backgroundColor: t\.segThumb/);
});

test('Open and Past are side-by-side pages: swiping switches the tab and the switch slides the pages', async () => {
  const list = await readFile(new URL('../app/leads/index.tsx', import.meta.url), 'utf8');
  assert.match(list, /<ScrollView ref=\{pager\} horizontal pagingEnabled/);
  assert.match(list, /onScroll=\{onSwipe\} scrollEventThrottle=\{16\}/);
  // A swipe moves the switch with a light tick; tapping the switch scrolls the pages.
  assert.match(list, /const next = TABS\[Math\.round\(event\.nativeEvent\.contentOffset\.x \/ width\)\];/);
  assert.match(list, /selectionTick\(\);\s*setTab\(next\);/);
  assert.match(list, /value=\{tab\} onChange=\{choose\}/);
  assert.match(list, /pager\.current\?\.scrollTo\(\{ x: TABS\.indexOf\(next\) \* width, animated: !reduceMotion\(\) \}\)/);
  // The pager is as tall as the page in view, so a short page leaves no gap.
  assert.match(list, /height: heights\[tab\] \|\| undefined/);
});

test('swiping between Open and Past never pulls to refresh; only a pull down from the top does', async () => {
  const list = await readFile(new URL('../app/leads/index.tsx', import.meta.url), 'utf8');
  assert.match(list, /<RefreshControl refreshing=\{refreshing\} onRefresh=\{retry\} enabled=\{!swiping\}/);
  assert.match(list, /onScrollBeginDrag=\{\(\) => \{ dragging\.current = true; setSwiping\(true\); \}\} onScrollEndDrag=\{\(\) => setSwiping\(false\)\}/);
  assert.match(list, /onMomentumScrollEnd=\{event => \{ onSwipe\(event\); dragging\.current = false; setSwiping\(false\); \}\}/);
  // The swipe area reaches the bottom of the screen, so the empty space under a short list swipes too.
  assert.match(list, /style=\{\{ width, minHeight: fill, paddingHorizontal: 20 \}\}/);
});

test('tapping a tab switch animates once: a slide the app starts is never read back as a swipe', async () => {
  const [list, location] = await Promise.all(['../app/leads/index.tsx', '../app/(onboarding)/location.tsx'].map(path => readFile(new URL(path, import.meta.url), 'utf8')));
  assert.match(list, /const onSwipe = \(event: NativeSyntheticEvent<NativeScrollEvent>\) => \{\s*if \(!dragging\.current\) return;/);
  assert.match(list, /const choose = \(next: Tab\) => \{\s*dragging\.current = false;/);
  assert.match(location, /const onSwipe = \(event: NativeSyntheticEvent<NativeScrollEvent>\) => \{\s*if \(!swiping\.current\) return;/);
  assert.match(location, /const goTo = \(next: Step, animated = !reduceMotion\(\)\) => \{\s*swiping\.current = false;/);
  assert.match(location, /onScrollBeginDrag=\{\(\) => \{ swiping\.current = true; \}\}/);
});
