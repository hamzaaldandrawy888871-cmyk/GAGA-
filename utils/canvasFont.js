const fs = require("fs");
const path = require("path");
const { GlobalFonts } = require("@napi-rs/canvas");

let registered = false;

/**
 * Registers the bundled Cairo font with @napi-rs/canvas so Arabic & English
 * text renders reliably in Linux/Railway containers without system fonts.
 */
function ensureCanvasFonts() {
    if (registered) return;
    registered = true;

    const fontPath = path.resolve(__dirname, "..", "assets", "fonts", "Cairo.ttf");
    if (fs.existsSync(fontPath)) {
        try {
            GlobalFonts.registerFromPath(fontPath, "Cairo");
        } catch (err) {
            console.warn("⚠️ Failed to register Cairo font:", err?.message || err);
        }
    }
}

module.exports = { ensureCanvasFonts };
