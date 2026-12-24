// Applies the light or dark choice before the page paints, so a dark choice
// never flashes white. A file, not inline, so the security policy (scripts
// from this site only) allows it. Keep in step with src/lib/theme.ts.
(function () {
  var choice = null;
  try {
    choice = window.localStorage.getItem('sims-theme');
  } catch (e) {
    // Storage blocked: follow the device.
  }
  var dark =
    choice === 'dark' ||
    (choice !== 'light' &&
      !!window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
