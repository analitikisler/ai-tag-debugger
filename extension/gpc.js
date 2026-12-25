// Runs in the recorded site's pages (MAIN world, before its own scripts) when "Browse with Global Privacy Control" is
// ticked: the property a browser with the signal on has. The Sec-GPC header goes with it, see lib/testmode.js.
Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true, configurable: true, enumerable: true });
