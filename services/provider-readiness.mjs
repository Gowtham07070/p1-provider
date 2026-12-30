// Pure, testable Provider-side readiness helpers. No remote state inferred.
export const isUUID = value => typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);

export function validLocationInput({latitude,longitude,city,address=''}) {
  const lat=String(latitude??'').trim(),lng=String(longitude??'').trim();
  if (!lat||!lng||!/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(lat)||!/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(lng))throw new Error('Enter both valid latitude and longitude numbers.');
  const a=Number(lat),b=Number(lng);
  if(!Number.isFinite(a)||a< -90||a>90)throw new Error('Latitude must be between -90 and 90.');
  if(!Number.isFinite(b)||b< -180||b>180)throw new Error('Longitude must be between -180 and 180.');
  const place=String(city||'').trim(),street=String(address||'').trim();
  if(place.length<2||place.length>120)throw new Error('Enter a service city with 2–120 characters.');
  if(street.length>500)throw new Error('Address must be at most 500 characters.');
  return {latitude:a,longitude:b,city:place,...(street?{address:street}:{address:''})};
}

export function geocodedBusinessArea(geocode){
  if(!geocode||typeof geocode!=='object')return {city:'',address:''};
  const city=[geocode.city,geocode.subregion,geocode.region].find(x=>typeof x==='string'&&x.trim())||'';
  const address=[geocode.name,geocode.street,geocode.district].filter(x=>typeof x==='string'&&x.trim()).join(', ');
  return {city:city.trim().slice(0,120),address:address.slice(0,500)};
}

export function verificationView(records,publiclyListed){
  if(publiclyListed===true)return {label:'Verified and publicly listed',detail:'Your business is visible in Keystone discovery.',tone:'success'};
  if(!Array.isArray(records)||!records.length)return {label:'No verification documents submitted',detail:'Upload verification evidence. Keystone staff must approve and publish the business.',tone:'warning'};
  if(records.some(x=>['REJECTED','DECLINED'].includes(String(x.status||'').toUpperCase())))
    return {label:'Action required on submitted documents',detail:'One or more documents were rejected. Review their status and submit corrected evidence.',tone:'warning'};
  if(records.some(x=>['IN_REVIEW','PENDING','SUBMITTED'].includes(String(x.status||'').toUpperCase())))
    return {label:'Verification review pending',detail:'Submitted documents have not completed the review and publication process.',tone:'warning'};
  return {label:'Not publicly listed',detail:'Document statuses alone do not prove approval of your business. Check with Keystone staff.',tone:'warning'};
}

export function conversationTitle(row){
  const names=Array.isArray(row?.participants)?row.participants.map(x=>x.name).filter(x=>typeof x==='string'&&x.trim()):[];
  const type=String(row?.type||'').toUpperCase();
  return type==='EVENT_COORDINATION'?'Event team':type==='BOOKING_DIRECT'?'Booking conversation':type==='DIRECT'&&names.length?names[0]:type==='DIRECT'?'Customer conversation':type==='CUSTOMER_SUPPORT'||type==='CUSTOMER_ADMIN'?'Customer support':type==='SHARED_EVENT'?'Shared event conversation':names.length?names.slice(0,2).join(', '):'Keystone conversation';
}

export function safeMessageBody(body){
  const result=String(body||'').trim();
  if(!result||result.length>10000)throw new Error('Enter a message of 1–10,000 characters.');
  return result;
}

export function verifyConversations(rows){
  if(!Array.isArray(rows)||rows.some(x=>!isUUID(x?.id)||typeof x?.type!=='string'||!Number.isFinite(Number(x.unreadCount??0))))
    throw new Error('Keystone returned an invalid message list.');
  return rows;
}

export function verifyMessagePage(page){
  if(!page||!Array.isArray(page.messages)||(page.nextCursor!==null&&!isUUID(page.nextCursor)))
    throw new Error('Keystone returned an invalid message page.');
  return page;
}
