const {
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ActionRowBuilder,
    MessageFlags
} = require("discord.js");

const FormState = require("../../database/models/FormState");
const {
    RADIO_PANEL_KEY,
    RADIO_INFO_KEY,
    buildRadioControlPanel,
    buildRadioInfoPayload
} = require("../../utils/radioPanel");
const { sendBotLog } = require("../../utils/logChannel");

async function syncRadioPanelButtons(client, hasActiveRadio) {
    const panelState = await FormState.findOne({ key: RADIO_PANEL_KEY }).lean();
    if (!panelState?.channelId || !panelState?.messageId) return;

    const ch = await client.channels.fetch(panelState.channelId).catch(() => null);
    if (!ch || !ch.isTextBased()) return;

    const msg = await ch.messages.fetch(panelState.messageId).catch(() => null);
    if (!msg) return;

    const updatedPanel = buildRadioControlPanel(hasActiveRadio);
    await msg.edit({ components: updatedPanel.components }).catch(() => null);
}

async function handleRadioInteraction(interaction) {
    const id = interaction.customId;

    if (interaction.isButton() && (id === "radio_create" || id === "radio_update")) {
        const existingInfo = await FormState.findOne({ key: RADIO_INFO_KEY }).lean();

        if (id === "radio_create" && existingInfo?.messageId) {
            await syncRadioPanelButtons(interaction.client, true);
            await interaction.reply({
                content: "⚠️ يوجد راديو نشط بالفعل! استخدم زر **🔄 تحديث الراديو** لتحديثه.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const modal = new ModalBuilder()
            .setCustomId(`radio_modal_${id}`)
            .setTitle(id === "radio_create" ? "📡 إنشاء راديو جديد" : "🔄 تحديث الراديو");

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("radio_number")
                    .setLabel("رقم الراديو")
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder("مثال: 105.5")
                    .setRequired(true)
                    .setMaxLength(50)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("radio_password")
                    .setLabel("الباسورد")
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder("مثال: FG2025")
                    .setRequired(true)
                    .setMaxLength(50)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("radio_notes")
                    .setLabel("ملاحظات (اختياري)")
                    .setStyle(TextInputStyle.Paragraph)
                    .setPlaceholder("اكتب أي ملاحظات للراديو (اختياري)...")
                    .setRequired(false)
                    .setMaxLength(400)
            )
        );

        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id.startsWith("radio_modal_")) {
        const radioNumber = interaction.fields.getTextInputValue("radio_number").trim();
        const password = interaction.fields.getTextInputValue("radio_password").trim();
        const notes = interaction.fields.getTextInputValue("radio_notes")?.trim() || "";

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const targetChannelId =
            (process.env.RADIO_CHANNEL_ID || "").trim() || interaction.channelId;

        const channel = await interaction.client.channels
            .fetch(targetChannelId)
            .catch(() => null);

        if (!channel || !channel.isTextBased()) {
            await interaction.editReply("❌ تعذر الوصول لروم الراديو.");
            return true;
        }

        // حذف رسالة الراديو القديمة إن وجدت
        const oldState = await FormState.findOne({ key: RADIO_INFO_KEY }).lean();
        if (oldState?.messageId && oldState.channelId) {
            const oldChannel = await interaction.client.channels
                .fetch(oldState.channelId)
                .catch(() => null);
            if (oldChannel && oldChannel.isTextBased()) {
                const oldMsg = await oldChannel.messages
                    .fetch(oldState.messageId)
                    .catch(() => null);
                if (oldMsg) {
                    await oldMsg.delete().catch(() => null);
                }
            }
        }

        const creatorName =
            interaction.member?.displayName ||
            interaction.user.globalName ||
            interaction.user.username;

        const payload = await buildRadioInfoPayload({
            radioNumber,
            password,
            userId: interaction.user.id,
            creatorName,
            notes
        });

        const sent = await channel.send(payload);

        await FormState.findOneAndUpdate(
            { key: RADIO_INFO_KEY },
            {
                key: RADIO_INFO_KEY,
                channelId: channel.id,
                messageId: sent.id,
                guildId: interaction.guildId || null
            },
            { upsert: true, new: true }
        );

        // تحديث أزرار الفورم: قفل "إنشاء راديو" وتفعيل "تحديث الراديو"
        await syncRadioPanelButtons(interaction.client, true);

        sendBotLog(interaction.client, {
            title: "📡 تحديث الراديو",
            description:
                `حدّث <@${interaction.user.id}> بيانات الراديو:\n` +
                `📻 **الرقم:** \`${radioNumber}\`\n` +
                `🔒 **الباسورد:** \`${password}\`` +
                (notes ? `\n📝 **ملاحظات:** ${notes}` : "")
        }).catch(() => null);

        await interaction.editReply(
            `✅ تم نشر بيانات الراديو في <#${channel.id}> وحذف الرسالة القديمة.`
        );
        return true;
    }

    return false;
}

module.exports = {
    handleRadioInteraction
};
