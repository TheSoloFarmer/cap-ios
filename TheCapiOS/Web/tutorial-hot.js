/* Tutorial text for the Hot (adults-only) area. Loaded by tutorial.js ONLY outside the White edition and only the std app; the steps and topics
   below are further gated at runtime to "Hot unlocked". Wording stays neutral. Never ship this text to the White Cap: it is not fetched there. */
(function () {
    "use strict";
    var steps = [
        { id: "hot", ord: 121, mode: "tap", view: "library", sel: '.nav-item[data-view="hotscroll"]', t: "Hot", l: ["Hot is the adults-only area. It is open on this device because you unlocked it. Tap it to look around."], hint: "Tap Hot", done: "view:hotscroll", gate: "hot", feats: ["H16", "H01"], ed: "SP" },
        { id: "hotland", ord: 122, mode: "next", view: "hotscroll", sel: "#hotLanding", t: "Four doors", l: ["Scroll is the endless feed, Videos has full-length clips, and the last two are for animation and comics. Tap any door when you want it; Back returns here.", "You can seal the whole area behind a PIN in Settings."], gate: "hot", feats: ["H01", "H09", "H10", "H11"], ed: "SP" }
    ];
    var topics = [
        { id: "hot", t: "Hot: the doors", l: ["Hot has four sections: Scroll, Videos, animation and comics. Back from a section returns to the doors; Back again leaves Hot."], view: "hotscroll", sel: "#hotLanding", feats: ["H01", "H16"], ed: "SP", gate: "hot", tip: "hotscroll" },
        { id: "hotscroll", t: "Hot Scroll feed", l: ["Swipe up or down for the next clip. The buttons on the right like, dislike, comment, share, go full screen or mute. Swipe sideways for full screen, and pull down at the top to refresh.", "The top row has search words, Home, Following and Discover chips, plus auto-scroll and the order button.", "A bar appears if someone shares a clip link with you; when you are caught up a button loads more."], view: "hotscroll", sel: "#hsTop", feats: ["H02", "H03", "H04", "H06", "H07", "G19"], ed: "SP", gate: "hot" },
        { id: "hotfollow", t: "Following and interests", l: ["Following shows only people and interests you follow, strictly. Press and hold the Following chip, or use Manage on a PC, to add a name or an interest."], view: "hotscroll", sel: "#hsFollowChip", feats: ["H05"], ed: "SP", gate: "hot" },
        { id: "hotlong", t: "Long videos", l: ["The long-videos switch in the top row swaps short clips for full-length ones that play inline. Double-tap the sides to jump ten seconds."], view: "hotscroll", sel: "#hsLong", feats: ["H08"], ed: "SP", gate: "hot" },
        { id: "hotlib", t: "Hot Library", l: ["Add a download to the Hot Library from its card. The Library tab has a Hot shelf, and you can lock it with its own PIN."], view: "library", sel: "#libHotNav", feats: ["H13"], ed: "SP", gate: "hot" },
        { id: "stars", t: "Stars", l: ["Stars is a ranked directory of thousands of performers and creators, refreshed daily. Sort by Popular, Trending (rising now) or New, pick a category chip such as type, region or niche, or search a name. Tap the star to follow; Following lists the ones you follow."], view: "stars", sel: "#starsGrid", feats: ["H12"], ed: "SP", gate: "hot", tip: "stars" },
        { id: "hotsettings", t: "Hot settings", l: ["Settings > Hot World has the unlock / seal switch, preload for the Hot feed and communities. On the phone you can also allow the car to show Hot (a premium option)."], view: "settings", sel: "#vaultWrap", feats: ["H14", "H15"], ed: "SP", gate: "hot" }
    ];
    if (window.CapTutorial && CapTutorial.addHot) CapTutorial.addHot({ steps: steps, topics: topics });
})();
