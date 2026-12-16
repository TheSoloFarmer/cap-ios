/* Device language report (2.7.3). Once per app launch (at most every 6 hours) the app tells the server the DEVICE LANGUAGE and
   time zone, e.g. "hi-IN" and "Asia/Kolkata". That is all: no GPS, no IP and no place is read here. The country itself is derived
   on the server from the connection and only the two-letter code is kept. Works on the phone and in the PC app (same web layer). */
(function () {
    "use strict";
    if (window.__capLocale) return;
    window.__capLocale = true;
    var KEY = "cap_locale_sent", GAP = 6 * 3600e3;
    function go() {
        try {
            if (typeof callApi !== "function") return;
            var l = (navigator.languages && navigator.languages[0]) || navigator.language || "";
            if (!l) return;
            var last = 0; try { last = +localStorage.getItem(KEY) || 0; } catch (e) {}
            if (Date.now() - last < GAP) return;
            try { localStorage.setItem(KEY, String(Date.now())); } catch (e) {}
            var tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
            callApi("track", "locale", String(l).slice(0, 16), 0, JSON.stringify({ tz: tz }));
        } catch (e) {}
    }
    setTimeout(go, 25000);
})();
