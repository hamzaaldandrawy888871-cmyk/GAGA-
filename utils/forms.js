const fs = require("fs");
const path = require("path");
const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    AttachmentBuilder
} = require("discord.js");

const {
    getTaskFormChannelId,
    ensureTaskFormsExist
} = require("./taskForm");
const {
    RADIO_PANEL_KEY,
    RADIO_INFO_KEY,
    buildRadioControlPanel
} = require("./radioPanel");
const { applyBotBranding, attachLogoToPayload } = require("./branding");
const FormState = require("../database/models/FormState");

const LEAVE_FORM_ROOM_ID = (process.env.LEAVE_FORM_ROOM_ID || "").trim();
const FALLBACK_ROOM_ID = (process.env.FORM_ROOM_ID || "").trim();
const ADMIN_PANEL_CHANNEL_ID = (process.env.ADMIN_PANEL_CHANNEL_ID || "").trim();
const RADIO_CHANNEL_ID = (process.env.RADIO_CHANNEL_ID || "").trim();

const LEAVE_PANEL_KEY = "leave_control_panel";
const LEAVE_PANEL_TITLE = "🏖️ نظام تسجيل وطلب الإجازات";
const LEAVE_PANEL_IMG_PATH = path.resolve(__dirname, "..", "assets", "leave_panel.jpg");
const ADMIN_PIN_TITLE = "🛠️ لوحة إدارة عصابة Elfaklhany Gang";
const PIN_REASON = "تثبيت لوحات البوت الأساسية";

// =====================================================
// بناء لوحة تقديم الإجازات (صورة كاملة مباشرة + الأزرار تحتها زي الراديو)
// =====================================================

function buildLeavePanel() {
    const buttons = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("leave_start")
            .setLabel("تقديم إجازة")
            .setEmoji("🟢")
            .setStyle(ButtonStyle.Success),

        new ButtonBuilder()
            .setCustomId("leave_end")
            .setLabel("إنهاء الإجازة")
            .setEmoji("🔴")
            .setStyle(ButtonStyle.Danger),

        new ButtonBuilder()
            .setCustomId("leave_status")
            .setLabel("حالة الإجازة")
            .setEmoji("📋")
            .setStyle(ButtonStyle.Primary)
    );

    if (fs.existsSync(LEAVE_PANEL_IMG_PATH)) {
        return {
            components: [buttons],
            files: [new AttachmentBuilder(LEAVE_PANEL_IMG_PATH, { name: "leave_panel.jpg" })],
            title: LEAVE_PANEL_TITLE
        };
    }

    const embed = new EmbedBuilder()
        .setColor(0x4B0082)
        .setTitle(LEAVE_PANEL_TITLE)
        .setDescription("استخدم الأزرار بالأسفل لتقديم أو إنهاء أو متابعة إجازتك.")
        .setTimestamp();
    applyBotBranding(embed, { footerText: "Elfaklhany Gang • Leave System", withThumbnail: true });

    return attachLogoToPayload({
        embeds: [embed],
        components: [buttons],
        title: LEAVE_PANEL_TITLE
    });
}

// =====================================================
// بناء لوحة الأدمن المثبتة في روم الإدارة
// =====================================================

function buildPinnedAdminEntryPanel() {
    const embed = new EmbedBuilder()
        .setColor(0x4B0082)
        .setTitle(ADMIN_PIN_TITLE)
        .setDescription(
            "لوحة التحكم المركزية للبوت.\n" +
            "اضغط الزر بالأسفل لفتح **لوحة الإدارة الخاصة بك** (تظهر لك وحدك حسب صلاحيات رولك)."
        )
        .setTimestamp();
    applyBotBranding(embed, { footerText: "Elfaklhany Gang • Admin Control", withThumbnail: true });

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("admin_open_ephemeral")
            .setLabel("فتح لوحة الإدارة")
            .setEmoji("🛠️")
            .setStyle(ButtonStyle.Primary)
    );

    return attachLogoToPayload({
        embeds: [embed],
        components: [row],
        title: ADMIN_PIN_TITLE
    });
}

async function sendAndPinPanel(client, channelId, panel) {
    if (!channelId) return { sent: false, reason: "no-channel" };

    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) {
        return { sent: false, reason: "channel-invalid" };
    }

    const message = await channel
        .send({
            ...(panel.embeds ? { embeds: panel.embeds } : {}),
            components: panel.components,
            ...(panel.files ? { files: panel.files } : {})
        })
        .catch(() => null);

    if (!message) return { sent: false, reason: "send-failed" };

    await message.pin(PIN_REASON).catch(() => null);

    return { sent: true, channelId, messageId: message.id };
}

async function pinFormPanelIfNotPinned(client, channelId, panel) {
    if (!channelId) return { sent: false, reason: "no-channel" };

    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) {
        return { sent: false, reason: "channel-invalid" };
    }

    const pins = await channel.messages.fetchPinned().catch(() => null);
    if (pins) {
        const alreadyPinned = pins.some(
            (message) =>
                message.author?.id === client.user.id &&
                message.embeds?.[0]?.title === panel.title
        );

        if (alreadyPinned) {
            return { sent: false, reason: "already-pinned" };
        }
    }

    return sendAndPinPanel(client, channelId, panel);
}

