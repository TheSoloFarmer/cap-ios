/* The Cap Chats: profile pictures. A DP is a tiny spec {k,id,c,r} (set, glyph, colour 0-15, ring 0-5), never image bytes,
   so it travels as ~40 bytes through the encrypted channel and can be validated by whitelist on receipt.
   Sets: c = Classic (the Tavern masks), h = Her, m = Him, a = Anyone. h/m/a are original vector art: sensual, never explicit,
   adults only, drawn here (no downloads, no paid AI). No emoji anywhere. */
(function () {
    "use strict";
    var K = 'fill="var(--kc)"';
    function ks(w, o) { return 'fill="none" stroke="var(--kc)" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round"' + (o ? ' opacity="' + o + '"' : ""); }
    function st(w) { return 'fill="none" stroke="currentColor" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round"'; }
    var G = {
        h: {
            lips: '<path d="M2.2 12.4C4.6 8.4 7.6 6.6 9.9 7.5c.8.3 1.5.9 2.1 1.6.6-.7 1.3-1.3 2.1-1.6 2.3-.9 5.3.9 7.7 4.9-2.4 4.2-5.6 6.6-9.8 6.6S4.6 16.6 2.2 12.4Z"/><path d="M3.3 12.5c2.8 1.3 5.5 1.8 8.7 1.8s5.9-.5 8.7-1.8" ' + ks(1.1) + '/>',
            rose: '<path d="M12 3c3.4 0 5.6 2.2 5.6 5 0 3-2.5 5.2-5.6 5.2S6.4 11 6.4 8c0-2.800 2.200-5 5.600-5Z"/><path d="M12 5.800c1.800-.2 2.900.8 2.700 2.100-.2 1.400-1.800 1.900-3 1.300-1-.5-1.100-1.800-.2-2.300" ' + ks(1) + '/><path d="M12 13v8" ' + st(1.7) + '/><path d="M12 17.500c2.600-2.200 4.700-2 5.800-1.200-.7 1.900-3.200 2.900-5.800 1.200Z"/>',
            flameheart: '<path d="M12 20.700C5 16 3 12.400 3 9.300 3 6.600 5 4.600 7.400 4.600c1.800 0 3.600 1 4.600 2.800 1-1.800 2.800-2.800 4.600-2.800C19 4.600 21 6.600 21 9.300c0 3.100-2 6.700-9 11.400Z"/><path d="M12 17.700c-2-.9-3-2.300-3-3.700 0-1.100.7-2 1.500-2.600-.1 1 .5 1.500 1 1.700-.3-1.600.2-3 1.200-3.900.2 1.800 2.300 2.800 2.300 4.800 0 1.700-1.100 3.100-3 3.700Z" ' + K + '/>',
            heel: '<path d="M2.500 20.600C2.200 18.800 3.300 17.400 5.500 16.800c3-.8 5-2.300 6-5.300.7-2.300 2.300-3.700 4.500-3.900 1.700-.1 3.300.8 4.100 2.400.6 1.200.7 3 .5 4.800l-1.800 6.700h-1.700l.3-5.200c-2.400.6-5.100 1.500-8.100 2.800-2.500 1.100-5.100 1.800-7.300 1.900Z"/><path d="M12.400 12.300c1.700.2 3 .1 4.300-.5" ' + ks(.9, .6) + '/>',
            bust: '<path d="M12 2.600c2.200 0 3.900 1.600 3.900 4 0 2.700-1.700 4.900-3.900 4.900s-3.900-2.200-3.900-4.900c0-2.400 1.700-4 3.900-4Z"/><path d="M7.300 10.500c-1.100 2.500-1.100 4.800.2 7M16.700 10.500c1.100 2.500 1.100 4.800-.2 7" ' + st(1.8) + '/><path d="M3 21.600c.3-3.800 3.500-6 9-6s8.700 2.200 9 6Z"/><path d="M8.300 16.300c1 1.500 2.300 2.200 3.700 2.200s2.700-.7 3.700-2.200" ' + ks(1) + '/>',
            mask: '<path d="M2 11.400C2 9.300 3.500 7.800 5.500 7.800c2 0 3.500 1.200 6.500 1.200s4.500-1.200 6.500-1.200c2 0 3.500 1.500 3.500 3.600 0 3-2.500 5.100-5 5.100-2 0-3.100-1.700-5-1.700S9 16.500 7 16.500c-2.500 0-5-2.100-5-5.100Z"/><ellipse cx="7.300" cy="11.900" rx="2.300" ry="1.400" transform="rotate(14 7.300 11.900)" ' + K + '/><ellipse cx="16.700" cy="11.900" rx="2.300" ry="1.400" transform="rotate(-14 16.700 11.900)" ' + K + '/>',
            perfume: '<rect x="9" y="2.800" width="6" height="3.800" rx="1.100"/><rect x="10.500" y="6.600" width="3" height="2.400"/><rect x="5.500" y="9" width="13" height="12" rx="3.500"/><circle cx="12" cy="15" r="2.500" ' + K + '/><path d="M19.800 4.200v3M18.300 5.700h3" ' + st(1.3) + '/>',
            cherry: '<circle cx="7.300" cy="17" r="4.200"/><circle cx="16.300" cy="18" r="3.800"/><path d="M7.300 12.800C7.800 8.600 10 5.500 13.800 3.800M16.300 14.200C16 10.200 15.200 7 13.800 3.800" ' + st(1.5) + '/><path d="M13.800 3.800c2.100-1.300 4.300-1.100 6.100.7-2.100 1.600-4.300 1.600-6.100-.7Z"/>',
            wine: '<path d="M6.800 3h10.400v5.300a5.200 5.200 0 0 1-10.400 0Z"/><path d="M12 13.500V20M8 21.200h8" ' + st(1.8) + '/><path d="M7.100 8h9.800" ' + ks(1) + '/>'
        },
        m: {
            torso: '<path d="M2.800 6.300C5 4.600 7.200 3.800 9.200 3.800h5.600c2 0 4.200.8 6.400 2.500l-1.700 5.900c-.3 1-1 1.800-1.900 2.200l-1.800 6.100H8.200l-1.800-6.100c-.9-.4-1.600-1.200-1.900-2.200Z"/><path d="M12 7.200v12.300M9 11.300h6M9.200 14.800h5.600M12 7.200C9.800 9 7.800 9.500 6 9.300M12 7.200c2.200 1.800 4.200 2.300 6 2.100" ' + ks(.9, .6) + '/>',
            tie: '<path d="M9.300 2.800h5.400L13.600 6.400h-3.200Z"/><path d="M10.200 6.800h3.600l2.200 11.700-4 3-4-3Z"/><path d="M12 7.800v11" ' + ks(.9, .5) + '/>',
            whiskey: '<path d="M5 4.800h14l-1.500 14.800c-.1 1-.9 1.700-1.900 1.700H8.400c-1 0-1.800-.7-1.900-1.700Z"/><path d="M5.900 11.300h12.200" ' + ks(1, .6) + '/><rect x="8.500" y="6.600" width="3.600" height="3.600" rx=".8" transform="rotate(-12 10.300 8.400)" ' + K + ' opacity=".55"/><rect x="12.600" y="12.600" width="3.400" height="3.400" rx=".8" transform="rotate(10 14.300 14.300)" ' + K + ' opacity=".55"/>',
            shades: '<path d="M2 8.800h20v1.700H2Z"/><path d="M3.300 10.500h7.800l-.7 4.600c-.2 1.300-1.200 2.200-2.500 2.200H6.700c-1.300 0-2.300-.9-2.500-2.200Z"/><path d="M12.900 10.500h7.800l-.9 4.600c-.2 1.300-1.200 2.200-2.500 2.200h-1.200c-1.300 0-2.300-.9-2.500-2.200Z"/><path d="M5 12.200l2-.2M14.600 12.200l2-.2" ' + ks(.9, .5) + '/>',
            dice: '<rect x="3.500" y="3.500" width="17" height="17" rx="4.500"/><circle cx="8.700" cy="8.700" r="1.500" ' + K + '/><circle cx="12" cy="12" r="1.500" ' + K + '/><circle cx="15.300" cy="15.300" r="1.500" ' + K + '/><circle cx="15.300" cy="8.700" r="1.500" ' + K + '/><circle cx="8.700" cy="15.300" r="1.500" ' + K + '/>',
            watch: '<path d="M8.700 2.500h6.600l.7 4.300H8Z"/><path d="M8 17.200h8l-.7 4.300H8.700Z"/><circle cx="12" cy="12" r="5.600"/><path d="M12 8.800V12l2.300 1.500" ' + ks(1.2) + '/>',
            dagger: '<path d="M12 1.800c1.300 2.700 2.100 5.800 2.100 9.700H9.900c0-3.900.8-7 2.100-9.700Z"/><rect x="6" y="11.500" width="12" height="2.200" rx="1.100"/><rect x="10.700" y="13.700" width="2.600" height="5.200" rx="1"/><circle cx="12" cy="20.500" r="1.700"/>',
            cologne: '<rect x="8.500" y="2.500" width="7" height="4" rx="1"/><rect x="10.500" y="6.500" width="3" height="2"/><rect x="5" y="8.500" width="14" height="12.500" rx="2"/><rect x="8" y="12" width="8" height="5" rx="1" ' + K + ' opacity=".5"/>'
        },
        a: {
            cuffs: '<circle cx="6.200" cy="13" r="4" ' + st(2.100) + '/><circle cx="17.800" cy="13" r="4" ' + st(2.100) + '/><rect x="9.600" y="11.200" width="4.800" height="3.600" rx="1.800" ' + st(1.800) + '/><path d="M6.200 3.800v5.200M17.800 3.800v5.200" ' + st(2.100) + '/><rect x="4" y="2.600" width="4.400" height="2" rx="1"/><rect x="15.600" y="2.600" width="4.400" height="2" rx="1"/>',
            feather: '<path d="M20 3.800c.5 7-3.700 12-11.500 13.700C9.300 9.800 13.500 4.900 20 3.800Z"/><path d="M6 18.500l3-3.200M6 18.500 4.200 21" ' + st(1.5) + '/><path d="M8.800 16.800 16 9.200" ' + ks(.9, .7) + '/>',
            blindfold: '<path d="M2.500 10.800c0-1.500 1-2.600 2.500-2.600h14c1.500 0 2.500 1.100 2.500 2.600v1.500c0 3-2 4.600-4.500 4.600-1.700 0-2.800-1.200-5-1.200s-3.300 1.200-5 1.200c-2.500 0-4.500-1.600-4.500-4.600Z"/><path d="M5.800 12.300c1.200 1.100 3 1.100 4.200 0M14 12.300c1.200 1.100 3 1.100 4.200 0" ' + ks(1.1) + '/>',
            ice: '<rect x="3.500" y="9.500" width="10" height="10" rx="2.500" transform="rotate(-8 8.500 14.500)"/><rect x="11.500" y="3.500" width="9" height="9" rx="2.300" transform="rotate(12 16 8)" opacity=".8"/><path d="M5.800 12.400l2.200-.4" ' + ks(1.2, .6) + '/>',
            lockheart: '<path d="M8 10.500V7.600a4 4 0 0 1 8 0v2.900" ' + st(1.9) + '/><rect x="4.800" y="10" width="14.400" height="11" rx="3.200"/><path d="M12 18.800c-2.300-1.500-3.200-2.600-3.200-3.700 0-.9.700-1.600 1.500-1.600.7 0 1.300.4 1.700 1 .4-.6 1-1 1.700-1 .8 0 1.500.7 1.500 1.600 0 1.100-.9 2.200-3.200 3.700Z" ' + K + '/>',
            shh: '<path d="M4 17.600c1.600-2.400 3.500-3.500 4.900-3 .5.2 1 .5 1.400 1 .4-.5.900-.8 1.400-1 1.400-.5 3.300.6 4.900 3-1.600 2.800-3.600 4-6.300 4s-4.700-1.200-6.300-4Z"/><rect x="10.600" y="2.300" width="2.800" height="12.300" rx="1.400"/><path d="M5 17.700c1.700.8 3.600 1.100 5.700 1.100s3.700-.3 5.300-1.100" ' + ks(.9) + '/>'
        }
    };
    var NAMES = { h: "Her", m: "Him", a: "Anyone", c: "Classic" };
    // Gradient pairs [light, dark, glyph ink]. Index is part of the wire format: never reorder, only append.
    var PAL = [
        ["#f6d77f", "#b8860b", "#2a1d00"], ["#ffa66b", "#c2410c", "#fff7ee"], ["#ff80ad", "#be185d", "#fff0f6"], ["#c8202f", "#4c0519", "#ffeef0"],
        ["#b79bff", "#5b21b6", "#f6f0ff"], ["#5eead4", "#0e7490", "#00262b"], ["#8bd5ff", "#1d4ed8", "#f2f8ff"], ["#70e3b3", "#047857", "#022c1f"],
        ["#6b7280", "#111827", "#f3f4f6"], ["#44446b", "#0b0b14", "#e8e8ff"], ["#fcd3ea", "#f472b6", "#4a0d2a"], ["#ffbd7a", "#db2777", "#fff4ea"],
        ["#c6f46a", "#4d7c0f", "#142900"], ["#a3b1c6", "#334155", "#f8fafc"], ["#ec86fb", "#701a75", "#fff2ff"], ["#3a3a3a", "#8a6a16", "#ffe9a8"]
    ];
    var RINGS = ["None", "Gold", "Double", "Glow", "Dashed", "Bold"];
    var nid = 0;

    function classicIds() { try { return Object.keys(TAV_ICONS); } catch (e) { return []; } }
    function ids(k) { return k === "c" ? classicIds() : Object.keys(G[k] || {}); }
    function norm(s) {
        if (!s || typeof s !== "object") return null;
        var k = String(s.k || ""); if (!/^[chma]$/.test(k)) return null;
        var id = String(s.id || ""); if (ids(k).indexOf(id) < 0) return null;
        var c = s.c | 0, r = s.r | 0; if (c < 0 || c >= PAL.length) c = 0; if (r < 0 || r >= RINGS.length) r = 0;
        return { k: k, id: id, c: c, r: r };
    }
    function hash(str) { var h = 7; str = String(str || "?"); for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0; return h; }
    function glyph(k, id) {
        if (k === "c") { var p; try { p = TAV_ICONS[id]; } catch (e) {} return p ? '<g ' + st(1.7) + '>' + p + '</g>' : ""; }
        return (G[k] && G[k][id]) || "";
    }
    /* spec (or null) + letter fallback + px size -> inline SVG string. No spec: a coloured initial picked from the name, stable per person. */
    function render(spec, size, letter) {
        var sp = norm(spec), x = ++nid, n = size || 44, ci = sp ? sp.c : hash(letter) % PAL.length, p = PAL[ci], r = sp ? sp.r : 0, g = "cav" + x;
        var ring = "";
        if (r === 1) ring = '<circle cx="24" cy="24" r="22.600" fill="none" stroke="#e8be55" stroke-width="1.600"/>';
        else if (r === 2) ring = '<circle cx="24" cy="24" r="22.800" fill="none" stroke="#fff" stroke-opacity=".9" stroke-width="1.200"/><circle cx="24" cy="24" r="20.200" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width=".9"/>';
        else if (r === 3) ring = '<circle cx="24" cy="24" r="22.200" fill="none" stroke="' + p[0] + '" stroke-opacity=".55" stroke-width="3.400"/><circle cx="24" cy="24" r="23" fill="none" stroke="' + p[0] + '" stroke-width="1"/>';
        else if (r === 4) ring = '<circle cx="24" cy="24" r="22.500" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="1.500" stroke-dasharray="3 3.200"/>';
        else if (r === 5) ring = '<circle cx="24" cy="24" r="22" fill="none" stroke="' + p[1] + '" stroke-width="4"/><circle cx="24" cy="24" r="23.300" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width=".8"/>';
        var inner = sp ? '<g transform="translate(9.500 9.500) scale(1.200)" style="color:' + p[2] + ';--kc:' + p[1] + '" fill="currentColor">' + glyph(sp.k, sp.id) + '</g>'
            : '<text x="24" y="31.500" text-anchor="middle" font-size="22" font-weight="700" font-family="system-ui,sans-serif" fill="' + p[2] + '">' + String(letter || "?").charAt(0).toUpperCase().replace(/[<&>"]/g, "?") + '</text>';
        return '<svg class="cav" style="width:' + n + 'px;height:' + n + 'px;fill:#000;stroke:none;stroke-width:1" viewBox="0 0 48 48" width="' + n + '" height="' + n + '" aria-hidden="true"><defs><linearGradient id="' + g + '" x1=".15" y1="0" x2=".85" y2="1"><stop offset="0" stop-color="' + p[0] + '"/><stop offset="1" stop-color="' + p[1] + '"/></linearGradient></defs>'
            + '<circle cx="24" cy="24" r="24" fill="url(#' + g + ')"/>' + '<ellipse cx="19" cy="11" rx="14" ry="8" fill="#fff" opacity=".13"/>' + inner + ring + '</svg>';
    }
    window.ChatAvatars = { sets: ["c", "h", "m", "a"], names: NAMES, ids: ids, pal: PAL, rings: RINGS, norm: norm, render: render, glyph: glyph };
})();
