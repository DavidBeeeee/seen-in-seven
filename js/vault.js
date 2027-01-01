// Solution Vault: Book Shelf, in-Studio Readers, and Video Room.
// WBR-445, 2026-10-16.

let vaultContext = null;
let vaultItems = [];
let vaultProgress = new Map();
let vaultBooks = [];
let activeBook = null;
let vaultCourses = [];
let activeCourse = null;
let currentCourseLessonIdx = 0;
let courseLastSavedLesson = null;

// Reader state
let pdfDoc = null;
let currentPdfPage = 1;
let pdfScale = 1.0;
let pdfRendering = false;
let pdfPendingPage = null;
let pdfSaveTimer = null;
let currentWebChapterIdx = 0;

const vaultEl = id => document.getElementById(id);

function vaultEscape(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/* ── Section switching ──────────────────────────────────────────────── */
/* WBR-535: gold dot on new access instead of jumping into it ──────── */
let vaultNewAccess = { book: new Set(), course: new Set(), recording: new Set() };
let recordingsState = 'idle';

function vaultNewUserId() {
  return vaultContext && vaultContext.profile && vaultContext.profile.id;
}

function refreshVaultNewAccess() {
  const api = window.VaultNewAccess;
  const userId = vaultNewUserId();
  if (!api || !userId) return;
  const saved = api.load(window.localStorage, userId);
  const result = api.reconcile(saved, {
    book: booksState === 'ready' ? vaultBooks.filter(b => !b.admin_preview).map(b => b.slug) : null,
    course: coursesState === 'ready' ? vaultCourses.map(c => c.slug) : null,
    recording: recordingsState === 'ready' ? vaultItems.map(item => String(item.id)) : null
  });
  api.save(window.localStorage, userId, result.state);
  vaultNewAccess = { book: new Set(result.fresh.book), course: new Set(result.fresh.course), recording: new Set(result.fresh.recording) };
  applyVaultNewDots();
}

function markVaultItemOpened(kind, slug) {
  const api = window.VaultNewAccess;
  const userId = vaultNewUserId();
  if (!api || !userId || !slug) return;
  api.save(window.localStorage, userId, api.markSeen(api.load(window.localStorage, userId), kind, slug));
  if (vaultNewAccess[kind] && vaultNewAccess[kind].delete(slug)) applyVaultNewDots();
}

function setVaultNewDot(el, on, label) {
  if (!el) return;
  el.classList.toggle('has-new-access', on);
  let dot = el.querySelector(':scope > .vault-new-dot');
  if (on && !dot) {
    dot = document.createElement('span');
    dot.className = 'vault-new-dot';
    dot.setAttribute('role', 'img');
    dot.setAttribute('aria-label', label);
    el.appendChild(dot);
  } else if (!on && dot) {
    dot.remove();
  }
}

function applyVaultNewDots() {
  const books = vaultNewAccess.book;
  const courses = vaultNewAccess.course;
  const recordings = vaultNewAccess.recording;
  document.querySelectorAll('#vault-books-grid .book-card[data-book-slug]').forEach(card => {
    setVaultNewDot(card, books.has(card.dataset.bookSlug), 'New in your library');
  });
  document.querySelectorAll('#vault-courses-grid .book-card[data-course-slug]').forEach(card => {
    setVaultNewDot(card, courses.has(card.dataset.courseSlug), 'New in your classroom');
  });
  document.querySelectorAll('#vault-grid .vault-card[data-recording-id]').forEach(card => {
    setVaultNewDot(card, recordings.has(card.dataset.recordingId), 'New in your Video Room');
  });
  setVaultNewDot(vaultEl('tab-videos'), recordings.size > 0, 'Something new in your Video Room');
  setVaultNewDot(vaultEl('vault-count'), recordings.size > 0, 'Something new in your Video Room');
  setVaultNewDot(vaultEl('tab-books'), books.size > 0, 'Something new on your Book Shelf');
  setVaultNewDot(vaultEl('tab-courses'), courses.size > 0, 'Something new in your Classroom');
  setVaultNewDot(vaultEl('vault-books-count'), books.size > 0, 'Something new on your Book Shelf');
  setVaultNewDot(vaultEl('vault-courses-count'), courses.size > 0, 'Something new in your Classroom');
}

function showSection(section) {
  const isBooks = section === 'books';
  const isCourses = section === 'courses';
  const isVideos = section === 'videos';
  const booksSec = vaultEl('vault-books-section');
  const coursesSec = vaultEl('vault-courses-section');
  const videosSec = vaultEl('vault-videos-section');
  const tabBooks = vaultEl('tab-books');
  const tabCourses = vaultEl('tab-courses');
  const tabVideos = vaultEl('tab-videos');

  if (booksSec) booksSec.hidden = !isBooks;
  if (coursesSec) coursesSec.hidden = !isCourses;
  if (videosSec) videosSec.hidden = !isVideos;

  if (tabBooks) tabBooks.classList.toggle('active', isBooks);
  if (tabCourses) tabCourses.classList.toggle('active', isCourses);
  if (tabVideos) tabVideos.classList.toggle('active', isVideos);

  if (isVideos && vaultItems.length === 0 && recordingsState !== 'loading') {
    loadVault().catch(console.error);
  }

  EEEStudio.refreshIcons();
}

/* ── Book Shelf rendering ───────────────────────────────────────────── */
// Book files live in a private bucket. Every open or download asks for a
// fresh short-lived signed URL, and the storage policy rechecks the exact book
// grant each time, so a revoked or expired grant stops the file too.
const BOOK_BUCKET = 'solution-vault-books';
let booksState = 'loading';

// WBR-519: a notice can carry recovery links, so an unknown or ungranted
// ?book= link is never a dead end. The message is set as text, never HTML.
const VAULT_RECOVERY_LINKS = [
  { href: '/', label: 'Return to My Studio', icon: 'layout-grid', cls: 'primary-button' },
  { href: '/vault', label: 'Back to Book Shelf', icon: 'library', cls: 'secondary-button' }
];

function showVaultLinkNotice(message, options = {}) {
  const notice = vaultEl('vault-link-notice');
  if (!notice) return;
  notice.textContent = '';
  notice.hidden = !message;
  if (!message) return;
  if (!options.recovery) {
    notice.textContent = message;
    return;
  }
  const text = document.createElement('p');
  text.className = 'vault-link-notice-text';
  text.textContent = message;
  notice.appendChild(text);
  const links = document.createElement('div');
  links.className = 'vault-recovery-links';
  // A member with no books has no Book Shelf tab; /vault would open another
  // section, so the shelf link only appears when there is a shelf to go back to.
  const hasShelf = !Array.isArray(vaultBooks) || vaultBooks.length > 0;
  VAULT_RECOVERY_LINKS.filter(link => hasShelf || link.href !== '/vault').forEach(link => {
    const a = document.createElement('a');
    a.className = link.cls;
    a.href = link.href;
    const icon = document.createElement('i');
    icon.setAttribute('data-lucide', link.icon);
    const label = document.createElement('span');
    label.textContent = link.label;
    a.appendChild(icon);
    a.appendChild(label);
    links.appendChild(a);
  });
  notice.appendChild(links);
  if (window.EEEStudio && EEEStudio.refreshIcons) EEEStudio.refreshIcons();
}

// WBR-519: the shelf header only promises books when there are books.
const BOOK_SHELF_COPY = {
  full: {
    title: 'Your personal digital bookshelf.',
    intro: 'Open books and guides you have received and pick up right where you left off on any device.'
  },
  empty: {
    title: 'Your bookshelf is empty for now.',
    intro: 'Nothing has been added to this account\u2019s shelf yet. Your Studio and Tools & Resources are open while you wait.'
  }
};

function setBookShelfHeader(kind) {
  const copy = BOOK_SHELF_COPY[kind] || BOOK_SHELF_COPY.full;
  const title = vaultEl('vault-books-title');
  const intro = vaultEl('vault-books-intro');
  if (title) title.textContent = copy.title;
  if (intro) intro.textContent = copy.intro;
}

// WBR-509: a missing or broken cover URL falls back once to Studio artwork.
// The dataset guard stops a retry loop if the fallback image fails too.
const VAULT_COURSE_COVER_FALLBACK = '/assets/eee/vault.png';
const VAULT_BOOK_COVER_FALLBACK = '/assets/covers/library-book-cover.png';

function vaultCoverFallbackFor(img) {
  return img.closest('.course-card-cover') ? VAULT_COURSE_COVER_FALLBACK : VAULT_BOOK_COVER_FALLBACK;
}

function handleVaultCoverError(event) {
  const img = event.currentTarget;
  if (!img || img.dataset.coverFallback === 'applied') return;
  img.dataset.coverFallback = 'applied';
  img.removeEventListener('error', handleVaultCoverError);
  const fallback = vaultCoverFallbackFor(img);
  if (img.getAttribute('src') !== fallback) img.setAttribute('src', fallback);
}

function attachVaultCoverFallbacks(container) {
  if (!container || typeof container.querySelectorAll !== 'function') return;
  container.querySelectorAll('.book-card-cover img, .course-card-cover img').forEach(img => {
    if (img.dataset.coverFallback) return;
    img.dataset.coverFallback = 'watching';
    img.addEventListener('error', handleVaultCoverError);
    // A cover that already failed before the listener was attached.
    if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) {
      handleVaultCoverError({ currentTarget: img });
    }
  });
}

function renderBookShelf() {
  const grid = vaultEl('vault-books-grid');
  const empty = vaultEl('vault-books-empty');
  const countEl = vaultEl('vault-books-count');
  if (!grid) return;

  if (booksState === 'loading') {
    if (countEl) countEl.textContent = 'Loading';
    grid.innerHTML = '<p class="book-shelf-status">Opening your library...</p>';
    if (empty) empty.hidden = true;
    return;
  }

  if (booksState === 'error') {
    if (countEl) countEl.textContent = 'Not loaded';
    grid.innerHTML = '<div class="book-shelf-status"><p>Your library could not load just now. Your books and saved pages are safe.</p>' +
      '<button class="secondary-button" type="button" data-books-retry><i data-lucide="refresh-cw"></i><span>Try again</span></button></div>';
    if (empty) empty.hidden = true;
    EEEStudio.refreshIcons();
    return;
  }

  if (!vaultBooks.length) {
    if (countEl) countEl.textContent = '0 titles';
    grid.innerHTML = '';
    setBookShelfHeader('empty');
    if (empty) empty.hidden = false;
    EEEStudio.refreshIcons();
    return;
  }

  setBookShelfHeader('full');
  if (empty) empty.hidden = true;
  // Worksheets sit on their own shelf below the books (David, 2026-11-29).
  // A book row carries shelf = 'books' or 'worksheets'; anything else is a book.
  const worksheets = vaultBooks.filter(book => book.shelf === 'worksheets');
  const books = vaultBooks.filter(book => book.shelf !== 'worksheets');
  if (countEl) {
    if (worksheets.length && books.length) {
      countEl.textContent = books.length + ' book' + (books.length === 1 ? '' : 's') +
        ' · ' + worksheets.length + ' worksheet' + (worksheets.length === 1 ? '' : 's');
    } else {
      countEl.textContent = vaultBooks.length + ' title' + (vaultBooks.length === 1 ? '' : 's');
    }
  }
  const shelfHeading = label => '<h2 class="book-shelf-heading">' + label + '</h2>';
  grid.innerHTML =
    (worksheets.length && books.length ? shelfHeading('Books') : '') +
    books.map(bookCardHtml).join('') +
    (worksheets.length ? shelfHeading('Worksheets') + worksheets.map(bookCardHtml).join('') : '');
  attachVaultCoverFallbacks(grid);
  applyVaultNewDots();

  EEEStudio.refreshIcons();
}

