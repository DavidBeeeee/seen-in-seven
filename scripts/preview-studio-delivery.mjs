// Draft preview only. This module has no transport, recipients or credentials.
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';

const TEMPLATES = JSON.parse(readFileSync(new URL('./fixtures/bfcm-delivery-drafts.json', import.meta.url), 'utf8'));

const SAMPLES = {
  'guide-claim': { template: 'A', destination: 'free-guides/ez-8-steps' },
  'book-grant': { template: 'B', destination: 'vault?book=5e-framework' },
  'course-unlock': { template: 'C', destination: 'vault?course=welcome-package' },
  'classroom-course-unlock': { template: 'D', destination: 'vault?course=welcome-package' },
  'post-claim-day2': { template: 'E', destination: 'free-guides/ez-8-steps' },
  'post-claim-day5': { template: 'F', destination: 'free-guides/ez-8-steps' },
};

export function previewDelivery(kind) {
  if (!Object.hasOwn(SAMPLES, kind)) throw new Error('Unknown draft delivery scenario');
  const { template, destination } = SAMPLES[kind];
  const url = 'https://studio.coloradomastermind.com/' + destination;
  const fixtures = { first_name: 'Sample Reader', guide_title: 'EZ 8 Steps',
    book_title: 'The 5E Framework', course_title: 'Welcome Package', access_link: url,
    claim_link: url, guide_link: url, studio_link: url, book_link: url, course_link: url,
    resource_list: 'Welcome Package and The 5E Framework', first_resource: 'Welcome Package' };
  const fill = value => value.replace(/\{([a-z_]+)\}/g, (_match, name) => {
    if (!Object.hasOwn(fixtures, name)) throw new Error('Unknown draft fixture field: ' + name);
    return fixtures[name];
  });
  return {
    status: 'draft-only',
    scenario: kind,
    subject: fill(TEMPLATES[template].subject),
    text: 'DRAFT ONLY - DO NOT SEND\n\n' + fill(TEMPLATES[template].body),
    url,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const choice = process.argv[2] || 'all';
  const drafts = choice === 'all' ? Object.keys(SAMPLES).map(previewDelivery) : [previewDelivery(choice)];
  console.log(JSON.stringify(drafts, null, 2));
}
