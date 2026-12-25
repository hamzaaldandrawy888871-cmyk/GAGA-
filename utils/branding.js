const fs = require("fs");
const path = require("path");
const { AttachmentBuilder } = require("discord.js");

const LOGO_PATH = path.resolve(__dirname, "..", "assets", "logo.jpg");
const LOGO_ATTACHMENT_URL = "attachment://logo.jpg";

function hasLogoFile() {
    return fs.existsSync(LOGO_PATH);
}

function getLogoAttachment() {
    if (!hasLogoFile()) return null;
    return new AttachmentBuilder(LOGO_PATH, { name: "logo.jpg" });
}

function applyBotBranding(embed, { footerText = "Elfaklhany Gang", withThumbnail = false } = {}) {
    if (hasLogoFile()) {
        embed.setFooter({ text: footerText, iconURL: LOGO_ATTACHMENT_URL });
        if (withThumbnail) {
            embed.setThumbnail(LOGO_ATTACHMENT_URL);
        }
    } else {
        embed.setFooter({ text: footerText });
    }
    return embed;
}

function attachLogoToPayload(payload) {
    const file = getLogoAttachment();
    if (!file) return payload;
    const existingFiles = Array.isArray(payload.files) ? payload.files : [];
    return {
        ...payload,
        attachments: [],
        files: [...existingFiles, file]
    };
}

module.exports = {
    LOGO_PATH,
    LOGO_ATTACHMENT_URL,
    hasLogoFile,
    getLogoAttachment,
    applyBotBranding,
    attachLogoToPayload
};