function usesWebFallback(book) {
  return Boolean(book && book.format === 'pdf' && !book.content_path && Array.isArray(book.chapters) && book.chapters.length > 0);
}

function bookCardHtml(book) {
  {
    const isWeb = book.format === 'web' || usesWebFallback(book);
    const isInteractive = book.format === 'interactive';
    const isWorksheet = book.shelf === 'worksheets';
    const badge = book.admin_preview ? 'Admin preview' : (isInteractive ? 'Interactive' : isWorksheet ? 'Worksheet' : isWeb ? 'Web book' : 'PDF book');
    let progressHtml = '';
    let actionLabel = isWorksheet ? 'Open worksheet' : 'Read book';
    if (isInteractive) {
      const items = ((book.interactive && book.interactive.items) || []).filter(item => !item.hidden);
      const answers = (book.progress && book.progress.answers) || {};
      const called = items.filter(item => answers[item.id]).length;
      if (called) {
        progressHtml = '<span class="book-progress-chip"><i data-lucide="check-circle"></i><span>' + called + ' of ' + items.length + ' called</span></span>';
        actionLabel = called < items.length ? 'Continue' : 'Open again';
      }
    } else if (book.progress_reset) {
      progressHtml = '<span class="book-progress-chip"><i data-lucide="refresh-cw"></i><span>Updated edition, starts from the beginning</span></span>';
    } else if (book.progress && !isWeb && book.progress.last_page) {
      progressHtml = '<span class="book-progress-chip"><i data-lucide="bookmark"></i><span>Page ' + vaultEscape(book.progress.last_page) + (book.page_count ? ' of ' + vaultEscape(book.page_count) : '') + '</span></span>';
      actionLabel = 'Continue reading';
    } else if (book.progress && isWeb && book.progress.last_chapter_id) {
      const chapters = Array.isArray(book.chapters) ? book.chapters : [];
      const chapter = chapters.find(c => c.id === book.progress.last_chapter_id);
      progressHtml = '<span class="book-progress-chip"><i data-lucide="bookmark"></i><span>' + vaultEscape(chapter ? chapter.title : 'Chapter saved') + '</span></span>';
      actionLabel = 'Continue reading';
    }

    const downloadBtn = book.download_enabled
      ? '<button class="secondary-button" type="button" data-download-slug="' + vaultEscape(book.slug) + '"><i data-lucide="download"></i><span>Download</span></button>'
      : '';

    return '<article class="book-card" data-book-slug="' + vaultEscape(book.slug) + '">' +
      '<div class="book-card-cover">' +
        '<img src="' + vaultEscape(book.cover_url || '/assets/covers/library-book-cover.png') + '" alt="Cover of ' + vaultEscape(book.title) + '">' +
        '<span class="book-format-badge">' + badge + '</span>' +
      '</div>' +
      '<div class="book-card-body">' +
        '<h2>' + vaultEscape(book.title) + '</h2>' +
        '<p class="book-card-subtitle">' + vaultEscape(book.subtitle || '') + '</p>' +
        '<p class="book-card-desc">' + vaultEscape(book.description || '') + '</p>' +
        progressHtml +
        '<div class="book-card-actions">' +
          '<button class="primary-button" type="button" data-read-slug="' + vaultEscape(book.slug) + '">' +
            '<i data-lucide="book-open"></i><span>' + actionLabel + '</span>' +
          '</button>' +
          downloadBtn +
        '</div>' +
      '</div>' +
    '</article>';
  }
}

async function loadBooks() {
  booksState = 'loading';
  renderBookShelf();
  try {
    const { data, error } = await vaultContext.sb.rpc('my_solution_vault_books');
    if (error || !Array.isArray(data)) throw error || new Error('Unexpected library response');
    vaultBooks = data;
    booksState = 'ready';
  } catch (err) {
    vaultBooks = [];
    booksState = 'error';
  }
  renderBookShelf();
  if (booksState === 'ready') refreshVaultNewAccess();
  return booksState === 'ready';
}

/* ── Classroom (Courses & Lesson Player) ───────────────────────────── */
let coursesState = 'idle';

function parseLessonDurationSeconds(raw) {
  if (!raw) return 0;
  const str = String(raw).trim();
  const hMatch = str.match(/(\d+)\s*h/i);
  const mMatch = str.match(/(\d+)\s*m/i);
  if (hMatch || mMatch) {
    return (hMatch ? Number(hMatch[1]) * 3600 : 0) + (mMatch ? Number(mMatch[1]) * 60 : 0);
  }
  const parts = str.split(':').map(Number);
  if (parts.length === 2 && parts.every(Number.isFinite)) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3 && parts.every(Number.isFinite)) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

function formatCourseDuration(lessons) {
  const totalSec = lessons.reduce((sum, l) => sum + parseLessonDurationSeconds(l && l.duration), 0);
  if (totalSec <= 0) return '';
  if (totalSec < 3600) {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return mins > 0 && secs > 0 && totalSec < 600
      ? mins + ':' + String(secs).padStart(2, '0')
      : Math.max(1, Math.round(totalSec / 60)) + ' min';
  }
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.round((totalSec % 3600) / 60);
  return mins > 0 ? hours + 'h ' + mins + 'm' : hours + 'h';
}

function summarizeCourseOutline(lessons) {
  const modules = [];
  lessons.forEach(l => {
    const m = l && l.module ? String(l.module) : '';
    if (m && !modules.includes(m)) modules.push(m);
  });
  return {
    lessonCount: lessons.length,
    moduleCount: modules.length,
    durationLabel: formatCourseDuration(lessons)
  };
}

function renderClassroom() {
  const grid = vaultEl('vault-courses-grid');
  const empty = vaultEl('vault-courses-empty');
  const countEl = vaultEl('vault-courses-count');
  if (!grid) return;

  if (countEl) {
    countEl.textContent = vaultCourses.length + ' course' + (vaultCourses.length === 1 ? '' : 's');
  }

  if (!vaultCourses.length) {
    grid.innerHTML = '';
    if (empty) empty.hidden = false;
    return;
  }

  if (empty) empty.hidden = true;
  grid.innerHTML = vaultCourses.map(course => {
    const lessons = Array.isArray(course.lessons) ? course.lessons : [];
    const progress = course.progress || {};
    const doneIds = Array.isArray(progress.completed_lesson_ids) ? progress.completed_lesson_ids : [];
    const badge = course.admin_preview ? 'Admin preview' : 'Course';
    const outline = summarizeCourseOutline(lessons);
    let progressHtml = '';
    let continueLine = '';
    let actionLabel = 'Start course';

    const metaParts = [
      '<span class="course-card-meta-item"><i data-lucide="layers"></i><span>' + outline.lessonCount + ' lesson' + (outline.lessonCount === 1 ? '' : 's') + '</span></span>'
    ];
    if (outline.moduleCount > 1) {
      metaParts.push('<span class="course-card-meta-item"><i data-lucide="folder"></i><span>' + outline.moduleCount + ' modules</span></span>');
    }
    if (outline.durationLabel) {
      metaParts.push('<span class="course-card-meta-item"><i data-lucide="clock"></i><span>' + vaultEscape(outline.durationLabel) + '</span></span>');
    }
    const metaHtml = lessons.length ? '<div class="course-card-meta">' + metaParts.join('') + '</div>' : '';

    if (progress.completed) {
      progressHtml = '<span class="book-progress-chip"><i data-lucide="check-circle"></i><span>Completed</span></span>';
      continueLine = '<p class="course-continue-line"><strong>Completed:</strong> All ' + lessons.length + ' lessons finished</p>';
      actionLabel = 'Open again';
    } else if (progress.last_lesson_id) {
      const idx = lessons.findIndex(l => l.id === progress.last_lesson_id);
      const currentLesson = idx >= 0 ? lessons[idx] : null;
      const lessonLabel = idx >= 0
        ? 'Lesson ' + (idx + 1) + ' of ' + lessons.length + (doneIds.length ? ' (' + doneIds.length + ' done)' : '')
        : (doneIds.length + ' of ' + lessons.length + ' done');
      progressHtml = '<span class="book-progress-chip"><i data-lucide="bookmark"></i><span>' + vaultEscape(lessonLabel) + '</span></span>';
      if (currentLesson && currentLesson.title) {
        continueLine = '<p class="course-continue-line"><strong>Continue where you left off:</strong> ' + vaultEscape(currentLesson.title) + '</p>';
      }
      actionLabel = 'Continue course';
    } else if (lessons.length && lessons[0] && lessons[0].title) {
      continueLine = '<p class="course-continue-line"><strong>Up next:</strong> ' + vaultEscape(lessons[0].title) + '</p>';
    }

    return '<article class="book-card" data-course-slug="' + vaultEscape(course.slug) + '">' +
      '<div class="book-card-cover course-card-cover">' +
        '<img src="' + vaultEscape(course.cover_url || '/assets/eee/vault.png') + '" alt="Cover of ' + vaultEscape(course.title) + '">' +
        '<span class="book-format-badge">' + badge + '</span>' +
      '</div>' +
      '<div class="book-card-body">' +
        '<h2>' + vaultEscape(course.title) + '</h2>' +
        '<p class="book-card-subtitle">' + vaultEscape(course.subtitle || '') + '</p>' +
        metaHtml +
        '<p class="book-card-desc">' + vaultEscape(course.description || '') + '</p>' +
        progressHtml +
        continueLine +
        '<div class="book-card-actions">' +
          '<button class="primary-button" type="button" data-course-slug="' + vaultEscape(course.slug) + '">' +
            '<i data-lucide="play-circle"></i><span>' + actionLabel + '</span>' +
          '</button>' +
        '</div>' +
      '</div>' +
    '</article>';
  }).join('');
  attachVaultCoverFallbacks(grid);
  applyVaultNewDots();

  EEEStudio.refreshIcons();
}

async function loadCourses() {
  coursesState = 'loading';
  try {
    const { data, error } = await vaultContext.sb.rpc('my_classroom_courses');
    if (error || !Array.isArray(data)) throw error || new Error('Unexpected classroom response');
    vaultCourses = data;
    coursesState = 'ready';
  } catch (err) {
    vaultCourses = [];
    coursesState = 'error';
  }
  renderClassroom();
  if (coursesState === 'ready') refreshVaultNewAccess();
  return coursesState === 'ready';
}

function getCourseCompletedIds(course) {
  const ids = course && course.progress && Array.isArray(course.progress.completed_lesson_ids)
    ? course.progress.completed_lesson_ids
    : [];
  return Array.from(new Set(ids.map(String)));
}

