import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
async function files(dir) {
  const out = [];
  for (const entry of await readdir(new URL(dir, root), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...await files(path)); else if (/\.tsx?$/.test(entry.name)) out.push(path);
  }
  return out;
}

test('loading screens are skeletons, never a spinner', async () => {
  const common = await read('components/common/UI.tsx');
  assert.match(common, /export function Loading\([^)]*\) \{ return <SkeletonScreen variant=\{variant\} label=\{label\}\/> \}/);
  // Spinners remain only inside a busy button (the tap is being handled); screens use skeletons and progress bars.
  const withSpinner = [];
  for (const path of [...await files('app'), ...await files('components')]) if ((await read(path)).includes('ActivityIndicator')) withSpinner.push(path);
  assert.deepEqual(withSpinner, []);
});

test('each screen gets the shape of what is loading', async () => {
  const expect = {
    'app/quotations/[quotationId].tsx': 'detail', 'app/enquiries/[inquiryId].tsx': 'detail', 'app/leads/[id].tsx': 'detail',
    'app/(onboarding)/business.tsx': 'form', 'app/(onboarding)/location.tsx': 'form', 'app/quotations/create.tsx': 'form',
    'app/conversations/[id].tsx': 'chat', 'app/index.tsx': 'blank',
  };
  for (const [path, variant] of Object.entries(expect)) assert.match(await read(path), new RegExp(`<Loading variant="${variant}"`), path);
});

test('the shimmer is shared, runs on the native driver, and stands still with Reduce motion', async () => {
  const feedback = await read('ui/Feedback.tsx');
  assert.match(feedback, /const shimmer = new Animated\.Value\(0\);/);
  assert.match(feedback, /if \(shimmerUsers === 0 && shimmerLoop\) \{ shimmerLoop\.stop\(\); shimmerLoop = null; \}/);
  assert.match(feedback, /useNativeDriver: true/);
  assert.match(feedback, /const still = reduceMotion\(\);/);
  const screen = await read('ui/SkeletonScreen.tsx');
  assert.match(screen, /accessibilityRole="progressbar" accessibilityLabel=\{label\}/);
});
