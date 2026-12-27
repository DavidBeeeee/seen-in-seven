// Pure rendering helpers. No network, permissions, event handlers or writes.
const text = value => typeof value === 'string' ? value : '';
const escape = value => text(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const speakers = {workerbee:'WorkerBee',muse:'Muse',duet:'Duet',team:'Team'};
const speakerLabel = value => typeof value === 'string' && Object.hasOwn(speakers, value) ? speakers[value] : 'Team';

export function renderAccountabilityStrip(accountability) {
  const a = accountability && typeof accountability === 'object' ? accountability : {};
  const probation = a.probation || {};
  const required = count(probation.requiredPasses);
  const completed = Math.min(count(probation.completedPasses), required);
  const demerits = (Array.isArray(a.demerits) ? a.demerits : []).filter(x => x && typeof x === 'object');
  return '<section class="desk-accountability" aria-label="Accountability"><h3>Accountability</h3><p>'
    + Math.max(count(a.demeritCount), demerits.length) + ' demerits</p>'
    + (probation.active === true ? '<p class="desk-probation">Probation: ' + completed + '/' + required + ' passes</p>' : '<p>No active probation</p>')
    + '<ul>' + demerits.map(d => '<li><span>' + escape(d.date) + '</span> ' + escape(d.reason) + (d.rule ? '<p>' + escape(d.rule) + '</p>' : '') + '</li>').join('') + '</ul></section>';
}

export function renderHandoffFeed(feed) {
  const entries = (Array.isArray(feed) ? feed : []).filter(x => x && typeof x === 'object').slice(0, 12);
  if (!entries.length) return '<section class="desk-handoff-feed" aria-label="Handoff feed"><h3>Handoff feed</h3><p>No handoff entries yet.</p></section>';
  return '<section class="desk-handoff-feed" aria-label="Handoff feed"><h3>Handoff feed</h3><ol>'
    + entries.map(e => '<li><span class="desk-speaker">' + speakerLabel(e.speaker)
      + '</span> <span class="desk-date">' + escape(e.at) + '</span><h4>' + escape(e.heading) + '</h4><p>' + escape(e.summary) + '</p></li>').join('')
    + '</ol></section>';
}

export function filterDeskItems(items, query) {
  const list = Array.isArray(items) ? items : [];
  const needle = text(query).trim().toLocaleLowerCase();
  return list.filter(item => !needle || (typeof item === 'string' ? item : ['task','title','nextAction','owner','status','evidenceLatest'].map(key => text(item?.[key])).join(' ')).toLocaleLowerCase().includes(needle));
}

// Waiting on David renders as plain text lines, so the 48-hour stale flag the
// desk projection already carries has to be spelled out here or it never shows.
export function davidStripLine(item, formatStamp = (value) => text(value)) {
  return `${text(item?.key)}: ${text(item?.task)} (${formatStamp(item?.sourceUpdatedAt)})${item?.stale === true ? ' · Stale' : ''}`;
}
