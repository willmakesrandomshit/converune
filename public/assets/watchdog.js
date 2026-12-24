// Classic (non-module) script: runs even if the app module fails to parse or load, so a broken start-up is never a blank page.
(function () {
  var errs = [], failed = false, since = Date.now();
  function note(m) { errs.push(String(m).slice(0, 300)); }
  function at(id) { return document.getElementById(id); }
  window.addEventListener('error', function (e) { if (e.message) note(e.message); else if (e.target && e.target.tagName === 'SCRIPT') note('Part of the app did not arrive.'); }, true);
  window.addEventListener('unhandledrejection', function (e) { note((e.reason && e.reason.message) || e.reason || 'unhandled rejection'); });
  window.__converuneFail = function (why) { if (why) note(why); failed = true; show(); };
  // Slow is not broken: with nothing wrong so far this only says that it is still loading, and it goes away by itself once the app is there.
  function show() {
    var box = at('bootfail'); if (!box || window.__converuneReady) return;
    var slow = !failed && !errs.length && Date.now() - since < 60000;
    at('boottitle').textContent = slow ? 'Still loading' : 'Converune could not start';
    at('bootdetail').textContent = slow ? 'Your connection is slow. Converune opens as soon as it has arrived.' : errs.length ? errs[errs.length - 1] : 'The app did not start.';
    at('boothelp').hidden = at('bootreset').hidden = at('bootretry').hidden = slow; box.className = slow ? 'slow' : ''; box.hidden = false;
  }
  setTimeout(show, 10000);
  setInterval(function () { var box = at('bootfail'); if (!box || box.hidden) return; if (window.__converuneReady) box.hidden = true; else show(); }, 400);
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.id) return;
    if (t.id === 'bootretry') location.reload();
    if (t.id === 'bootreset') {
      // Never the sign-in: somebody who came in with only a name could not get back.
      try { var keep = ['cc_token', 'cc_accounts'].map(function (k) { return [k, localStorage.getItem(k)]; }); localStorage.clear(); keep.forEach(function (k) { if (k[1] !== null) localStorage.setItem(k[0], k[1]); }); } catch (x) {}
      var done = function () { location.reload(); };
      try { var r = indexedDB.databases ? indexedDB.databases() : Promise.resolve([]); r.then(function (l) { l.forEach(function (db) { if (db.name && db.name.indexOf('-e2ee-') > 0) indexedDB.deleteDatabase(db.name); }); done(); }, done); } catch (x) { done(); }
    }
  });
})();
