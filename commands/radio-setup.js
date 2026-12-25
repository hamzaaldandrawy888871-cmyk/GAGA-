const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { getUserPermissions } = require("../utils/permissions");
const { RADIO_PANEL_KEY, buildRadioControlPanel } = require("../utils/radioPanel");
const FormState = require("../database/models/FormState");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("radio-setup")
        .setDescription("نشر لوحة التحكم في الراديو في الروم")
        .setDefaultMemberPermissions(null),

    async execute(interaction) {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageWarns) {
            return interaction.reply({
                content: "❌ ليس لديك صلاحية استخدام هذا الأمر.",
                flags: MessageFlags.Ephemeral
            });
        }

        const panel = buildRadioControlPanel();
        const replyMsg = await interaction.channel.send({
            ...(panel.content ? { content: panel.content } : {}),
            components: panel.components,
            ...(panel.files ? { files: panel.files } : {})
        });

        await FormState.findOneAndUpdate(
            { key: RADIO_PANEL_KEY },
            {
                key: RADIO_PANEL_KEY,
                channelId: interaction.channelId,
                messageId: replyMsg.id,
                guildId: interaction.guildId || null
            },
            { upsert: true, new: true }
        );

        return interaction.reply({
            content: "✅ تم نشر لوحة الراديو بنجاح.",
            flags: MessageFlags.Ephemeral
        });
    }
};
