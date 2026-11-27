import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('tabs use accessible custom button with a real 72dp hit target and two-line label',async()=>{
 const [layout,bar]=await Promise.all([
   readFile(new URL('../app/(tabs)/_layout.tsx',import.meta.url),'utf8'),
   readFile(new URL('../components/KeystoneBottomTabs.tsx',import.meta.url),'utf8'),
 ]);
 assert.match(layout,/tabBar=\{props=><KeystoneBottomTabs/);
 assert.match(bar,/minHeight:72/);
 assert.match(bar,/accessibilityRole="tab"/);
 assert.match(bar,/numberOfLines=\{2\}/);
 assert.match(bar,/navigateToTab\(route\.key\)/);
});
