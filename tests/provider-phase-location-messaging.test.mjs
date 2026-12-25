import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  isUUID,validLocationInput,geocodedBusinessArea,verificationView,
  conversationTitle,safeMessageBody,verifyConversations,verifyMessagePage,
} from '../services/provider-readiness.mjs';
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const id='12345678-1234-4abc-8abc-123456789012';

test('provider location validation accepts zero, valid decimals, city and address',()=>{
  assert.deepEqual(validLocationInput({latitude:'0',longitude:' 77.59456 ',city:' Bengaluru ',address:' Office '}),
    {latitude:0,longitude:77.59456,city:'Bengaluru',address:'Office'});
});
test('provider location validation rejects missing, out-of-bounds or malformed GPS data',()=>{
  for(const candidate of [
    {latitude:'',longitude:'77',city:'Bengaluru'},
    {latitude:'90.0001',longitude:'77',city:'Bengaluru'},
    {latitude:'12',longitude:'-181',city:'Bengaluru'},
    {latitude:'12x',longitude:'77',city:'Bengaluru'},
    {latitude:'12',longitude:'77',city:''},
  ])assert.throws(()=>validLocationInput(candidate));
});
test('reverse geocoding leaves coordinate storage under explicit user control',()=>{
  assert.deepEqual(geocodedBusinessArea({city:'Bengaluru',street:'Main Road',latitude:12.97,longitude:77.59}),
    {city:'Bengaluru',address:'Main Road'});
  assert.deepEqual(geocodedBusinessArea(null),{city:'',address:''});
});
test('verification status does not claim a provider is verified from submitted documents',()=>{
  assert.match(verificationView([],false).label,/No verification/);
  assert.match(verificationView([{status:'PENDING'}],false).label,/pending/);
  assert.match(verificationView([{status:'REJECTED'}],false).label,/required/);
  assert.match(verificationView([{status:'APPROVED'}],false).label,/Not publicly listed/);
  assert.match(verificationView([{status:'APPROVED'}],true).label,/Verified and publicly listed/);
});
test('conversation list and pagination fail closed on malformed response',()=>{
  assert.deepEqual(verifyConversations([{id,type:'EVENT_COORDINATION',unreadCount:2}]).length,1);
  assert.throws(()=>verifyConversations([{id:'invalid',type:'EVENT_COORDINATION'}]));
  assert.throws(()=>verifyConversations(null));
  assert.deepEqual(verifyMessagePage({messages:[],nextCursor:null}),{messages:[],nextCursor:null});
  assert.throws(()=>verifyMessagePage({messages:[],nextCursor:'invalid'}));
});
test('messaging guards reject blank and overlong content; names use no invented contact information',()=>{
  assert.equal(safeMessageBody('  Hello manager  '),'Hello manager');
  assert.throws(()=>safeMessageBody(' '));
  assert.throws(()=>safeMessageBody('x'.repeat(10001)));
  assert.equal(conversationTitle({type:'BOOKING_DIRECT'}),'Booking conversation');
  assert.equal(conversationTitle({type:'EVENT_COORDINATION'}),'Event team');
});
test('provider GPS screen uses explicit foreground permission and owner-protected location update',async()=>{
  const [screen,profile]=await Promise.all([read('app/(onboarding)/location.tsx'),read('services/provider-profile.ts')]);
  assert.match(screen,/requestForegroundPermissionsAsync/);
  // One Save address button: no Cancel or Update address.
  assert.doesNotMatch(screen,/label="Cancel"|'Update address'/);
  assert.match(screen,/'Address saved'/);
  assert.doesNotMatch(screen,/Address up to date/);
  assert.match(screen,/providerProfile\.saveLocation/);
  assert.match(screen,/validLocationInput/);
  assert.match(profile,/providers\/\$\{encodeURIComponent\(id\)\}\/location/);
  assert.doesNotMatch(screen,/watchPositionAsync|startLocationUpdatesAsync/);
});
test('verification screen uses owner-specific evidence and fail-closed publication lookup',async()=>{
  const [screen,service]=await Promise.all([read('app/(onboarding)/verification.tsx'),read('services/provider-verification.ts')]);
  assert.match(screen,/providerVerification\.records/);
  assert.match(screen,/providerVerification\.published/);
  assert.match(screen,/Upload a document/);
  assert.match(service,/\/providers\/\$\{encodeURIComponent\(providerId\)\}\/verifications/);
});
test('provider messaging is only across authenticated conversation endpoints',async()=>{
  const [inbox,thread,service]=await Promise.all([
    read('app/(tabs)/messages.tsx'),read('app/conversations/[id].tsx'),read('services/partner-messaging.ts')
  ]);
  assert.match(inbox,/partnerMessaging\.list/);
  assert.match(thread,/partnerMessaging\.get/);
  assert.match(thread,/partnerMessaging\.messages/);
  assert.match(thread,/partnerMessaging\.send/);
  assert.match(thread,/partnerMessaging\.markRead/);
  assert.match(service,/clientMessageId/);
  assert.match(service,/conversations\/\$\{encodeURIComponent\(id\)\}\/messages/);
  assert.doesNotMatch(thread,/CUSTOMER_PROVIDER|unrestricted/i);
});
test('provider dashboard shows real invited leads and retains work navigation',async()=>{
  const [dashboard,tabs]=await Promise.all([read('app/(tabs)/dashboard.tsx'),read('app/(tabs)/_layout.tsx')]);
  assert.match(dashboard,/leads\.list/);
  assert.match(dashboard,/pendingLeads/);
  assert.match(dashboard,/Lead invitations/);
  assert.match(tabs,/name="messages"/);
  assert.doesNotMatch(tabs,/name="tasks"/);
  assert.match(dashboard,/router\.push\('\/tasks'\)/);
});
test('booking screens never manufacture a payment or confirmation',async()=>{
  const [screen,detail,client]=await Promise.all([read('app/(tabs)/bookings.tsx'),read('app/bookings/[bookingId].tsx'),read('services/client.ts')]);
  assert.doesNotMatch(client,/bookings = \{[^\n]*(pay|confirm):/);
  assert.match(detail,/No payment is recorded yet/);
  assert.doesNotMatch(screen,/post\(/);
});

test('pressing Update address or Cancel never makes the page jump: one fixed-height slot fades between states', async () => {
  const screen = await read('app/(onboarding)/location.tsx');
  assert.match(screen, /const slot = !located \? 'first' : changed \? 'edit' : updated \? 'updated' : 'saved';/);
  assert.match(screen, /<Animated\.View style=\{\[styles\.statusSlot, \{ opacity: fade \}\]\}>/);
  assert.match(screen, /statusSlot: \{ minHeight: 28,/);
  // No confirmation banner pops in above the buttons.
  assert.doesNotMatch(screen, /title="Address updated"/);
  assert.match(screen, /setTimeout\(\(\) => setUpdated\(false\), 2500\)/);
});

test('Location and service areas is two steps: Address, then Service areas, moving on with Next once the address is saved', async () => {
  const [screen, checklist] = await Promise.all([read('app/(onboarding)/location.tsx'), read('app/(onboarding)/index.tsx')]);
  assert.match(screen, /<Segmented options=\{STEPS\} value=\{step\} onChange=\{next => goTo\(next\)\} \/>/);
  // One way to move between steps: the tabs at the top (or a swipe), no Next, Back or Done buttons at the bottom.
  assert.doesNotMatch(screen, /label="Next: Service areas"|label="Done"|label="Back"/);
  // Saving the address leaves the screen when areas are already set, else moves on to step 2; saving areas leaves the screen.
  assert.match(screen, /setTimeout\(\(\) => \(hasAreas \? goBack\(\) : goTo\('areas'\)\), 900\);/);
  assert.match(screen, /onSaved=\{\(\) => setTimeout\(goBack, 900\)\}/);
  // The steps are swipeable pages kept in step with the switch.
  assert.match(screen, /<ScrollView ref=\{pager\} horizontal pagingEnabled[^\n]*onScroll=\{onSwipe\}/);
  assert.match(screen, /const next = STEP_ORDER\[Math\.round\(event\.nativeEvent\.contentOffset\.x \/ width\)\];/);
  // Step 2 opens once an address is saved.
  assert.match(screen, /label: areaCount \? `2\. Areas · \$\{areaCount\}` : '2\. Service areas', disabled: !located/);
  assert.match(screen, /horizontal pagingEnabled scrollEnabled=\{located\}/);
  assert.match(screen, /<ScrollView ref=\{pager\} horizontal pagingEnabled[^\n]*onScroll=\{onSwipe\}/);
  // The checklist's "Areas you serve" opens straight on step 2.
  assert.match(screen, /params\.step === 'areas' \? 'areas' : 'address'/);
  assert.match(checklist, /href: '\/\(onboarding\)\/location\?step=areas'/);
});

test('the address and area buttons sit in a fixed bottom bar and never disappear, only grey out', async () => {
  const [screen, areas] = await Promise.all([read('app/(onboarding)/location.tsx'), read('components/ServiceAreas.tsx')]);
  assert.match(screen, /return <Screen footer=\{footer\}/);
  // Greyed out until every address field is filled in correctly (and differs from what is saved).
  assert.match(screen, /const canSaveAddress = !!profile && !locked && valid && \(!located \|\| changed\);/);
  assert.match(screen, /<Button label=\{busy \? 'Saving…' : 'Save address'\} icon="pin" busy=\{busy\} disabled=\{!canSaveAddress\}/);
  assert.match(screen, /<Button label=\{areaAction\?\.label \?\? 'Save areas'\} icon="check"[^\n]*disabled=\{!areaAction \|\| areaAction\.disabled\}/);
  // Picked areas show straight away as chips, and the button saves them.
  assert.match(areas, /Selected, not saved yet/);
  assert.match(areas, /pendingAreas\.length > 1 \? `Save \$\{pendingAreas\.length\} areas`/);
  assert.match(areas, /const addDisabled = locked \|\| !catalog \|\| !pendingAreas\.length;/);
});
