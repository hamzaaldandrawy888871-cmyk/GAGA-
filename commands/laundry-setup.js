const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const { getUserPermissions } = require("../utils/permissions");
const { ensureLaundryFormExists } = require("../utils/laundryForm");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("laundry-setup")
        .setDescription("تثبيت فورم غسيل الأموال في الروم الحالي"),

    async execute(interaction) {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageLaundry) {
            await interaction.reply({
                content: "❌ هذا الأمر متاح لمسئول الغسيل أو الإدارة العليا فقط.",
                flags: MessageFlags.Ephemeral
            });
            return;
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const msgId = await ensureLaundryFormExists(interaction.client, interaction.channelId);
        if (!msgId) {
            await interaction.editReply("❌ تعذر إرسال فورم غسيل الأموال في هذا الروم.");
            return;
        }

        await interaction.editReply("✅ تم تثبيت فورم غسيل الأموال في هذا الروم بنجاح.");
    }
};
