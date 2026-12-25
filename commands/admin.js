const {
    SlashCommandBuilder,
    MessageFlags
} = require("discord.js");

const { getUserPermissions } = require("../utils/permissions");
const { createAdminDashboard } = require("../utils/adminPanel");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("admin")
        .setDescription("فتح لوحة إدارة البوت")
        .setDefaultMemberPermissions(null),

    async execute(interaction) {
        const perms = await getUserPermissions(interaction);

        if (!perms.canOpenAdmin) {
            return interaction.reply({
                content: "❌ ليس لديك صلاحية استخدام لوحة الإدارة.",
                flags: MessageFlags.Ephemeral
            });
        }

        return interaction.reply({
            ...createAdminDashboard(perms),
            flags: MessageFlags.Ephemeral
        });
    }
};