// Draft preview only. This module has no transport, recipients or credentials.
import { pathToFileURL } from 'node:url';

const SAMPLES = {
  'guide-claim': { title: 'EZ 8 Steps', destination: 'free-guides/ez-8-steps', action: 'Claim your guide' },
  'book-grant': { title: 'The 5E Framework', destination: 'vault?book=5e-framework', action: 'Open your book' },
  'course-unlock': { title: 'Welcome Package', destination: 'vault?course=welcome-package', action: 'Open your course' },
};

export function previewDelivery(kind) {
  if (!Object.hasOwn(SAMPLES, kind)) throw new Error('Unknown draft delivery scenario');
  const { title, destination, action } = SAMPLES[kind];
  const url = 'https://studio.coloradomastermind.com/' + destination;
  return {
    status: 'draft-only',
    scenario: kind,
    subject: title + ': your Studio link',
    text: 'DRAFT ONLY - DO NOT SEND\n\nWell Hello!\n\n' + action + ': ' + url +
      '\n\nUse the email connected to your Studio access.\n\nDavid Bee',
    url,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const choice = process.argv[2] || 'all';
  const drafts = choice === 'all' ? Object.keys(SAMPLES).map(previewDelivery) : [previewDelivery(choice)];
  console.log(JSON.stringify(drafts, null, 2));
}
