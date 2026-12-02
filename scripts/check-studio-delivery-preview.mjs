import assert from 'node:assert/strict';
import { previewDelivery } from './preview-studio-delivery.mjs';

for (const [scenario, path] of [
  ['guide-claim', '/free-guides/ez-8-steps'],
  ['book-grant', '/vault?book=5e-framework'],
  ['course-unlock', '/vault?course=welcome-package'],
]) {
  const draft = previewDelivery(scenario);
  assert.equal(draft.status, 'draft-only');
  assert.equal(draft.url, 'https://studio.coloradomastermind.com' + path);
  assert.match(draft.text, /^DRAFT ONLY - DO NOT SEND/);
  assert.ok(!Object.hasOwn(draft, 'to'));
  assert.ok(draft.text.includes(draft.url));
}
assert.throws(() => previewDelivery('constructor'), /Unknown/);
console.log('PASS: guide, book and course delivery draft previews; no sender or recipient.');
