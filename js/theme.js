// Picks the look before the page paints. Setting: auto (follows the phone), cream, night or ink.
(function () {
  var KEY = 'attendance-tracker/theme';
  var mq = window.matchMedia('(prefers-color-scheme: dark)');
  function pref() { try { return localStorage.getItem(KEY) || 'auto'; } catch (e) { return 'auto'; } }
  var BG = 'attendance-tracker/bg';
  function bg() { try { return localStorage.getItem(BG) || 'dots'; } catch (e) { return 'dots'; } }
  function apply() {
    var p = pref();
    document.documentElement.dataset.theme = p === 'auto' ? (mq.matches ? 'ink' : 'cream') : p;
    document.documentElement.dataset.bg = bg();
  }
  apply();
  if (mq.addEventListener) mq.addEventListener('change', apply);
  window.attendanceTheme = { getBg: bg, setBg: function (v) { try { localStorage.setItem(BG, v); } catch (e) { /* keep current */ } apply(); }, get: pref, set: function (v) { try { localStorage.setItem(KEY, v); } catch (e) { /* storage blocked: keep the current look */ } apply(); } };
})();
