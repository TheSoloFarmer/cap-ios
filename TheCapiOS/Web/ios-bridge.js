/* iOS bridge shim - defines window.AndroidApi.call the way android-bridge.js (loaded right
   after this file, unmodified) already expects it to exist. Everything downstream of this one
   function is the same shared code the phone/PC builds already run. */
(function () {
    window.AndroidApi = {
        call: function (name, argsJson) {
            var xhr = new XMLHttpRequest();
            var url = "capbridge://call/" + encodeURIComponent(name) + "?a=" + encodeURIComponent(argsJson || "[]");
            try {
                xhr.open("GET", url, false); // synchronous - matches Android's JavascriptInterface, which also blocks
                xhr.send(null);
                return xhr.responseText;
            } catch (e) {
                console.error("ios bridge call failed", name, e);
                return null;
            }
        }
    };
})();
