import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read=(path)=>readFile(new URL(`../${path}`,import.meta.url),'utf8');

test('theme selection persists light dark and system and legacy auth colors are removed',async()=>{const [theme,...screens]=await Promise.all([read('constants/theme.tsx'),read('app/(auth)/welcome.tsx'),read('app/(auth)/login.tsx'),read('app/(auth)/register.tsx'),read('app/(auth)/forgot-password.tsx'),read('app/(onboarding)/index.tsx'),read('app/(onboarding)/business.tsx')]);assert.match(theme,/AppearancePreference = 'light' \| 'dark' \| 'system'/);assert.match(theme,/SecureStore\.setItemAsync\(preferenceKey,value\)/);for(const screen of screens){assert.match(screen,/useTheme/);assert.doesNotMatch(screen,/import \{ colors \}/)}});

test('route guards protect auth and all operational deep links',async()=>{const [root,auth,onboarding]=await Promise.all([read('app/_layout.tsx'),read('app/(auth)/_layout.tsx'),read('app/(onboarding)/_layout.tsx')]);assert.match(root,/Stack\.Protected guard=\{!!user\}/);for(const route of ['assignments','bookings','enquiries','events','quotations','schedule'])assert.match(root,new RegExp(`name="${route}"`));assert.match(auth,/if\(user\)return <Redirect href="\/\(tabs\)\/dashboard"/);assert.match(onboarding,/if\(!user\)return <Redirect href="\/\(auth\)\/welcome"/)});

test('session isolation clears operations and realtime state',async()=>{const auth=await read('providers/AuthProvider.tsx');assert.match(auth,/disconnectEventRealtime\(\); disconnectConversations\(\); eventCache\.clear\(\)/);assert.match(auth,/signOut: async/);const cache=await read('services/event-cache.ts');assert.match(cache,/if\(owner!==userId\)/);assert.match(cache,/clear\(\)/)});

test('navigation destinations correspond to implemented route files',async()=>{const dashboard=await read('app/(tabs)/dashboard.tsx');for(const destination of ['quotations','bookings','assignments','tasks'])assert.match(dashboard,new RegExp(`\/${destination}`));const assignments=await read('app/(tabs)/assignments.tsx');assert.match(assignments,/router\.push\('\/schedule'/)});

test('quotation booking and task actions retain confirmation and transition safety',async()=>{const [quotation,booking,task]=await Promise.all([read('app/quotations/[quotationId].tsx'),read('app/bookings/[bookingId].tsx'),read('app/events/[eventId]/tasks/[taskId].tsx')]);assert.match(quotation,/Alert\.alert/);assert.match(quotation,/submitting\.current/);assert.match(booking,/Alert\.alert/);assert.match(task,/allowedTaskTransitions/);assert.match(task,/createSingleFlight/)});

test('cache invalidation realtime cleanup and user-facing states remain present',async()=>{const [cache,realtime,ui,tasks]=await Promise.all([read('services/event-cache.ts'),read('realtime/use-event-realtime.ts'),read('components/common/UI.tsx'),read('app/(tabs)/tasks.tsx')]);assert.match(cache,/invalidateEvent/);assert.match(realtime,/timers\.forEach\(clearTimeout\)/);assert.match(realtime,/unsubscribers\.forEach/);for(const component of ['Loading','Empty','ErrorState'])assert.match(ui,new RegExp(`function ${component}`));assert.match(tasks,/ListEmptyComponent/)});

test('provider onboarding persists business changes only through the authorized profile endpoint',async()=>{const [business,client]=await Promise.all([read('app/(onboarding)/business.tsx'),read('services/provider-profile.ts')]);assert.match(business,/providerProfile\.mine/);assert.match(business,/providerProfile\.save/);assert.match(business,/Saving this form does not verify or publish/);assert.match(client,/providers\/me\/location/);assert.match(client,/api\.patch/);assert.match(business,/savingRef\.current/)});

test('accessibility includes reduced motion status text and live validation',async()=>{const [root,ui,login]=await Promise.all([read('app/_layout.tsx'),read('components/common/UI.tsx'),read('app/(auth)/login.tsx')]);assert.match(root,/isReduceMotionEnabled/);assert.match(ui,/Status: \$\{label\}/);assert.match(ui,/accessibilityLiveRegion/);assert.match(login,/AccessibilityInfo\.announceForAccessibility/);assert.match(login,/minHeight:44/)});

test('dashboard paginates large accounts without hiding active event tasks',async()=>{const dashboard=await read('app/(tabs)/dashboard.tsx');assert.match(dashboard,/firstEvents\.meta\.totalPages/);assert.match(dashboard,/firstAssignments\.meta\.totalPages/);assert.match(dashboard,/index\+=5/);assert.doesNotMatch(dashboard,/active\.slice\(0,5\)/)});
