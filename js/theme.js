// Picks the look before the page paints. Setting: auto (follows the phone), cream, night or ink.
(function () {
  var KEY = 'attendance-tracker/theme';
  var mq = window.matchMedia('(prefers-color-scheme: dark)');
  function pref() { try { return localStorage.getItem(KEY) || 'auto'; } catch (e) { return 'auto'; } }
  function apply() {
    var p = pref();
    document.documentElement.dataset.theme = p === 'auto' ? (mq.matches ? 'night' : 'cream') : p;
  }
  apply();
  if (mq.addEventListener) mq.addEventListener('change', apply);
  window.attendanceTheme = { get: pref, set: function (v) { try { localStorage.setItem(KEY, v); } catch (e) { /* storage blocked: keep the current look */ } apply(); } };
})();