function saveCourseProgress(course, lessonId, doneIds, isCompleted) {
  if (!course || course.admin_preview) return;
  const slug = course.slug;
  const statusEl = vaultEl('course-save-status');
  vaultContext.sb.rpc('save_classroom_progress', {
    target_course_slug: slug,
    target_lesson_id: lessonId,
    target_completed_lesson_ids: doneIds,
    target_completed: isCompleted
  }).then(({ data, error }) => {
    if (error) {
      if (statusEl && activeCourse && activeCourse.slug === slug) {
        statusEl.textContent = 'Progress could not be saved right now. You can keep going.';
      }
      return;
    }
    if (statusEl && activeCourse && activeCourse.slug === slug && /could not be saved/.test(statusEl.textContent)) {
      statusEl.textContent = 'Progress saved.';
    }
    course.progress = Object.assign({}, course.progress || {}, {
      last_lesson_id: (data && data.last_lesson_id) || lessonId,
      completed_lesson_ids: (data && data.completed_lesson_ids) || doneIds,
      completed: data && typeof data.completed === 'boolean' ? data.completed : isCompleted
    });
  });
}

// WBR-501: a lesson resource that points at a Book Shelf book opens that book
// here in Studio, in the same tab, instead of a new browser tab. Only Studio
// hosts and the /vault path count, and the slug must be a plain shelf slug.
const BOOK_SHELF_HOSTS = ['studio.coloradomastermind.com'];

function bookShelfSlugFromUrl(rawUrl) {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    const sameHost = parsed.origin === window.location.origin || BOOK_SHELF_HOSTS.includes(parsed.hostname);
    if (!sameHost || (parsed.protocol !== 'https:' && parsed.origin !== window.location.origin)) return null;
    if (parsed.pathname.replace(/\/+$/, '') !== '/vault') return null;
    const slug = (parsed.searchParams.get('book') || '').toLowerCase();
    return /^[a-z0-9][a-z0-9-]{1,79}$/.test(slug) ? slug : null;
  } catch (e) {
    return null;
  }
}

function lessonResourceList(lesson) {
  const resources = [];
  if (Array.isArray(lesson.resources)) {
    lesson.resources.forEach(r => {
      if (r && r.url && /^https:\/\//i.test(r.url)) {
        resources.push({ title: r.title || 'Open lesson resource', url: r.url, bookSlug: bookShelfSlugFromUrl(r.url) });
      }
    });
  }
  if (lesson.asset_url && /^https:\/\//i.test(lesson.asset_url) && !resources.some(r => r.url === lesson.asset_url)) {
    resources.push({ title: lesson.asset_label || 'Open lesson resource', url: lesson.asset_url, bookSlug: bookShelfSlugFromUrl(lesson.asset_url) });
  }
  return resources;
}

function bookShelfTitle(slug) {
  const book = Array.isArray(vaultBooks) ? vaultBooks.find(b => b.slug === slug) : null;
  return book && book.title ? String(book.title) : '';
}

function renderLessonResources(mediaEl, resources) {
  const books = resources.filter(r => r.bookSlug);
  const others = resources.filter(r => !r.bookSlug);

  if (books.length) {
    const cardWrap = document.createElement('div');
    cardWrap.className = 'course-resource-cards';
    books.forEach(item => {
      const card = document.createElement('div');
      card.className = 'course-resource-card';
      const icon = document.createElement('i');
      icon.setAttribute('data-lucide', 'book-open');
      icon.className = 'course-resource-icon';
      const text = document.createElement('div');
      text.className = 'course-resource-text';
      const kicker = document.createElement('span');
      kicker.className = 'course-resource-kicker';
      kicker.textContent = 'On your Book Shelf';
      const title = document.createElement('strong');
      title.textContent = bookShelfTitle(item.bookSlug) || item.title.replace(/^Open\s+/i, '').replace(/\s+on your Book Shelf$/i, '');
      text.appendChild(kicker);
      text.appendChild(title);
      const link = document.createElement('a');
      link.className = 'primary-button course-resource-open';
      link.href = '/vault?book=' + encodeURIComponent(item.bookSlug);
      link.dataset.bookSlug = item.bookSlug;
      const linkIcon = document.createElement('i');
      linkIcon.setAttribute('data-lucide', 'library');
      const linkLabel = document.createElement('span');
      linkLabel.textContent = 'Open in Book Shelf';
      link.appendChild(linkIcon);
      link.appendChild(linkLabel);
      card.appendChild(icon);
      card.appendChild(text);
      card.appendChild(link);
      cardWrap.appendChild(card);
    });
    mediaEl.appendChild(cardWrap);
  }

  if (others.length) {
    const resWrap = document.createElement('div');
    resWrap.className = 'course-resource-list';
    others.forEach(item => {
      const link = document.createElement('a');
      link.className = 'secondary-button';
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = item.title;
      resWrap.appendChild(link);
    });
    mediaEl.appendChild(resWrap);
  }
  if (window.EEEStudio && EEEStudio.refreshIcons) EEEStudio.refreshIcons();
}

function vadooEmbedUrl(rawUrl) {
  if (!rawUrl || !/^https:\/\//i.test(rawUrl)) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname !== 'api.vadoo.tv') return null;
    const vid = parsed.searchParams.get('vid') || parsed.searchParams.get('id');
    if (!vid || !/^[A-Za-z0-9_-]{8,80}$/.test(vid)) return null;
    return 'https://api.vadoo.tv/iframe_test?id=' + encodeURIComponent(vid);
  } catch (e) {
    return null;
  }
}

// WBR-501: a thin progress bar under the rail heading, built as DOM nodes.
function renderCourseProgressBar(progressEl, percent) {
  const head = progressEl.closest('.course-rail-head');
  if (!head || !head.parentElement) return;
  let track = head.parentElement.querySelector('.course-progress-track');
  if (!track) {
    track = document.createElement('div');
    track.className = 'course-progress-track';
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', 'Course progress');
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    const fill = document.createElement('span');
    fill.className = 'course-progress-fill';
    track.appendChild(fill);
    head.insertAdjacentElement('afterend', track);
  }
  const safe = Math.max(0, Math.min(100, percent));
  track.setAttribute('aria-valuenow', String(safe));
  track.firstElementChild.style.width = safe + '%';
}

function renderCourseRail(course, activeIdx) {
  const listEl = vaultEl('course-lesson-list');
  if (!listEl) return;
  const lessons = Array.isArray(course.lessons) ? course.lessons : [];
  const doneSet = new Set(getCourseCompletedIds(course));
  const progressEl = vaultEl('course-rail-progress');
  if (progressEl) {
    const doneCount = lessons.filter(l => doneSet.has(String(l.id))).length;
    progressEl.textContent = lessons.length ? (doneCount + ' of ' + lessons.length + ' done') : '';
    renderCourseProgressBar(progressEl, lessons.length ? Math.round((doneCount / lessons.length) * 100) : 0);
  }
  listEl.textContent = '';

  const moduleCounts = new Map();
  lessons.forEach(l => {
    const m = l && l.module ? String(l.module) : '';
    if (!m) return;
    const entry = moduleCounts.get(m) || { total: 0, done: 0 };
    entry.total += 1;
    if (doneSet.has(String(l.id))) entry.done += 1;
    moduleCounts.set(m, entry);
  });

  let lastModule = null;
  lessons.forEach((lesson, idx) => {
    const modName = lesson.module ? String(lesson.module) : '';
    if (modName && modName !== lastModule) {
      lastModule = modName;
      const modLi = document.createElement('li');
      modLi.className = 'course-module-heading';
      const modTitle = document.createElement('span');
      modTitle.textContent = modName;
      const stats = moduleCounts.get(modName) || { total: 1, done: 0 };
      const modCount = document.createElement('span');
      modCount.className = 'course-module-count';
      modCount.textContent = stats.done > 0
        ? (stats.done + '/' + stats.total)
        : (stats.total + ' lesson' + (stats.total === 1 ? '' : 's'));
      modLi.appendChild(modTitle);
      modLi.appendChild(modCount);
      listEl.appendChild(modLi);
    }

    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.lessonIdx = String(idx);
    btn.className = 'course-lesson-item' +
      (idx === activeIdx ? ' is-active' : '') +
      (doneSet.has(String(lesson.id)) ? ' is-done' : '');

    const num = document.createElement('span');
    num.className = 'course-lesson-num';
    num.textContent = doneSet.has(String(lesson.id)) ? '✓' : String(idx + 1);

    const label = document.createElement('span');
    label.className = 'course-lesson-title';
    label.textContent = lesson.title || ('Lesson ' + (idx + 1));

    btn.appendChild(num);
    btn.appendChild(label);
    if (lesson.duration) {
      const dur = document.createElement('span');
      dur.className = 'course-lesson-time';
      dur.textContent = String(lesson.duration);
      btn.appendChild(dur);
    }
    li.appendChild(btn);
    listEl.appendChild(li);
  });
}

