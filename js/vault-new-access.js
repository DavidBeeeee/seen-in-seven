// WBR-535 (David, 2026-12-12): new access no longer jumps the member into the
// new book or course. It shows a glowing gold dot on the Vault section and on
// the new item instead, until the member opens it.
//
// "New" is remembered per member and per item in this browser. The first time a
// member's Vault loads after this shipped, everything already on their shelf is
// recorded as seen (a baseline), so only access granted after that glows.
(function (root) {
  'use strict';

  var PREFIX = 'vault_new_access_v1_';
  // WBR-542 added recordings. A member saved before a kind existed has no
  // baseline for it, so that kind's next load is its first and nothing old glows.
  var KINDS = ['book', 'course', 'recording'];

  function emptyState() {
    var state = { baseline: {}, seen: {} };
    KINDS.forEach(function (kind) { state.baseline[kind] = false; state.seen[kind] = {}; });
    return state;
  }

  function parseState(raw) {
    var state = emptyState();
    if (!raw) return state;
    try {
      var data = JSON.parse(raw);
      KINDS.forEach(function (kind) {
        state.baseline[kind] = Boolean(data && data.baseline && data.baseline[kind] === true);
        var seen = data && data.seen && data.seen[kind];
        if (seen && typeof seen === 'object') {
          Object.keys(seen).forEach(function (key) { if (key) state.seen[kind][key] = 1; });
        }
      });
    } catch (e) {}
    return state;
  }

  function keyFor(userId) {
    return PREFIX + String(userId || 'anonymous');
  }

  // Pure: given the saved state and the items the member holds now, decide
  // which are new. Returns the next state to save and the new slugs per kind.
  // A kind whose list failed to load (null) is left alone, so a bad network
  // moment never marks anything seen or new.
  function reconcile(state, current) {
    var next = parseState(JSON.stringify(state || emptyState()));
    var fresh = {};
    KINDS.forEach(function (kind) { fresh[kind] = []; });
    KINDS.forEach(function (kind) {
      var slugs = current && Array.isArray(current[kind]) ? current[kind] : null;
      if (!slugs) return;
      var firstLoad = !next.baseline[kind];
      slugs.forEach(function (slug) {
        if (!slug) return;
        if (firstLoad) { next.seen[kind][slug] = 1; return; }
        if (!next.seen[kind][slug]) fresh[kind].push(slug);
      });
      next.baseline[kind] = true;
    });
    return { state: next, fresh: fresh };
  }

  function markSeen(state, kind, slug) {
    var next = parseState(JSON.stringify(state || emptyState()));
    if (slug && next.seen[kind]) next.seen[kind][slug] = 1;
    return next;
  }

  function hasFresh(result) {
    return KINDS.some(function (kind) {
      return Array.isArray(result && result.fresh && result.fresh[kind]) && result.fresh[kind].length > 0;
    });
  }

  function load(storage, userId) {
    try { return parseState(storage.getItem(keyFor(userId))); } catch (e) { return emptyState(); }
  }

  function save(storage, userId, state) {
    try { storage.setItem(keyFor(userId), JSON.stringify(state)); } catch (e) {}
  }

  root.VaultNewAccess = {
    PREFIX: PREFIX,
    emptyState: emptyState,
    parseState: parseState,
    reconcile: reconcile,
    hasFresh: hasFresh,
    markSeen: markSeen,
    load: load,
    save: save
  };
})(typeof window !== 'undefined' ? window : globalThis);
