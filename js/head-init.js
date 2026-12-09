(function () {
  try {
    var saved = localStorage.getItem('campus_fintech_theme_v1');
    if (saved === 'light' || saved === 'dark') {
      document.documentElement.setAttribute('data-theme', saved);
    }
  } catch (e) {}
})();
document.documentElement.classList.add('js-reveal');
(function () {
  var link = document.getElementById('notoSerifFontLink');
  if (!link) return;
  if (link.sheet) link.media = 'all';
  else link.addEventListener('load', function () { link.media = 'all'; }, { once: true });
})();
