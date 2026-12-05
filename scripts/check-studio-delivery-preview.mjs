import assert from 'node:assert/strict';
import { previewDelivery } from './preview-studio-delivery.mjs';

for (const [scenario, path] of [
  ['guide-claim', '/free-guides/ez-8-steps'],
  ['book-grant', '/vault?book=5e-framework'],
  ['course-unlock', '/vault?course=welcome-package'],
  ['classroom-course-unlock', '/vault?course=welcome-package'],
  ['post-claim-day2', '/free-guides/ez-8-steps'],
  ['post-claim-day5', '/free-guides/ez-8-steps'],
]) {
  const draft = previewDelivery(scenario);
  assert.equal(draft.status, 'draft-only');
  assert.equal(draft.url, 'https://studio.coloradomastermind.com' + path);
  assert.match(draft.text, /^DRAFT ONLY - DO NOT SEND/);
  for (const key of ['to', 'from', 'recipient', 'sender']) assert.ok(!Object.hasOwn(draft, key));
  assert.doesNotMatch(draft.text + draft.subject, /\{[\w]+\}/);
  if (scenario !== 'post-claim-day5') assert.ok(draft.text.includes(draft.url));
}
assert.throws(() => previewDelivery('constructor'), /Unknown/);
console.log('PASS: six delivery draft previews; no sender, recipient or unresolved merge fields.');