function showCourseLesson(idx, options) {
  if (!activeCourse) return;
  const lessons = Array.isArray(activeCourse.lessons) ? activeCourse.lessons : [];
  if (!lessons.length) return;
  const clamped = Math.max(0, Math.min(lessons.length - 1, idx));
  currentCourseLessonIdx = clamped;
  const lesson = lessons[clamped];

  const selectEl = vaultEl('course-lesson-select');
  if (selectEl) selectEl.value = String(clamped);

  const moduleEl = vaultEl('course-lesson-module');
  if (moduleEl) {
    moduleEl.textContent = lesson.module || '';
    moduleEl.hidden = !lesson.module;
  }

  const durEl = vaultEl('course-lesson-duration');
  if (durEl) {
    durEl.textContent = lesson.duration ? String(lesson.duration) : '';
    durEl.hidden = !lesson.duration;
  }

  vaultEl('course-lesson-heading').textContent = lesson.title || ('Lesson ' + (clamped + 1));

  const mediaEl = vaultEl('course-lesson-media');
  if (mediaEl) {
    mediaEl.textContent = '';
    const videoUrl = lesson.video_url && /^https:\/\//i.test(lesson.video_url) ? lesson.video_url : '';
    const embedUrl = videoUrl ? vadooEmbedUrl(videoUrl) : null;
    const resources = lessonResourceList(lesson);

    if (embedUrl) {
      const frameWrap = document.createElement('div');
      frameWrap.className = 'course-video-frame';
      const iframe = document.createElement('iframe');
      iframe.src = embedUrl;
      iframe.title = lesson.title || 'Lesson video';
      iframe.loading = 'lazy';
      iframe.allow = 'autoplay; fullscreen; picture-in-picture';
      iframe.allowFullscreen = true;
      iframe.referrerPolicy = 'no-referrer-when-downgrade';
      frameWrap.appendChild(iframe);
      mediaEl.appendChild(frameWrap);

      const actions = document.createElement('div');
      actions.className = 'course-video-actions';
      const link = document.createElement('a');
      link.className = 'secondary-button';
      link.href = videoUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Open video in new tab';
      actions.appendChild(link);
      mediaEl.appendChild(actions);
    } else if (videoUrl) {
      const lowerUrl = videoUrl.toLowerCase().split('?')[0];
      const isDirectVideo = lowerUrl.endsWith('.mp4') || lowerUrl.endsWith('.webm') || lowerUrl.endsWith('.m3u8');
      if (isDirectVideo) {
        const probe = document.createElement('video');
        const canPlay = lowerUrl.endsWith('.m3u8')
          ? Boolean(probe.canPlayType && probe.canPlayType('application/vnd.apple.mpegurl'))
          : true;
        if (canPlay) {
          const frameWrap = document.createElement('div');
          frameWrap.className = 'course-video-frame';
          probe.controls = true;
          probe.playsInline = true;
          probe.preload = 'metadata';
          probe.src = videoUrl;
          probe.title = lesson.title || 'Lesson video';
          frameWrap.appendChild(probe);
          mediaEl.appendChild(frameWrap);
        }
      }
      const actions = document.createElement('div');
      actions.className = 'course-video-actions';
      const link = document.createElement('a');
      link.className = 'secondary-button';
      link.href = videoUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Open lesson video';
      actions.appendChild(link);
      mediaEl.appendChild(actions);
    }

    if (resources.length) renderLessonResources(mediaEl, resources);

    mediaEl.hidden = !videoUrl && resources.length === 0;
  }

  const bodyEl = vaultEl('course-lesson-body');
  bodyEl.textContent = '';
  for (const para of String(lesson.body || lesson.content || '').split(/\n\s*\n/).filter(Boolean)) {
    const p = document.createElement('p');
    p.textContent = para.trim();
    bodyEl.appendChild(p);
  }

  const doneIds = getCourseCompletedIds(activeCourse);
  const isDone = doneIds.includes(String(lesson.id));
  const completeBtn = vaultEl('course-complete-btn');
  if (completeBtn) {
    completeBtn.classList.toggle('primary-button', isDone);
    completeBtn.classList.toggle('secondary-button', !isDone);
    const labelSpan = completeBtn.querySelector('span');
    const isLast = clamped === lessons.length - 1;
    if (labelSpan) labelSpan.textContent = isDone ? 'Lesson completed' : (isLast ? 'Mark complete' : 'Mark complete and continue');
    completeBtn.setAttribute('aria-pressed', isDone ? 'true' : 'false');
  }

  vaultEl('course-prev-lesson').disabled = clamped === 0;
  vaultEl('course-next-lesson').disabled = clamped === lessons.length - 1;
  renderCourseRail(activeCourse, clamped);

  const skipSave = options && options.skipSave;
  if (!skipSave && lesson.id && lesson.id !== courseLastSavedLesson) {
    courseLastSavedLesson = lesson.id;
    const allDone = lessons.length > 0 && lessons.every(l => doneIds.includes(String(l.id)));
    saveCourseProgress(activeCourse, String(lesson.id), doneIds, allDone);
  }
  if (!skipSave && window.scrollY > 120) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function toggleCurrentLessonComplete() {
  if (!activeCourse) return;
  const lessons = Array.isArray(activeCourse.lessons) ? activeCourse.lessons : [];
  const lesson = lessons[currentCourseLessonIdx];
  if (!lesson || !lesson.id) return;

  const doneSet = new Set(getCourseCompletedIds(activeCourse));
  const id = String(lesson.id);
  if (doneSet.has(id)) {
    doneSet.delete(id);
  } else {
    doneSet.add(id);
  }
  const doneIds = Array.from(doneSet);
  const allDone = lessons.length > 0 && lessons.every(l => doneSet.has(String(l.id)));

  activeCourse.progress = Object.assign({}, activeCourse.progress || {}, {
    last_lesson_id: id,
    completed_lesson_ids: doneIds,
    completed: allDone
  });

  // WBR-501: marking a lesson done moves straight on to the next one, and the
  // saved resume point is the lesson the member lands on. Unmarking stays put.
  const statusEl = vaultEl('course-save-status');
  const justCompleted = doneSet.has(id);
  const nextIdx = currentCourseLessonIdx + 1;
  if (justCompleted && nextIdx < lessons.length && lessons[nextIdx] && lessons[nextIdx].id) {
    const nextId = String(lessons[nextIdx].id);
    activeCourse.progress.last_lesson_id = nextId;
    courseLastSavedLesson = nextId;
    saveCourseProgress(activeCourse, nextId, doneIds, allDone);
    showCourseLesson(nextIdx, { skipSave: true });
    if (statusEl) statusEl.textContent = 'Saved. On to the next lesson.';
    if (window.scrollY > 120) window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  saveCourseProgress(activeCourse, id, doneIds, allDone);
  showCourseLesson(currentCourseLessonIdx, { skipSave: true });
  if (statusEl) {
    statusEl.textContent = allDone
      ? 'Course complete. Every lesson is marked done, and you can come back to any of them.'
      : '';
  }
}

function openCourse(course) {
  markVaultItemOpened('course', course && course.slug);
  activeCourse = course;
  const player = vaultEl('vault-course-player');
  const coursesSec = vaultEl('vault-courses-section');
  const booksSec = vaultEl('vault-books-section');
  const videosSec = vaultEl('vault-videos-section');
  const tabs = vaultEl('vault-tabs');
  if (coursesSec) coursesSec.hidden = true;
  if (booksSec) booksSec.hidden = true;
  if (videosSec) videosSec.hidden = true;
  if (tabs) tabs.hidden = true;
  if (player) player.hidden = false;
  showVaultLinkNotice('');

  vaultEl('course-player-title').textContent = course.title;
  vaultEl('course-player-subtitle').textContent = course.subtitle || '';
  const statusEl = vaultEl('course-save-status');
  if (statusEl) statusEl.textContent = '';

  const lessons = Array.isArray(course.lessons) ? course.lessons : [];
  const selectEl = vaultEl('course-lesson-select');
  if (selectEl) {
    selectEl.textContent = '';
    lessons.forEach((l, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = (idx + 1) + '. ' + (l.title || ('Lesson ' + (idx + 1)));
      selectEl.appendChild(opt);
    });
  }

  const savedId = course.progress && course.progress.last_lesson_id;
  courseLastSavedLesson = savedId || null;
  const startIdx = savedId ? Math.max(0, lessons.findIndex(l => l.id === savedId)) : 0;
  showCourseLesson(startIdx, { skipSave: true });
  EEEStudio.refreshIcons();
  window.scrollTo(0, 0);
}

function closeCoursePlayer() {
  const player = vaultEl('vault-course-player');
  if (player) player.hidden = true;
  activeCourse = null;
  const tabs = vaultEl('vault-tabs');
  if (tabs && tabs.dataset.forcedHidden !== 'true') tabs.hidden = false;
  showSection('courses');
  renderClassroom();
}

const BOOK_FILE_BYTES = 505492;

async function signedBookUrl(book, download) {
  if (!book || !book.content_path) throw new Error('This book has no file yet.');
  const options = download ? { download: book.download_filename || true } : undefined;
  const { data, error } = await vaultContext.sb.storage.from(BOOK_BUCKET).createSignedUrl(book.content_path, 120, options);
  if (error || !data || !data.signedUrl) throw error || new Error('No file link');
  // The browser opens this URL itself, so count the largest book's measured size.
  if (window.StudioEgress) StudioEgress.note('storage-book', BOOK_FILE_BYTES);
  return data.signedUrl;
}

async function downloadBook(book, onError) {
  try {
    window.location.assign(await signedBookUrl(book, true));
  } catch (err) {
    onError('The download is not available right now. Reading here in Studio still works.');
  }
}

/* ── PDF Reader ─────────────────────────────────────────────────────── */
// One path changes the page (goToPdfPage), so buttons, the page box and the
// arrow keys all clamp and save the same way. Opening a book never writes;
// only a page change does, debounced, and the pending save is flushed when the
// reader closes or the tab is hidden, so the last page is not lost.
let pdfLoadToken = 0;
let pdfRenderTask = null;
let pdfSavePending = null;
let pdfLastSaved = null;

function openPdfReader(book) {
  activeBook = book;
  const reader = vaultEl('vault-pdf-reader');
  const booksSec = vaultEl('vault-books-section');
  const videosSec = vaultEl('vault-videos-section');
  const tabs = vaultEl('vault-tabs');
  if (booksSec) booksSec.hidden = true;
  if (vaultEl('vault-courses-section')) vaultEl('vault-courses-section').hidden = true;
  if (videosSec) videosSec.hidden = true;
  if (tabs) tabs.hidden = true;
  if (reader) reader.hidden = false;
  showVaultLinkNotice('');

  vaultEl('pdf-reader-title').textContent = book.title;
  vaultEl('pdf-reader-subtitle').textContent = book.subtitle || '';
  const downloadBtn = vaultEl('pdf-download-btn');
  if (downloadBtn) downloadBtn.hidden = !book.download_enabled;

  const saved = book.progress && Number(book.progress.last_page);
  currentPdfPage = Number.isFinite(saved) && saved >= 1 ? saved : 1;
  pdfLastSaved = { slug: book.slug, page: currentPdfPage };

  const canvas = vaultEl('pdf-canvas');
  if (canvas) { canvas.width = 0; canvas.height = 0; }
  showPdfEnd(0);
  vaultEl('pdf-page-count').textContent = book.page_count || '-';
  vaultEl('pdf-page-num').value = currentPdfPage;
  showPdfNotice(book.progress_reset ? 'This book was updated since you last read it, so it opens at the start.' : 'Opening your book...');

  loadPdfDocument(book);
  EEEStudio.refreshIcons();
  window.scrollTo(0, 0);
}

function closePdfReader() {
  flushPdfSave();
  pdfLoadToken++;
  if (pdfRenderTask) { try { pdfRenderTask.cancel(); } catch (e) {} pdfRenderTask = null; }
  if (pdfDoc) { try { pdfDoc.destroy(); } catch (e) {} }
  pdfDoc = null;
  pdfRendering = false;
  pdfPendingPage = null;

  const reader = vaultEl('vault-pdf-reader');
  if (reader) reader.hidden = true;
  const tabs = vaultEl('vault-tabs');
  if (tabs && !tabs.dataset.forcedHidden) tabs.hidden = false;
  const booksSec = vaultEl('vault-books-section');
  if (booksSec) booksSec.hidden = false;
  showPdfNotice('');

  activeBook = null;
  loadBooks().catch(console.error);
}

async function loadPdfDocument(book) {
  const token = ++pdfLoadToken;
  const canvasWrap = vaultEl('pdf-canvas-wrap');
  if (canvasWrap) canvasWrap.scrollTop = 0;

  if (!window.pdfjsLib) {
    showPdfNotice('The book viewer could not load. Refresh the page to try again.');
    return;
  }

  let url;
  try {
    url = await signedBookUrl(book, false);
  } catch (err) {
    if (token === pdfLoadToken) showPdfNotice('This book file is not available right now. Your access and saved page are safe; please try again later.');
    return;
  }

  try {
    const doc = await window.pdfjsLib.getDocument({ url }).promise;
    if (token !== pdfLoadToken) { doc.destroy(); return; }
    pdfDoc = doc;
    vaultEl('pdf-page-count').textContent = pdfDoc.numPages;
    vaultEl('pdf-page-num').max = pdfDoc.numPages;
    currentPdfPage = Math.max(1, Math.min(pdfDoc.numPages, currentPdfPage));
    showPdfNotice(book.progress_reset ? 'This book was updated since you last read it, so it opens at the start.' : '');
    applyPdfFit('open');
  } catch (err) {
    if (token === pdfLoadToken) showPdfNotice('This book could not be opened. Check your connection and try again.');
  }
}

// Fit fills the width so the words are big enough to read, and the reader
// scrolls down the page (David, 2026-12-31: "fit should make it wide screen so
// it's readable, not to fit the full page on the screen top to bottom"). A book
// still opens at a comfortable column, not the whole width of a large monitor
// (David, 2026-11-19: "the book is appearing oversized"). On a phone the two
// are the same size. pdfFitMode is null once someone zooms by hand, so a
// resize or a turned phone only refits a page that was already fitted.
const PDF_OPEN_WIDTH = 960;
const PDF_MAX_SCALE = 4;
let pdfFitMode = 'open';

function applyPdfFit(mode) {
  if (!pdfDoc) return;
  pdfFitMode = mode;
  const token = pdfLoadToken;
  const wrap = vaultEl('pdf-canvas-wrap');
  let width = 800;
  if (wrap) {
    const pad = window.getComputedStyle(wrap);
    width = Math.max(240, wrap.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight));
  }
  if (mode === 'open') width = Math.min(width, PDF_OPEN_WIDTH);
  pdfDoc.getPage(currentPdfPage).then(page => {
    if (token !== pdfLoadToken || pdfFitMode !== mode) return;
    pdfScale = Math.max(0.4, Math.min(PDF_MAX_SCALE, width / page.getViewport({ scale: 1.0 }).width));
    queueRenderPage(currentPdfPage);
  }).catch(() => queueRenderPage(currentPdfPage));
}

function zoomPdf(step) {
  if (!pdfDoc) return;
  pdfFitMode = null;
  pdfScale = Math.max(0.4, Math.min(PDF_MAX_SCALE, pdfScale + step));
  queueRenderPage(currentPdfPage);
}

// Space and Page Down read on down the page and turn it at the bottom, and
// Shift+Space and Page Up do the reverse, landing at the foot of the page
// before.
function readPdfOn(direction) {
  const wrap = vaultEl('pdf-canvas-wrap');
  if (!wrap || !pdfDoc) return;
  const bottom = wrap.scrollHeight - wrap.clientHeight;
  const atEdge = direction > 0 ? wrap.scrollTop >= bottom - 4 : wrap.scrollTop <= 4;
  if (!atEdge) {
    wrap.scrollTop += direction * wrap.clientHeight * 0.85;
    return;
  }
  const before = currentPdfPage;
  goToPdfPage(currentPdfPage + direction);
  if (direction < 0 && currentPdfPage !== before) wrap.scrollTop = wrap.scrollHeight;
}

function renderPdfPage(num) {
  if (!pdfDoc) return;
  pdfRendering = true;
  const token = pdfLoadToken;
  vaultEl('pdf-page-num').value = num;
  if (num < pdfDoc.numPages) showPdfEnd(num);
  const prevBtn = vaultEl('pdf-prev');
  const nextBtn = vaultEl('pdf-next');
  if (prevBtn) prevBtn.disabled = num <= 1;
  if (nextBtn) nextBtn.disabled = num >= pdfDoc.numPages;
  for (const id of ['pdf-side-prev', 'pdf-foot-prev']) if (vaultEl(id)) vaultEl(id).disabled = num <= 1;
  for (const id of ['pdf-side-next', 'pdf-foot-next']) if (vaultEl(id)) vaultEl(id).disabled = num >= pdfDoc.numPages;

  pdfDoc.getPage(num).then(page => {
    if (token !== pdfLoadToken) return;
    const canvas = vaultEl('pdf-canvas');
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    const viewport = page.getViewport({ scale: pdfScale });
    canvas.width = Math.floor(viewport.width * ratio);
    canvas.height = Math.floor(viewport.height * ratio);
    vaultEl('pdf-page').style.width = Math.floor(viewport.width) + 'px';
    const linkLayer = vaultEl('pdf-link-layer');
    if (linkLayer) linkLayer.textContent = '';
    pdfRenderTask = page.render({
      canvasContext: canvas.getContext('2d'),
      viewport,
      transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null
    });
    return pdfRenderTask.promise.then(() => {
      if (token === pdfLoadToken) showPdfEnd(num);
      return renderPdfLinks(page, viewport, token);
    });
  }).catch(() => {}).then(() => {
    pdfRenderTask = null;
    pdfRendering = false;
    if (pdfPendingPage !== null) {
      const next = pdfPendingPage;
      pdfPendingPage = null;
      renderPdfPage(next);
    }
  });
}

// The page is drawn as an image, so its links are laid over it as real
// anchors, positioned in percentages so they scale with the page. Jumps
// inside the book go through goToPdfPage (and save the page like any other
// move); outside links open in a new tab so the reader keeps their place.
// Only http, https and mailto links are made clickable.
async function renderPdfLinks(page, viewport, token) {
  const layer = vaultEl('pdf-link-layer');
  if (!layer || !pdfDoc) return;
  let annotations = [];
  try { annotations = await page.getAnnotations(); } catch (e) { return; }
  if (token !== pdfLoadToken) return;
  layer.textContent = '';
  for (const annotation of annotations) {
    if (annotation.subtype !== 'Link' || !annotation.rect) continue;
    const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(annotation.rect);
    const link = document.createElement('a');
    link.className = 'pdf-link';
    link.style.left = (Math.min(x1, x2) / viewport.width * 100) + '%';
    link.style.top = (Math.min(y1, y2) / viewport.height * 100) + '%';
    link.style.width = (Math.abs(x2 - x1) / viewport.width * 100) + '%';
    link.style.height = (Math.abs(y2 - y1) / viewport.height * 100) + '%';

    if (annotation.url) {
      let url;
      try { url = new URL(annotation.url); } catch (e) { continue; }
      if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) continue;
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = url.protocol === 'mailto:' ? url.pathname : url.host;
      link.setAttribute('aria-label', 'Open ' + link.title + ' in a new tab');
    } else if (annotation.dest) {
      link.href = '#';
      link.setAttribute('aria-label', 'Go to another page in this book');
      link.addEventListener('click', event => {
        event.preventDefault();
        goToPdfDestination(annotation.dest);
      });
    } else {
      continue;
    }
    layer.appendChild(link);
  }
}

