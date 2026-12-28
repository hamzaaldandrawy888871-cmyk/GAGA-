const fs = require("fs");
const path = require("path");
const {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    AttachmentBuilder
} = require("discord.js");
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const { ensureCanvasFonts } = require("./canvasFont");
ensureCanvasFonts();

const RADIO_PANEL_KEY = "radio_control_panel";
const RADIO_INFO_KEY = "radio_info_message";
const RADIO_PANEL_TITLE = "📡 لوحة التحكم في الراديو";
const RADIO_PANEL_IMG_PATH = path.resolve(__dirname, "..", "assets", "radio_panel.jpg");
const RADIO_INFO_IMG_PATH = path.resolve(__dirname, "..", "assets", "radio_info.jpg");

// لو في راديو شغال بالفعل: نقفل "إنشاء راديو" ونفعّل "تحديث الراديو" فقط
function buildRadioControlPanel(hasActiveRadio = false) {
    const payload = {
        components: [
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId("radio_create")
                    .setLabel("إنشاء راديو")
                    .setEmoji("➕")
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(Boolean(hasActiveRadio)),

                new ButtonBuilder()
                    .setCustomId("radio_update")
                    .setLabel("تحديث الراديو")
                    .setEmoji("🔄")
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(!hasActiveRadio)
            )
        ],
        title: RADIO_PANEL_TITLE
    };

    if (fs.existsSync(RADIO_PANEL_IMG_PATH)) {
        payload.files = [new AttachmentBuilder(RADIO_PANEL_IMG_PATH, { name: "radio_panel.jpg" })];
    } else {
        payload.content = "📡 **لوحة التحكم في الراديو — Elfaklhany Gang**";
    }

    return payload;
}

function drawPillBox(ctx, x, y, width, height, text) {
    const radius = height / 2;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();

    const grad = ctx.createLinearGradient(x, y, x, y + height);
    grad.addColorStop(0, "#240B3B");
    grad.addColorStop(1, "#140524");
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = 2;
    ctx.strokeStyle = "#9D4EDD";
    ctx.stroke();

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 28px Cairo, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(text || "—").slice(0, 22), x + width / 2, y + height / 2 + 1, width - 16);
    ctx.restore();
}

function formatCairoDateTime(date = new Date()) {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Africa/Cairo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
    }).formatToParts(date);

    const get = (type) => parts.find((p) => p.type === type)?.value || "";
    return `${get("year")}-${get("month")}-${get("day")}  |  ${get("hour")}:${get("minute")} ${get("dayPeriod").toUpperCase()} (Cairo)`;
}

async function renderRadioInfoImage({ radioNumber, password, creatorName, createdAt = new Date() }) {
    const baseImage = await loadImage(RADIO_INFO_IMG_PATH);
    const canvas = createCanvas(baseImage.width, baseImage.height);
    const ctx = canvas.getContext("2d");

    ctx.drawImage(baseImage, 0, 0);

    drawPillBox(ctx, 568, 129, 250, 40, radioNumber);
    drawPillBox(ctx, 568, 177, 195, 40, password);
    drawPillBox(ctx, 568, 225, 205, 40, creatorName);

    // كتابة تاريخ ووقت الإنشاء أسفل الصورة
    const dateTimeText = formatCairoDateTime(createdAt);
    ctx.save();
    ctx.fillStyle = "rgba(18, 6, 32, 0.85)";
    ctx.fillRect(420, 316, 440, 22);
    ctx.fillStyle = "#E9D5FF";
    ctx.font = "bold 14px Cairo, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(dateTimeText, 640, 327);
    ctx.restore();

    return canvas.toBuffer("image/png");
}

async function buildRadioInfoPayload({ radioNumber, password, userId, creatorName, notes = "" }) {
    const cleanNotes = String(notes || "").trim();
    const mentionLine = cleanNotes
        ? `@everyone\n### 📝 ملاحظات: ${cleanNotes}`
        : "@everyone";

    if (fs.existsSync(RADIO_INFO_IMG_PATH)) {
        try {
            const buffer = await renderRadioInfoImage({
                radioNumber,
                password,
                creatorName: creatorName || userId
            });
            return {
                content: mentionLine,
                allowedMentions: { parse: ["everyone"] },
                files: [new AttachmentBuilder(buffer, { name: "radio_info.png" })]
            };
        } catch (err) {
            console.error("❌ renderRadioInfoImage Error:", err.message);
        }
    }

    return {
        content:
            `${mentionLine}\n📡 **معلومات الراديو الحالية**\n` +
            `📻 **رقم الراديو:** \`${radioNumber}\`  |  🔒 **الباسورد:** \`${password}\`  |  👤 **بواسطة:** <@${userId}>`,
        allowedMentions: { parse: ["everyone", "users"] }
    };
}

module.exports = {
    RADIO_PANEL_KEY,
    RADIO_INFO_KEY,
    RADIO_PANEL_TITLE,
    buildRadioControlPanel,
    renderRadioInfoImage,
    buildRadioInfoPayload
};
