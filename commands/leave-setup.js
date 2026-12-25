const {
    SlashCommandBuilder,
    MessageFlags
} = require("discord.js");

const { getUserPermissions } = require("../utils/permissions");
const { buildLeavePanel } = require("../utils/forms");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("leave-setup")
        .setDescription("إنشاء لوحة تسجيل الإجازات")
        // خليناها متاحة للكل ظاهريًا، والتحقق الحقيقي بيحصل جوه execute
        .setDefaultMemberPermissions(null),

    async execute(interaction) {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageLeaves) {
            return interaction.reply({
                content: "❌ ليس لديك صلاحية استخدام هذا الأمر.",
                flags: MessageFlags.Ephemeral
            });
        }

        const panel = buildLeavePanel();

        return interaction.reply({
            ...(panel.embeds ? { embeds: panel.embeds } : {}),
            components: panel.components,
            ...(panel.files ? { files: panel.files } : {})
        });
    }
};