async function goToPdfDestination(dest) {
  if (!pdfDoc) return;
  try {
    const explicit = typeof dest === 'string' ? await pdfDoc.getDestination(dest) : dest;
    if (!Array.isArray(explicit) || !explicit.length) return;
    const target = explicit[0];
    const pageIndex = typeof target === 'number' ? target : await pdfDoc.getPageIndex(target);
    goToPdfPage(pageIndex + 1);
  } catch (e) {
    showPdfNotice('That link could not be followed. You can use the page box to jump instead.');
  }
}

// A book can carry a closing note under the page buttons on its last page. It
// waits until that page is drawn, so the note never shows before the page does,
// and it never covers the book's own links.
function showPdfEnd(num) {
  for (const end of document.querySelectorAll('[data-end-of-book]')) {
    end.hidden = !(pdfDoc && activeBook && end.dataset.endOfBook === activeBook.slug && num >= pdfDoc.numPages);
  }
}

function queueRenderPage(num) {
  if (pdfRendering) {
    pdfPendingPage = num;
  } else {
    renderPdfPage(num);
  }
}

function goToPdfPage(num) {
  if (!pdfDoc || !Number.isFinite(num)) return;
  const page = Math.max(1, Math.min(pdfDoc.numPages, Math.round(num)));
  vaultEl('pdf-page-num').value = page;
  if (page === currentPdfPage) return;
  currentPdfPage = page;
  queueRenderPage(page);
  queueSavePage(page);
  const wrap = vaultEl('pdf-canvas-wrap');
  if (wrap) wrap.scrollTop = 0;
}

function showPdfNotice(msg) {
  const n = vaultEl('pdf-notice');
  if (!n) return;
  n.textContent = msg || '';
  n.hidden = !msg;
}

function queueSavePage(page) {
  // An admin previewing a book they do not hold has no reading position to keep.
  if (!activeBook || activeBook.admin_preview) return;
  pdfSavePending = {
    slug: activeBook.slug,
    page,
    completed: pdfDoc && page >= pdfDoc.numPages ? true : null
  };
  clearTimeout(pdfSaveTimer);
  pdfSaveTimer = setTimeout(flushPdfSave, 1200);
}

async function flushPdfSave() {
  clearTimeout(pdfSaveTimer);
  pdfSaveTimer = null;
  const pending = pdfSavePending;
  pdfSavePending = null;
  if (!pending) return;
  if (pdfLastSaved && pdfLastSaved.slug === pending.slug && pdfLastSaved.page === pending.page) return;
  try {
    const { error } = await vaultContext.sb.rpc('save_solution_vault_progress', {
      target_book_slug: pending.slug,
      target_page: pending.page,
      target_completed: pending.completed
    });
    if (error) throw error;
    pdfLastSaved = { slug: pending.slug, page: pending.page };
    if (activeBook && activeBook.slug === pending.slug && pdfDoc) showPdfNotice('');
  } catch (e) {
    if (activeBook && activeBook.slug === pending.slug) showPdfNotice('Your page could not be saved just now. You can keep reading.');
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushPdfSave();
});
window.addEventListener('pagehide', () => { flushPdfSave(); });

/* ── Web Book Reader ────────────────────────────────────────────────── */
let webLastSavedChapter = null;

function openWebReader(book) {
  activeBook = book;
  const reader = vaultEl('vault-web-reader');
  const booksSec = vaultEl('vault-books-section');
  const videosSec = vaultEl('vault-videos-section');
  const tabs = vaultEl('vault-tabs');
  if (booksSec) booksSec.hidden = true;
  if (vaultEl('vault-courses-section')) vaultEl('vault-courses-section').hidden = true;
  if (videosSec) videosSec.hidden = true;
  if (tabs) tabs.hidden = true;
  if (reader) reader.hidden = false;
  showVaultLinkNotice('');

  vaultEl('web-reader-title').textContent = book.title;
  vaultEl('web-reader-subtitle').textContent = book.progress_reset
    ? 'Updated edition: starting from the first chapter.'
    : (book.subtitle || 'Web book');

  const chapters = Array.isArray(book.chapters) ? book.chapters : [];
  const select = vaultEl('web-chapter-select');
  select.innerHTML = chapters.map((ch, i) => '<option value="' + i + '">' + vaultEscape(ch.title || ('Chapter ' + (i + 1))) + '</option>').join('');

  let startIdx = 0;
  webLastSavedChapter = book.progress && book.progress.last_chapter_id ? book.progress.last_chapter_id : null;
  if (webLastSavedChapter) {
    const found = chapters.findIndex(c => c.id === webLastSavedChapter);
    if (found >= 0) startIdx = found;
  }

  showWebChapter(startIdx);
  EEEStudio.refreshIcons();
  window.scrollTo(0, 0);
}

function closeWebReader() {
  const reader = vaultEl('vault-web-reader');
  if (reader) reader.hidden = true;
  const tabs = vaultEl('vault-tabs');
  if (tabs && !tabs.dataset.forcedHidden) tabs.hidden = false;
  const booksSec = vaultEl('vault-books-section');
  if (booksSec) booksSec.hidden = false;
  activeBook = null;
  loadBooks().catch(console.error);
}

