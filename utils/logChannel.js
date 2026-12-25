const { EmbedBuilder } = require("discord.js");
const { applyBotBranding, attachLogoToPayload } = require("./branding");
const { getThemeColors } = require("./permissions");

const LOG_CHANNEL_ID = process.env.LOG_CHANNEL_ID || null;

let cachedClient = null;

function setLogClient(client) {
    cachedClient = client;
}

async function getLogChannel(client) {
    const chosen = client || cachedClient;
    if (!chosen || !LOG_CHANNEL_ID) return null;

    const channel = await chosen.channels
        .fetch(LOG_CHANNEL_ID)
        .catch(() => null);

    return channel && channel.isTextBased() ? channel : null;
}

async function sendBotLog(client, options = {}) {
    try {
        const channel = await getLogChannel(client);
        if (!channel) {
            return { posted: false, reason: "no_log_channel" };
        }

        const theme = await getThemeColors().catch(() => ({ primary: 0x7b2cbf }));
        const nowTs = Math.floor(Date.now() / 1000);
        const embed = new EmbedBuilder()
            .setColor(options.color || theme.primary)
            .setTitle(options.title || "📋 سجل النظام")
            .setTimestamp();
        applyBotBranding(embed, {
            footerText: options.footer || "Elfaklhany Gang • System Audit",
            withThumbnail: !options.thumbnail
        });

        const descParts = [];
        if (options.description) {
            descParts.push(options.description);
        }
        descParts.push(`🕒 <t:${nowTs}:F> (<t:${nowTs}:R>)`);
        embed.setDescription(descParts.join("\n\n"));

        const fields = (options.fields || []).filter(Boolean);
        if (fields.length) {
            embed.addFields(fields);
        }

        if (options.thumbnail) {
            embed.setThumbnail(options.thumbnail);
        }

        const payload = { embeds: [embed] };
        if (options.content) {
            payload.content = options.content;
            payload.allowedMentions = { parse: ["users", "roles", "everyone"] };
        }

        const message = await channel.send(attachLogoToPayload(payload));
        return { posted: true, messageId: message.id };
    } catch (error) {
        console.error("❌ Log Channel Error:", error.message);
        return { posted: false, reason: "error" };
    }
}

module.exports = {
    sendBotLog,
    setLogClient,
    getLogChannel,
    LOG_CHANNEL_ID
};