function getFormRooms() {
    const leaveRoom = LEAVE_FORM_ROOM_ID || FALLBACK_ROOM_ID;
    const taskRoom = getTaskFormChannelId();
    const adminRoom = ADMIN_PANEL_CHANNEL_ID;
    const radioRoom = RADIO_CHANNEL_ID;

    return { leaveRoom, taskRoom, adminRoom, radioRoom };
}

async function ensureFormsPinned(client) {
    const { leaveRoom, taskRoom, adminRoom, radioRoom } = getFormRooms();
    const results = [];

    if (leaveRoom) {
        const channel = await client.channels.fetch(leaveRoom).catch(() => null);
        if (channel && channel.isTextBased()) {
            const state = await FormState.findOne({ key: LEAVE_PANEL_KEY }).lean();
            const existingMsg =
                state?.messageId && state.channelId === leaveRoom
                    ? await channel.messages.fetch(state.messageId).catch(() => null)
                    : null;

            const isUpToDate =
                existingMsg &&
                existingMsg.attachments?.some((a) => a.name === "leave_panel.jpg") &&
                !existingMsg.embeds?.length &&
                existingMsg.components?.length > 0;

            if (!isUpToDate) {
                // حذف اللوحة القديمة (سواء من FormState أو المثبتة بالـ Embed القديم)
                if (existingMsg) {
                    await existingMsg.delete().catch(() => null);
                }
                const pins = await channel.messages.fetchPinned().catch(() => null);
                if (pins) {
                    for (const msg of pins.values()) {
                        if (
                            msg.author?.id === client.user.id &&
                            (msg.embeds?.[0]?.title === LEAVE_PANEL_TITLE ||
                                msg.attachments?.some((a) => a.name === "leave_panel.jpg"))
                        ) {
                            await msg.delete().catch(() => null);
                        }
                    }
                }

                const panel = buildLeavePanel();
                const sent = await channel
                    .send({
                        ...(panel.embeds ? { embeds: panel.embeds } : {}),
                        components: panel.components,
                        ...(panel.files ? { files: panel.files } : {})
                    })
                    .catch(() => null);

                if (sent) {
                    await sent.pin(PIN_REASON).catch(() => null);
                    await FormState.findOneAndUpdate(
                        { key: LEAVE_PANEL_KEY },
                        {
                            key: LEAVE_PANEL_KEY,
                            channelId: leaveRoom,
                            messageId: sent.id,
                            guildId: channel.guildId || null
                        },
                        { upsert: true, new: true }
                    );
                    results.push({ panel: "leave", sent: true, channelId: leaveRoom });
                    console.log(`📌 Sent & pinned image-style leave panel in channel ${leaveRoom}`);
                }
            }
        }
    }

    if (adminRoom) {
        const res = await pinFormPanelIfNotPinned(client, adminRoom, buildPinnedAdminEntryPanel());
        results.push({ panel: "admin", ...res });
        if (res.sent) {
            console.log(`📌 Pinned admin panel in channel ${res.channelId}`);
        }
    }

    if (radioRoom) {
        const channel = await client.channels.fetch(radioRoom).catch(() => null);
        if (channel && channel.isTextBased()) {
            const [state, infoState] = await Promise.all([
                FormState.findOne({ key: RADIO_PANEL_KEY }).lean(),
                FormState.findOne({ key: RADIO_INFO_KEY }).lean()
            ]);

            const existingMsg =
                state?.messageId && state.channelId === radioRoom
                    ? await channel.messages.fetch(state.messageId).catch(() => null)
                    : null;

            // لو لوحة الراديو موجودة بالفعل في الروم، نسيبها في مكانها ولا ننزلها لتحت عند الريستارت
            if (!existingMsg) {
                const hasActiveRadio = Boolean(infoState?.messageId);
                const panel = buildRadioControlPanel(hasActiveRadio);
                const sent = await channel
                    .send({
                        ...(panel.content ? { content: panel.content } : {}),
                        components: panel.components,
                        ...(panel.files ? { files: panel.files } : {})
                    })
                    .catch(() => null);

                if (sent) {
                    await FormState.findOneAndUpdate(
                        { key: RADIO_PANEL_KEY },
                        {
                            key: RADIO_PANEL_KEY,
                            channelId: radioRoom,
                            messageId: sent.id,
                            guildId: channel.guildId || null
                        },
                        { upsert: true, new: true }
                    );
                    console.log(`📡 Sent clean Radio Control Panel in channel ${radioRoom}`);
                }
            }
        }
    }

    if (taskRoom) {
        const res = await ensureTaskFormsExist(client, taskRoom);
        results.push({ panel: "task", ...res });
        if (res.updated) {
            console.log(`📋 Sent task & selection forms in channel ${res.channelId}`);
        }
    }

    return results;
}

module.exports = {
    LEAVE_PANEL_TITLE,
    ADMIN_PIN_TITLE,
    buildLeavePanel,
    buildPinnedAdminEntryPanel,
    sendAndPinPanel,
    pinFormPanelIfNotPinned,
    ensureFormsPinned,
    getFormRooms
};