function showWebChapter(idx) {
  if (!activeBook || !Array.isArray(activeBook.chapters) || !activeBook.chapters.length) return;
  const chapters = activeBook.chapters;
  idx = Math.max(0, Math.min(chapters.length - 1, idx));
  currentWebChapterIdx = idx;
  const ch = chapters[idx];
  vaultEl('web-chapter-select').value = idx;
  vaultEl('web-chapter-heading').textContent = ch.title || ('Chapter ' + (idx + 1));

  // Plain text only: paragraphs are text nodes, so no markup in content runs.
  const bodyEl = vaultEl('web-body-text');
  bodyEl.textContent = '';
  for (const para of String(ch.content || ch.body || '').split(/\n\s*\n/).filter(Boolean)) {
    const p = document.createElement('p');
    p.textContent = para.trim();
    bodyEl.appendChild(p);
  }

  vaultEl('web-prev-chapter').disabled = idx === 0;
  vaultEl('web-next-chapter').disabled = idx === chapters.length - 1;

  // Save only a real chapter change, never the act of opening.
  if (ch.id && ch.id !== webLastSavedChapter && !activeBook.admin_preview) {
    const slug = activeBook.slug;
    webLastSavedChapter = ch.id;
    vaultContext.sb.rpc('save_solution_vault_progress', {
      target_book_slug: slug,
      target_chapter_id: ch.id,
      target_completed: idx === chapters.length - 1 ? true : null
    }).then(({ error }) => {
      if (error && activeBook && activeBook.slug === slug) {
        vaultEl('web-reader-subtitle').textContent = 'Your chapter could not be saved just now. You can keep reading.';
      }
    });
  }
}

/* ── Interactive Book Reader ────────────────────────────────────────── */
// An interactive book is a list of claims the reader calls before each is
// revealed. Content comes from the database as data and is built here from
// text nodes only (**double asterisks** become bold), so nothing in it runs as
// code. Answers are saved per claim id, so claims David adds later appear as
// New without disturbing anyone's earlier answers.
const VI_NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
let viBook = null;
let viAnswers = {};

function viFill(text, vars) {
  return String(text || '').replace(/\{(total|total_word|doubted)\}/g, (m, key) => (vars[key] == null ? m : String(vars[key])));
}

function viRich(el, text) {
  el.textContent = '';
  String(text || '').split(/(\*\*[^*]+\*\*)/g).forEach(part => {
    if (!part) return;
    if (/^\*\*[^*]+\*\*$/.test(part)) {
      const b = document.createElement('b');
      b.textContent = part.slice(2, -2);
      el.appendChild(b);
    } else {
      el.appendChild(document.createTextNode(part));
    }
  });
  return el;
}

