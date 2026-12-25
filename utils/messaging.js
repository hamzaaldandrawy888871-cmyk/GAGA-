const { EmbedBuilder } = require("discord.js");
const MessageLog = require("../database/models/MessageLog");
const { sendBotLog } = require("./logChannel");
const { getThemeColors } = require("./permissions");

const BOT_MESSAGE_COLOR = 0x4B0082;

function isValidImageUrl(url) {
    if (!url || typeof url !== "string") return false;
    return /^https?:\/\/\S+/i.test(url.trim());
}

function buildBotMessageEmbed(content, { title = null, imageUrl = null, color = null } = {}) {
    const embed = new EmbedBuilder()
        .setColor(color || BOT_MESSAGE_COLOR)
        .setDescription(content)
        .setFooter({ text: "Elfaklhany Gang" })
        .setTimestamp();

    if (title) {
        embed.setTitle(title);
    }

    if (isValidImageUrl(imageUrl)) {
        embed.setImage(imageUrl.trim());
    }

    return embed;
}

// بناء رسالة واقعية (الوضع الافتراضي: رسالة طبيعية زي بوت فايز بدون بوكس إيمبد، بخط واضح ومنشن حقيقي)
function buildBotMessagePayload(
    content,
    { title = null, imageUrl = null, fileUrls = [], mention = null, style = "normal", color = null } = {}
) {
    let cleanText = String(content || "").replace(/\\n/g, "\n").trim();
    const mentions = [];

    if (
        mention &&
        (mention === "@everyone" ||
            mention === "@here" ||
            /^<@!?\d+>$|^<@&\d+>$/.test(mention))
    ) {
        mentions.push(mention);
    }

    const validFiles = [
        ...(isValidImageUrl(imageUrl) ? [imageUrl.trim()] : []),
        ...(Array.isArray(fileUrls) ? fileUrls.filter(isValidImageUrl).map((u) => u.trim()) : [])
    ];

    // وضع الإيمبد الاختياري فقط لو طلب المستخدم
    if (style === "embed") {
        if (!mentions.includes("@everyone") && /(^|\s)@everyone(\s|$)/.test(cleanText)) {
            mentions.push("@everyone");
            cleanText = cleanText.replace(/(^|\s)@everyone(\s|$)/g, " ").trim();
        }
        if (!mentions.includes("@here") && /(^|\s)@here(\s|$)/.test(cleanText)) {
            mentions.push("@here");
            cleanText = cleanText.replace(/(^|\s)@here(\s|$)/g, " ").trim();
        }

        const embed = buildBotMessageEmbed(cleanText || " ", { title, imageUrl, color });
        const payload = { embeds: [embed] };
        if (mentions.length) {
            payload.content = mentions.join(" ");
            payload.allowedMentions = { parse: ["everyone", "users", "roles"] };
        }
        if (validFiles.length) {
            payload.files = validFiles;
        }
        return payload;
    }

    // الوضع الواقعي الطبيعي (مثل بوت فايز): نص مباشر بدون إيمبد + عنوان بخط كبير + منشن + صور/ملفات مرفقة
    const lines = [];
    if (title) {
        lines.push(`## ${title}`);
    }
    if (cleanText) {
        lines.push(cleanText);
    }
    if (mentions.length) {
        lines.push(mentions.join(" "));
    }

    const payload = {
        content: lines.join("\n").slice(0, 2000) || " ",
        allowedMentions: { parse: ["everyone", "users", "roles"] }
    };

    if (validFiles.length) {
        payload.files = validFiles;
    }

    return payload;
}

// تنسيق رسائل الـ DM بخط أكبر وأوضح باستخدام Markdown headings
function formatLargeDmContent(content, { title = null } = {}) {
    const cleanText = String(content || "").replace(/\\n/g, "\n").trim();
    const lines = [];

    if (title) {
        lines.push(`## ${title}`);
    }

    // تكبير أول سطر لو بيبدأ بـ **...** عشان يبقى واضح وكبير في الخاص
    const rawLines = cleanText.split("\n");
    if (!title && rawLines.length > 0 && /^\*\*[^*]+\*\*$/.test(rawLines[0].trim())) {
        rawLines[0] = `## ${rawLines[0].trim().replace(/^\*\*|\*\*$/g, "")}`;
    }

    lines.push(rawLines.join("\n"));
    return lines.join("\n").slice(0, 2000);
}

async function logSentMessage({
    senderId,
    senderUsername,
    targetType,
    targetId,
    targetLabel = "",
    content
}) {
    try {
        await MessageLog.create({
            senderId,
            senderUsername,
            targetType,
            targetId,
            targetLabel,
            content
        });
    } catch (error) {
        console.error("❌ Message Log Error:", error);
    }

    const contentPreview =
        String(content || "").slice(0, 160) +
        (String(content || "").length > 160 ? "…" : "");

    const targetText =
        targetType === "dm"
            ? `📨 خاص إلى <@${targetId}>`
            : `💬 في روم: ${targetLabel || targetId}`;

    sendBotLog(null, {
        title: "📨 رسالة من البوت",
        description:
            `**${targetText}**\n\n` +
            `👮 بواسطة: <@${senderId}>\n` +
            `📝 ${contentPreview}`,
        fields: [
            {
                name: "المُرسِل",
                value: `<@${senderId}> (${senderUsername})`,
                inline: true
            }
        ]
    }).catch(() => null);
}

async function sendDirectMessageWithFallback(client, userId, content, options = {}) {
    const dmText = formatLargeDmContent(content, options);
    const dmPayload = { content: dmText };

    if (isValidImageUrl(options.imageUrl)) {
        dmPayload.files = [options.imageUrl.trim()];
    }

    try {
        const user = await client.users.fetch(userId);
        await user.send(dmPayload);

        return { delivered: true, viaFallback: false };
    } catch (error) {
        console.error("❌ DM Send Error:", error.message);

        const fallbackChannelId = process.env.DM_FALLBACK_CHANNEL_ID;
        if (!fallbackChannelId) {
            return { delivered: false, viaFallback: false };
        }

        try {
            const fallbackChannel = await client.channels.fetch(fallbackChannelId);
            if (!fallbackChannel || !fallbackChannel.isTextBased()) {
                return { delivered: false, viaFallback: false };
            }

            await fallbackChannel.send({
                content: `⚠️ <@${userId}> الرسايل الخاصة عندك مقفولة، فبنبعتلك الرسالة هنا:\n${dmText}`.slice(0, 2000),
                ...(dmPayload.files ? { files: dmPayload.files } : {})
            });

            return { delivered: true, viaFallback: true };
        } catch (fallbackError) {
            console.error("❌ DM Fallback Channel Error:", fallbackError.message);
            return { delivered: false, viaFallback: false };
        }
    }
}

async function sendChannelMessage(channel, content, options = {}) {
    let color = options.color;
    if (!color && options.style === "embed") {
        const theme = await getThemeColors().catch(() => ({ primary: BOT_MESSAGE_COLOR }));
        color = theme.primary;
    }
    return channel.send(buildBotMessagePayload(content, { ...options, color }));
}

module.exports = {
    BOT_MESSAGE_COLOR,
    isValidImageUrl,
    buildBotMessageEmbed,
    buildBotMessagePayload,
    formatLargeDmContent,
    sendDirectMessageWithFallback,
    sendChannelMessage,
    logSentMessage
};
