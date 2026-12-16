/* Android bridge shim — makes the desktop web UI's window.pywebview.api.* calls
   route to the Kotlin Bridge (AndroidApi.call). Loaded BEFORE app.js so the app
   boots identically to the pywebview desktop build. */
(function () {
    if (!window.AndroidApi) { console.warn("AndroidApi bridge missing"); return; }

    // Slow native calls (network) answer at once with {"__async":id} and deliver the real result later as
    // the push event "async_result" {id, r}. The synchronous JS->Java call would otherwise freeze the page.
    var waiting = {};
    var early = {};            // result that arrived before its waiter was registered
    function settle(id, raw) {
        var w = waiting[id];
        if (!w) { early[id] = raw; return; }
        delete waiting[id];
        try { w(raw ? JSON.parse(raw) : null); } catch (e) { w(null); }
    }

    // Called by the native host (ActivityBridgeHost.push) with {id, r}.
    window.__capAsync = function (p) { if (p) settle(p.id, p.r); };

    function invoke(name, args) {
        return new Promise(function (resolve) {
            try {
                var r = window.AndroidApi.call(name, JSON.stringify(args || []));
                var v = r ? JSON.parse(r) : null;
                if (v && typeof v === "object" && v.__async != null) {
                    var id = v.__async;
                    if (id in early) { var raw = early[id]; delete early[id]; try { resolve(raw ? JSON.parse(raw) : null); } catch (e) { resolve(null); } return; }
                    waiting[id] = resolve;
                    // never leave a caller hanging forever
                    setTimeout(function () { if (waiting[id]) { delete waiting[id]; resolve(null); } }, 45000);
                    return;
                }
                resolve(v);
            } catch (e) {
                console.error("bridge call failed", name, e);
                resolve(null);
            }
        });
    }

    window.pywebview = {
        api: new Proxy({}, {
            get: function (_t, name) {
                return function () { return invoke(name, Array.prototype.slice.call(arguments)); };
            }
        })
    };

    // app.js listens for 'pywebviewready'; fire it after app.js has registered
    // its listener (it loads right after this script).
    setTimeout(function () {
        try { window.dispatchEvent(new Event("pywebviewready")); } catch (e) {}
    }, 60);
})();