function viNode(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function viLoadFonts() {
  if (document.getElementById('vi-fonts')) return;
  const link = document.createElement('link');
  link.id = 'vi-fonts';
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Lora:ital,wght@0,500;0,600;1,500;1,600&family=Oswald:wght@400;500&family=Permanent+Marker&display=swap';
  document.head.appendChild(link);
}

function viVisibleItems(content) {
  return (Array.isArray(content.items) ? content.items : []).filter(item => !item.hidden);
}

function viCounts(content) {
  const items = viVisibleItems(content);
  const answered = items.filter(item => viAnswers[item.id]).length;
  const doubted = items.filter(item => viAnswers[item.id] === 'no').length;
  const total = items.length;
  return { total, answered, doubted, total_word: VI_NUMBER_WORDS[total] || String(total) };
}

function viVerdict(content, item, answer, fresh) {
  if (answer === 'open') return content.opened_line || 'True.';
  const pool = (answer === 'no' ? content.doubted_lines : content.believed_lines) || [];
  if (!pool.length) return 'True.';
  // Picked from the claim id, so a reader sees the same line now and on return.
  let hash = 0;
  for (const ch of item.id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return pool[hash % pool.length];
}

function viShowNotice(message) {
  const n = vaultEl('vi-notice');
  if (!n) return;
  n.textContent = message || '';
  n.hidden = !message;
}

function openInteractiveReader(book) {
  activeBook = book;
  viBook = book;
  viAnswers = Object.assign({}, book.progress && book.progress.answers ? book.progress.answers : {});
  ['vault-books-section', 'vault-videos-section', 'vault-tabs'].forEach(id => { const el = vaultEl(id); if (el) el.hidden = true; });
  showVaultLinkNotice('');
  viShowNotice(book.admin_preview ? 'Admin preview: your answers here are not saved.' : '');
  viLoadFonts();
  renderInteractiveBook();
  vaultEl('vault-interactive-reader').hidden = false;
  window.scrollTo(0, 0);
}

function closeInteractiveReader() {
  vaultEl('vault-interactive-reader').hidden = true;
  const tabs = vaultEl('vault-tabs');
  if (tabs && !tabs.dataset.forcedHidden) tabs.hidden = false;
  const booksSec = vaultEl('vault-books-section');
  if (booksSec) booksSec.hidden = false;
  activeBook = null;
  viBook = null;
  loadBooks().catch(console.error);
}

function interactiveBookExit(slug, close, location, referrer) {
  if (slug !== 'content-lies') return { label: close.button_label, url: close.button_url };
  const params = new URLSearchParams(location.search);
  let fromDayOne = false;
  try {
    const source = new URL(referrer);
    fromDayOne = source.origin === 'https://content.coloradomastermind.com' &&
      source.pathname.replace(/\/$/, '') === '/day1';
  } catch { /* no usable referrer */ }
  const direct = params.get('book')?.toLowerCase() === slug;
  if (direct && (params.get('from') === 'challenge' || fromDayOne)) {
    return { label: close.button_label, url: close.button_url };
  }
  return { label: 'Back to Book Shelf', url: '/vault?tab=books' };
}

function renderInteractiveBook() {
  const book = viBook;
  const content = book.interactive || {};
  const page = vaultEl('vi-page');
  page.textContent = '';
  const vars = viCounts(content);
  const lastSeen = book.progress && book.progress.updated_at ? Date.parse(book.progress.updated_at) : null;
  const hasAnswers = Object.keys(viAnswers).length > 0;

  page.appendChild(viNode('p', 'vi-kicker', content.kicker || ''));
  const h1 = viNode('h1', 'vi-h1', (content.heading || book.title) + (content.heading_emphasis ? ' ' : ''));
  if (content.heading_emphasis) h1.appendChild(viNode('i', null, content.heading_emphasis));
  page.appendChild(h1);

  const intro = viNode('div', 'vi-intro');
  (content.intro || []).forEach(text => intro.appendChild(viRich(document.createElement('p'), viFill(text, vars))));
  page.appendChild(intro);

  const skip = (label, extraClass) => {
    const p = viNode('p', 'vi-skip' + (extraClass ? ' ' + extraClass : ''), viFill(label, vars) + ' ');
    const btn = viNode('button', 'vi-skipbtn', viFill(content.skip_button || 'Open all', vars));
    btn.type = 'button';
    btn.addEventListener('click', viOpenAll);
    p.appendChild(btn);
    return p;
  };
  if (content.skip_top) page.appendChild(skip(content.skip_top, 'vi-skip-top'));

  const brk = viNode('div', 'vi-break');
  brk.appendChild(viNode('span', null, content.start_label || 'Start here'));
  brk.appendChild(viNode('i'));
  page.appendChild(brk);

  const quotesAfter = {};
  (content.quotes || []).forEach(q => { (quotesAfter[q.after] = quotesAfter[q.after] || []).push(q.text); });

  viVisibleItems(content).forEach((item, index) => {
    const answer = viAnswers[item.id];
    const row = viNode('div', 'vi-item' + (answer ? ' answered' : ''));
    row.dataset.claimId = item.id;
    row.appendChild(viNode('p', 'vi-num', String(index + 1)));
    const main = viNode('div');
    const isNew = !answer && hasAnswers && lastSeen && item.added_at && Date.parse(item.added_at) > lastSeen;
    if (isNew) main.appendChild(viNode('span', 'vi-new', 'New'));
    main.appendChild(viNode('h2', 'vi-claim', item.claim));

    const ask = viNode('div', 'vi-ask');
    [['yes', content.believe_label || 'Believe it'], ['no', content.doubt_label || 'No way']].forEach(([value, label]) => {
      const btn = viNode('button', 'vi-opt', label);
      btn.type = 'button';
      btn.addEventListener('click', () => viAnswer(item, value));
      ask.appendChild(btn);
    });
    main.appendChild(ask);

    const reveal = viNode('div', 'vi-reveal');
    reveal.appendChild(viNode('p', 'vi-verdict', answer ? viVerdict(content, item, answer, false) : ''));
    (item.body || []).forEach(text => reveal.appendChild(viRich(viNode('p', 'vi-body'), text)));
    main.appendChild(reveal);
    row.appendChild(main);
    page.appendChild(row);

    (quotesAfter[item.id] || []).forEach(text => page.appendChild(viNode('p', 'vi-quote', text)));
  });

  if (content.skip_bottom) page.appendChild(skip(content.skip_bottom));

  const score = viNode('div', 'vi-score');
  score.id = 'vi-score';
  page.appendChild(score);

  const close = content.close || {};
  const closeBox = viNode('div', 'vi-close');
  if (close.heading) closeBox.appendChild(viNode('p', 'vi-close-h', close.heading));
  (close.paragraphs || []).forEach(text => closeBox.appendChild(viRich(viNode('p', 'vi-close-p'), viFill(text, vars))));
  const exit = interactiveBookExit(book.slug, close, window.location, document.referrer);
  if (exit.label && (exit.url === '/vault?tab=books' || /^https:\/\//.test(exit.url || ''))) {
    const a = viNode('a', 'vi-btn', exit.label);
    a.href = exit.url;
    a.rel = 'noopener';
    closeBox.appendChild(a);
  }
  if (close.signature) closeBox.appendChild(viNode('p', 'vi-sig', close.signature));
  page.appendChild(closeBox);

  viUpdateScore(false);
}

function viUpdateScore(scroll) {
  const content = viBook.interactive || {};
  const vars = viCounts(content);
  const page = vaultEl('vi-page');
  const score = vaultEl('vi-score');
  const complete = vars.total > 0 && vars.answered === vars.total;
  page.classList.toggle('is-complete', complete);
  score.textContent = '';
  if (!complete) return;
  const messages = content.score || {};
  const key = vars.doubted === 0 ? 'none'
    : vars.doubted === 1 ? 'one'
    : vars.doubted / vars.total >= 0.75 ? 'most' : 'some';
  const message = messages[key] || {};
  score.appendChild(viNode('h2', 'vi-score-h', viFill(message.heading, vars)));
  score.appendChild(viRich(viNode('p', 'vi-score-p'), viFill(message.body, vars)));
  if (scroll) setTimeout(() => score.scrollIntoView({ behavior: 'smooth', block: 'center' }), 220);
}

async function viSave(changes) {
  if (!viBook || viBook.admin_preview) return;
  const slug = viBook.slug;
  try {
    const { data, error } = await vaultContext.sb.rpc('save_solution_vault_answers', { target_book_slug: slug, p_answers: changes });
    if (error) throw error;
    if (viBook && viBook.slug === slug) {
      viShowNotice('');
      viBook.progress = Object.assign({}, viBook.progress || {}, { answers: data.answers, updated_at: new Date().toISOString() });
    }
  } catch (err) {
    if (viBook && viBook.slug === slug) viShowNotice('Your answer could not be saved just now. You can keep going; try again later to keep your score.');
  }
}

function viAnswer(item, value) {
  if (viAnswers[item.id]) return;
  viAnswers[item.id] = value;
  const row = vaultEl('vi-page').querySelector('[data-claim-id="' + CSS.escape(item.id) + '"]');
  if (row) {
    row.classList.add('answered');
    const isNew = row.querySelector('.vi-new');
    if (isNew) isNew.remove();
    row.querySelector('.vi-verdict').textContent = viVerdict(viBook.interactive, item, value, true);
  }
  const counts = viCounts(viBook.interactive);
  viUpdateScore(counts.answered === counts.total);
  viSave({ [item.id]: value });
}

function viOpenAll() {
  const content = viBook.interactive || {};
  const changes = {};
  viVisibleItems(content).forEach(item => {
    if (viAnswers[item.id]) return;
    viAnswers[item.id] = 'open';
    changes[item.id] = 'open';
    const row = vaultEl('vi-page').querySelector('[data-claim-id="' + CSS.escape(item.id) + '"]');
    if (row) {
      row.classList.add('answered');
      const isNew = row.querySelector('.vi-new');
      if (isNew) isNew.remove();
      row.querySelector('.vi-verdict').textContent = content.opened_line || 'True.';
    }
  });
  viUpdateScore(true);
  if (Object.keys(changes).length) viSave(changes);
}

function openBook(book) {
  markVaultItemOpened('book', book && book.slug);
  if (book.format === 'interactive') openInteractiveReader(book);
  else if (book.format === 'web' || usesWebFallback(book)) openWebReader(book);
  else openPdfReader(book);
}

/* ── Video Room (existing implementation preserved) ─────────────────── */
function filteredVaultItems() {
  const query = vaultEl('vault-search').value.trim().toLowerCase();
  const topic = vaultEl('vault-topic').value;
  return vaultItems.filter(item => {
    if (topic && item.topic !== topic) return false;
    const text = [item.title, item.speaker, item.topic, item.description].filter(Boolean).join(' ').toLowerCase();
    return !query || text.includes(query);
  });
}

function renderVault() {
  const items = filteredVaultItems();
  vaultEl('vault-count').textContent = vaultItems.length + ' recording' + (vaultItems.length === 1 ? '' : 's');
  vaultEl('vault-empty').hidden = vaultItems.length > 0;
  vaultEl('vault-grid').hidden = vaultItems.length === 0;
  vaultEl('vault-grid').innerHTML = items.map(item => {
    const complete = vaultProgress.get(item.id) === true;
    const image = item.thumbnail_url || '/assets/covers/vip-vault-recording-cover.png';
    return '<article class="vault-card" data-recording-id="' + vaultEscape(item.id) + '"><div class="vault-card-media"><img src="' + vaultEscape(image) + '" alt=""><span>' + vaultEscape(item.topic || 'Speaker session') + '</span></div><div class="vault-card-copy"><h2>' + vaultEscape(item.title) + '</h2><p class="vault-speaker">' + vaultEscape(item.speaker || 'Colorado Mastermind') + '</p><p class="vault-description">' + vaultEscape(item.description || '') + '</p><div class="vault-card-actions"><a class="secondary-button" data-watch-recording href="' + vaultEscape(item.video_url) + '" target="_blank" rel="noopener"><i data-lucide="play"></i><span>Watch</span></a><button class="secondary-button vault-complete' + (complete ? ' completed' : '') + '" type="button" data-complete-id="' + vaultEscape(item.id) + '"><i data-lucide="' + (complete ? 'check' : 'circle') + '"></i><span>' + (complete ? 'Completed' : 'Mark complete') + '</span></button></div></div></article>';
  }).join('');
  applyVaultNewDots();
  EEEStudio.refreshIcons();
}

function renderTopics() {
  const topics = [...new Set(vaultItems.map(item => item.topic).filter(Boolean))].sort();
  vaultEl('vault-topic').innerHTML = '<option value="">All topics</option>' + topics.map(topic => '<option value="' + vaultEscape(topic) + '">' + vaultEscape(topic) + '</option>').join('');
}

async function loadVault() {
  recordingsState = 'loading';
  const [itemsResult, progressResult] = await Promise.all([
    vaultContext.sb.from('solution_vault_items').select('*').eq('published', true).order('sort_order').order('created_at', { ascending: false }),
    vaultContext.sb.from('solution_vault_progress').select('item_id,completed').eq('user_id', vaultContext.profile.id)
  ]);
  if (itemsResult.error || !Array.isArray(itemsResult.data)) {
    recordingsState = 'error';
    throw itemsResult.error || new Error('Unexpected recordings response');
  }
  vaultItems = itemsResult.data;
  recordingsState = 'ready';
  vaultProgress = new Map((progressResult.data || []).map(row => [row.item_id, row.completed]));
  renderTopics();
  renderVault();
  refreshVaultNewAccess();
}

async function toggleVaultComplete(itemId) {
  const completed = !(vaultProgress.get(itemId) === true);
  const { error } = await vaultContext.sb.from('solution_vault_progress').upsert({ user_id: vaultContext.profile.id, item_id: itemId, completed, watched_at: completed ? new Date().toISOString() : null, updated_at: new Date().toISOString() }, { onConflict: 'user_id,item_id' });
  if (error) return;
  vaultProgress.set(itemId, completed);
  renderVault();
}

async function addVaultItem(event) {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  const item = {
    title: vaultEl('vault-title').value.trim(),
    speaker: vaultEl('vault-speaker').value.trim() || null,
    topic: vaultEl('vault-item-topic').value.trim() || null,
    description: vaultEl('vault-description').value.trim() || null,
    video_url: vaultEl('vault-url').value.trim(),
    thumbnail_url: vaultEl('vault-thumbnail').value.trim() || null,
    published: true
  };
  const { error } = await vaultContext.sb.from('solution_vault_items').insert(item);
  if (error) {
    vaultEl('vault-admin-message').textContent = error.message;
    vaultEl('vault-admin-message').className = 'eee-message error';
  } else {
    vaultEl('vault-admin-form').reset();
    vaultEl('vault-admin-message').textContent = 'Recording added.';
    vaultEl('vault-admin-message').className = 'eee-message success';
    await loadVault();
  }
  button.disabled = false;
}

/* ── Event wiring ───────────────────────────────────────────────────── */
function wireEvents() {
  // Tab clicks
  const tabBooks = vaultEl('tab-books');
  const tabVideos = vaultEl('tab-videos');
  if (tabBooks) tabBooks.addEventListener('click', () => showSection('books'));
  if (tabVideos) tabVideos.addEventListener('click', () => showSection('videos'));

  // Books shelf click to read
  const booksGrid = vaultEl('vault-books-grid');
  if (booksGrid) {
    booksGrid.addEventListener('click', event => {
      if (event.target.closest('[data-books-retry]')) { loadBooks().catch(console.error); return; }
      const downloadBtn = event.target.closest('[data-download-slug]');
      if (downloadBtn) {
        const target = vaultBooks.find(b => b.slug === downloadBtn.dataset.downloadSlug);
        if (target) downloadBook(target, showVaultLinkNotice);
        return;
      }
      const readBtn = event.target.closest('[data-read-slug]');
      if (!readBtn) return;
      const slug = readBtn.dataset.readSlug;
      const book = vaultBooks.find(b => b.slug === slug);
      if (!book) return;
      openBook(book);
    });
  }

  // PDF reader controls
  const pdfBack = vaultEl('pdf-back-btn');
  if (pdfBack) pdfBack.addEventListener('click', closePdfReader);

  // The toolbar arrows, the arrows beside the page and the buttons under it.
  for (const id of ['pdf-prev', 'pdf-side-prev', 'pdf-foot-prev']) {
    if (vaultEl(id)) vaultEl(id).addEventListener('click', () => goToPdfPage(currentPdfPage - 1));
  }
  for (const id of ['pdf-next', 'pdf-side-next', 'pdf-foot-next']) {
    if (vaultEl(id)) vaultEl(id).addEventListener('click', () => goToPdfPage(currentPdfPage + 1));
  }

  // Tap or click the outer edge of the page to turn it. Links win, and the
  // middle of the page does nothing, so a stray tap while reading is safe.
  const pdfPageEl = vaultEl('pdf-page');
  if (pdfPageEl) pdfPageEl.addEventListener('click', event => {
    if (event.target.closest('a')) return;
    const wrap = vaultEl('pdf-canvas-wrap').getBoundingClientRect();
    const box = pdfPageEl.getBoundingClientRect();
    const left = Math.max(box.left, wrap.left);
    const width = Math.min(box.right, wrap.right) - left;
    const at = (event.clientX - left) / width;
    if (at <= 0.2) goToPdfPage(currentPdfPage - 1);
    else if (at >= 0.8) goToPdfPage(currentPdfPage + 1);
  });

  // Swipe to turn the page on a phone (WBR-500, David 2026-11-29: page by
  // page, like a book). A clear sideways swipe turns; a vertical drag still
  // scrolls, and when the page is zoomed wider than the screen a sideways
  // drag pans the page instead of turning it.
  const pdfWrap = vaultEl('pdf-canvas-wrap');
  if (pdfWrap) {
    let swipeStart = null;
    pdfWrap.addEventListener('touchstart', event => {
      swipeStart = event.touches.length === 1
        ? { x: event.touches[0].clientX, y: event.touches[0].clientY, t: Date.now() }
        : null;
    }, { passive: true });
    pdfWrap.addEventListener('touchend', event => {
      if (!swipeStart || !pdfDoc || event.changedTouches.length !== 1) { swipeStart = null; return; }
      const dx = event.changedTouches[0].clientX - swipeStart.x;
      const dy = event.changedTouches[0].clientY - swipeStart.y;
      const quick = Date.now() - swipeStart.t < 800;
      swipeStart = null;
      const pansSideways = pdfWrap.scrollWidth > pdfWrap.clientWidth + 2;
      if (!quick || pansSideways || Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      goToPdfPage(currentPdfPage + (dx < 0 ? 1 : -1));
    }, { passive: true });
  }

  const pdfPageInput = vaultEl('pdf-page-num');
  if (pdfPageInput) {
    pdfPageInput.addEventListener('change', () => goToPdfPage(Number(pdfPageInput.value)));
  }

  const pdfZoomIn = vaultEl('pdf-zoom-in');
  if (pdfZoomIn) pdfZoomIn.addEventListener('click', () => zoomPdf(0.25));

  const pdfZoomOut = vaultEl('pdf-zoom-out');
  if (pdfZoomOut) pdfZoomOut.addEventListener('click', () => zoomPdf(-0.25));

  const pdfDownload = vaultEl('pdf-download-btn');
  if (pdfDownload) pdfDownload.addEventListener('click', event => {
    event.preventDefault();
    if (activeBook) downloadBook(activeBook, showPdfNotice);
  });

  const pdfFit = vaultEl('pdf-fit-width');
  if (pdfFit) pdfFit.addEventListener('click', () => applyPdfFit('width'));

  let pdfResizeTimer = null;
  let pdfWindowWidth = window.innerWidth;
  window.addEventListener('resize', () => {
    // A phone's address bar changes the height while reading; only width matters.
    if (window.innerWidth === pdfWindowWidth) return;
    pdfWindowWidth = window.innerWidth;
    clearTimeout(pdfResizeTimer);
    pdfResizeTimer = setTimeout(() => { if (pdfDoc && pdfFitMode) applyPdfFit(pdfFitMode); }, 200);
  });

  // Web reader controls
  const viBack = vaultEl('vi-back-btn');
  if (viBack) viBack.addEventListener('click', closeInteractiveReader);

  const webBack = vaultEl('web-back-btn');
  if (webBack) webBack.addEventListener('click', closeWebReader);

  const chapterSelect = vaultEl('web-chapter-select');
  if (chapterSelect) {
    chapterSelect.addEventListener('change', () => {
      showWebChapter(Number(chapterSelect.value));
    });
  }

  const webPrev = vaultEl('web-prev-chapter');
  if (webPrev) webPrev.addEventListener('click', () => {
    showWebChapter(currentWebChapterIdx - 1);
  });

  const webNext = vaultEl('web-next-chapter');
  if (webNext) webNext.addEventListener('click', () => {
    showWebChapter(currentWebChapterIdx + 1);
  });

  const fontSmaller = vaultEl('web-font-smaller');
  if (fontSmaller) {
    fontSmaller.addEventListener('click', () => {
      const bodyEl = vaultEl('web-body-text');
      const cur = parseFloat(window.getComputedStyle(bodyEl).fontSize) || 17;
      bodyEl.style.fontSize = Math.max(13, cur - 2) + 'px';
    });
  }

  const fontLarger = vaultEl('web-font-larger');
  if (fontLarger) {
    fontLarger.addEventListener('click', () => {
      const bodyEl = vaultEl('web-body-text');
      const cur = parseFloat(window.getComputedStyle(bodyEl).fontSize) || 17;
      bodyEl.style.fontSize = Math.min(26, cur + 2) + 'px';
    });
  }

  // Keyboard navigation for readers (Arrow keys and Escape)
  document.addEventListener('keydown', event => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
    const pdfReader = vaultEl('vault-pdf-reader');
    if (pdfReader && !pdfReader.hidden) {
      if (event.key === 'ArrowLeft') {
        goToPdfPage(currentPdfPage - 1);
      } else if (event.key === 'ArrowRight') {
        goToPdfPage(currentPdfPage + 1);
      } else if (event.key === 'PageDown' || event.key === 'PageUp') {
        event.preventDefault();
        readPdfOn(event.key === 'PageDown' ? 1 : -1);
      } else if (event.key === ' ' && !event.target.closest('button, a')) {
        event.preventDefault();
        readPdfOn(event.shiftKey ? -1 : 1);
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        if (pdfDoc) goToPdfPage(event.key === 'Home' ? 1 : pdfDoc.numPages);
      } else if (event.key === 'Escape') {
        closePdfReader();
      }
      return;
    }
    const viReader = vaultEl('vault-interactive-reader');
    if (viReader && !viReader.hidden) {
      if (event.key === 'Escape') closeInteractiveReader();
      return;
    }
    const webReader = vaultEl('vault-web-reader');
    if (webReader && !webReader.hidden) {
      if (event.key === 'ArrowLeft') {
        showWebChapter(currentWebChapterIdx - 1);
      } else if (event.key === 'ArrowRight') {
        showWebChapter(currentWebChapterIdx + 1);
      } else if (event.key === 'Escape') {
        closeWebReader();
      }
      return;
    }
    const coursePlayer = vaultEl('vault-course-player');
    if (coursePlayer && !coursePlayer.hidden) {
      if (event.key === 'ArrowLeft') {
        showCourseLesson(currentCourseLessonIdx - 1);
      } else if (event.key === 'ArrowRight') {
        showCourseLesson(currentCourseLessonIdx + 1);
      } else if (event.key === 'Escape') {
        closeCoursePlayer();
      }
    }
  });

  // Classroom events
  const tabCourses = vaultEl('tab-courses');
  if (tabCourses) tabCourses.addEventListener('click', () => showSection('courses'));

  const coursesGrid = vaultEl('vault-courses-grid');
  if (coursesGrid) {
    coursesGrid.addEventListener('click', event => {
      const btn = event.target.closest('[data-course-slug]');
      if (!btn) return;
      const course = vaultCourses.find(c => c.slug === btn.dataset.courseSlug);
      if (course) openCourse(course);
    });
  }

  const courseBack = vaultEl('course-back-btn');
  if (courseBack) courseBack.addEventListener('click', closeCoursePlayer);

  const courseSelect = vaultEl('course-lesson-select');
  if (courseSelect) {
    courseSelect.addEventListener('change', () => {
      showCourseLesson(Number(courseSelect.value));
    });
  }

  const courseList = vaultEl('course-lesson-list');
  if (courseList) {
    courseList.addEventListener('click', event => {
      const item = event.target.closest('[data-lesson-idx]');
      if (item) showCourseLesson(Number(item.dataset.lessonIdx));
    });
  }

  const coursePrev = vaultEl('course-prev-lesson');
  if (coursePrev) coursePrev.addEventListener('click', () => showCourseLesson(currentCourseLessonIdx - 1));

  const courseNext = vaultEl('course-next-lesson');
  if (courseNext) courseNext.addEventListener('click', () => showCourseLesson(currentCourseLessonIdx + 1));

  const courseComplete = vaultEl('course-complete-btn');
  if (courseComplete) courseComplete.addEventListener('click', toggleCurrentLessonComplete);

  // Video Room events
  const searchEl = vaultEl('vault-search');
  if (searchEl) searchEl.addEventListener('input', renderVault);

  const topicEl = vaultEl('vault-topic');
  if (topicEl) topicEl.addEventListener('change', renderVault);

  const gridEl = vaultEl('vault-grid');
  if (gridEl) {
    gridEl.addEventListener('click', event => {
      const card = event.target.closest('[data-recording-id]');
      const button = event.target.closest('[data-complete-id]');
      if (card && (button || event.target.closest('[data-watch-recording]'))) markVaultItemOpened('recording', card.dataset.recordingId);
      if (button) toggleVaultComplete(button.dataset.completeId);
    });
  }

  const toggleEl = vaultEl('vault-admin-toggle');
  if (toggleEl) {
    toggleEl.addEventListener('click', () => {
      vaultEl('vault-admin-form').hidden = !vaultEl('vault-admin-form').hidden;
    });
  }

  const adminForm = vaultEl('vault-admin-form');
  if (adminForm) adminForm.addEventListener('submit', addVaultItem);
}

/* ── Studio Initialize Entry ────────────────────────────────────────── */
EEEStudio.initialize(async context => {
  vaultContext = context;
  wireEvents();

  // Admin access
  const isAdmin = context.profile && context.profile.is_admin === true;
  vaultEl('vault-admin').hidden = !isAdmin;

  // Determine user's library capabilities
  let hasVideos = false;
  try {
    const { data } = await vaultContext.sb.rpc('has_studio_app_access', { target_app_key: 'vault' });
    hasVideos = data === true;
  } catch (e) {}

  const booksLoaded = await loadBooks();
  // A failed library load still shows the shelf, with its retry, rather than
  // hiding books the person may own.
  const hasBooks = !booksLoaded || vaultBooks.length > 0;

  await loadCourses();
  const hasCourses = vaultCourses.length > 0;

  const tabs = vaultEl('vault-tabs');
  const booksSec = vaultEl('vault-books-section');
  const coursesSec = vaultEl('vault-courses-section');
  const videosSec = vaultEl('vault-videos-section');
  const tabBooks = vaultEl('tab-books');
  const tabCourses = vaultEl('tab-courses');
  const tabVideos = vaultEl('tab-videos');
  const params = new URLSearchParams(window.location.search);
  const targetSlug = (params.get('book') || '').toLowerCase();
  const targetCourseSlug = (params.get('course') || '').toLowerCase();
  const sectionParam = (params.get('section') || '').toLowerCase();

  if (tabBooks) tabBooks.hidden = !hasBooks;
  if (tabCourses) tabCourses.hidden = !hasCourses;
  if (tabVideos) tabVideos.hidden = !hasVideos;
  // WBR-542: read the recordings up front, not on the first Video Room visit,
  // or the tab could never say that something new is waiting inside it.
  if (hasVideos) loadVault().catch(console.error);

  const sectionCount = [hasBooks, hasCourses, hasVideos].filter(Boolean).length;
  if (sectionCount >= 2) {
    tabs.hidden = false;
    delete tabs.dataset.forcedHidden;
    if (hasVideos && (window.location.hash === '#videos' || params.get('section') === 'video' || sectionParam === 'videos')) {
      showSection('videos');
    } else if (hasCourses && (window.location.hash === '#classroom' || window.location.hash === '#courses' || sectionParam === 'classroom' || sectionParam === 'courses')) {
      showSection('courses');
    } else if (hasBooks) {
      showSection('books');
    } else if (hasCourses) {
      showSection('courses');
    } else {
      showSection('videos');
    }
  } else if (hasBooks) {
    tabs.hidden = true;
    tabs.dataset.forcedHidden = 'true';
    showSection('books');
  } else if (hasCourses) {
    tabs.hidden = true;
    tabs.dataset.forcedHidden = 'true';
    showSection('courses');
  } else if (hasVideos) {
    tabs.hidden = true;
    tabs.dataset.forcedHidden = 'true';
    showSection('videos');
  } else {
    tabs.hidden = true;
    if (booksSec) booksSec.hidden = true;
    if (coursesSec) coursesSec.hidden = true;
    if (videosSec) videosSec.hidden = true;
    EEEStudio.showGate('access');
    return;
  }

  let claimProblem = null;
  try { claimProblem = sessionStorage.getItem('vault_claim_problem'); sessionStorage.removeItem('vault_claim_problem'); } catch (e) {}
  if (claimProblem) {
    showVaultLinkNotice(claimProblem === 'revoked'
      ? 'That gift was removed from this account, so the link cannot add it again. Ask David if that looks wrong.'
      : 'That gift link is no longer active. Ask David for the current one. Everything already on your shelf is still here.');
  }

  // A direct book or course link opens that item. If this account does not hold it,
  // say so plainly instead of showing anything else in its place.
  if (targetSlug && booksLoaded) {
    const targetBook = vaultBooks.find(b => b.slug === targetSlug);
    if (targetBook) {
      openBook(targetBook);
    } else {
      showVaultLinkNotice('That book is not in the library for ' + (context.profile && context.profile.email ? context.profile.email : 'this account') +
        '. If it was sent to a different email address, sign out and sign in with that one.', { recovery: true });
    }
  } else if (targetCourseSlug && coursesState === 'ready') {
    const targetCourse = vaultCourses.find(c => c.slug === targetCourseSlug);
    if (targetCourse) {
      openCourse(targetCourse);
    } else {
      showVaultLinkNotice('That course is not in the classroom for ' + (context.profile && context.profile.email ? context.profile.email : 'this account') +
        '. If it was sent to a different email address, sign out and sign in with that one.');
    }
  }
});
