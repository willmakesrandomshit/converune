// Classic (non-module) script: runs even if the app module fails to parse or load, so a broken start-up is never a blank page.
(function () {
  var errs = [];
  function note(m) { errs.push(String(m).slice(0, 300)); }
  window.addEventListener('error', function (e) { note(e.message || 'script error'); });
  window.addEventListener('unhandledrejection', function (e) { note((e.reason && e.reason.message) || e.reason || 'unhandled rejection'); });
  window.__converuneFail = function (why) { if (why) note(why); show(); };
  function show() {
    var box = document.getElementById('bootfail');
    if (!box || window.__converuneReady) return;
    box.hidden = false;
    var d = document.getElementById('bootdetail'); if (d) d.textContent = errs.length ? errs[errs.length - 1] : 'The app did not start within 10 seconds.';
  }
  setTimeout(show, 10000);
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.id) return;
    if (t.id === 'bootretry') location.reload();
    if (t.id === 'bootreset') {
      try { localStorage.clear(); } catch (x) {}
      var done = function () { location.reload(); };
      try { var r = indexedDB.databases ? indexedDB.databases() : Promise.resolve([]); r.then(function (l) { l.forEach(function (db) { if (db.name && db.name.indexOf('-e2ee-') > 0) indexedDB.deleteDatabase(db.name); }); done(); }, done); } catch (x) { done(); }
    }
  });
})();
