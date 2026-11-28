import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('tabs use accessible custom buttons with real 48dp hit targets and the v2 labels',async()=>{
 const [layout,bar]=await Promise.all([
   readFile(new URL('../app/(tabs)/_layout.tsx',import.meta.url),'utf8'),
   readFile(new URL('../ui/TabBar.tsx',import.meta.url),'utf8'),
 ]);
 assert.match(layout,/tabBar=\{props=><TabBar \{\.\.\.props\}\/>\}/);
 assert.match(bar,/minHeight: 48/);
 assert.match(bar,/accessibilityRole="tab"/);
 assert.match(bar,/accessibilityState=\{\{ selected: focused, disabled \}\}/);
 assert.match(bar,/navigateToTab\(route\.key\)/);
 for(const label of ['Today','Leads','Bookings','Messages','Business'])assert.match(bar,new RegExp(`'${label}'`));
});
