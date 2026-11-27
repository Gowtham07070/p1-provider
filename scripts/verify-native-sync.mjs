import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const project=join(dirname(fileURLToPath(import.meta.url)),'..');
const app=JSON.parse(readFileSync(join(project,'app.json'),'utf8')).expo;
const gradle=readFileSync(join(project,'android/app/build.gradle'),'utf8');
const manifest=readFileSync(join(project,'android/app/src/main/AndroidManifest.xml'),'utf8');
assert(gradle.includes("applicationId '"+app.android.package+"'")||gradle.includes('applicationId "'+app.android.package+'"'),'Native Android applicationId differs from app.json');
assert(new RegExp('versionCode\\s+'+app.android.versionCode+'\\b').test(gradle),'Native Android versionCode differs from app.json');
assert(gradle.includes('versionName "'+app.version+'"')||gradle.includes("versionName '"+app.version+"'"),'Native Android versionName differs from app.json');
assert(manifest.includes('android:scheme="'+app.scheme+'"'),'Native Android deep-link scheme differs from app.json');
assert(app.plugins.some(p=>Array.isArray(p)&&p[0]==='expo-splash-screen'),'Valid Expo splash-screen plugin missing');
for(const resource of ['android/app/src/main/res/mipmap-hdpi/ic_launcher.webp','android/app/src/main/res/drawable-hdpi/splashscreen_logo.png']){
 assert(existsSync(join(project,resource)),`Native Android resource missing: ${resource}`);
}
console.log('Native configuration verified: '+app.name+' v'+app.version+' (build '+app.android.versionCode+')');
