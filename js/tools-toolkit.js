// WBR-560: the open Content Toolkit page. Theme, one copyable link per tool, and
// opening the detail of the tool a shared link points at.
(function () {
  const root = document.documentElement;
  const said = document.getElementById('said');
  let timer;
  function say(text) {
    said.textContent = text;
    clearTimeout(timer);
    timer = setTimeout(function () { said.textContent = ''; }, 6000);
  }
  document.getElementById('tt').addEventListener('click', function () {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('sis_theme_v1', root.dataset.theme); } catch (e) {}
  });
  document.addEventListener('click', async function (event) {
    const button = event.target.closest('[data-copy]');
    if (!button) return;
    const link = 'https://studio.coloradomastermind.com/tools#' + button.dataset.copy;
    try {
      await navigator.clipboard.writeText(link);
      say('Link copied');
    } catch (e) {
      say(link);
    }
  });
  function openTarget() {
    let target;
    try { target = document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch (e) { return; }
    const more = target && target.classList.contains('it') && target.querySelector('details');
    if (more) more.open = true;
  }
  addEventListener('hashchange', openTarget);
  openTarget();
})();
