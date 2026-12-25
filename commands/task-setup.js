const {
    SlashCommandBuilder,
    MessageFlags
} = require("discord.js");

const { getUserPermissions } = require("../utils/permissions");
const { refreshTaskForm } = require("../utils/taskForm");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("task-setup")
        .setDescription("إنشاء وتثبيت فورم متابعة التاسكات والورنات في هذا الروم")
        .setDefaultMemberPermissions(null),

    async execute(interaction) {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageWarns) {
            return interaction.reply({
                content: "❌ ليس لديك صلاحية استخدام هذا الأمر.",
                flags: MessageFlags.Ephemeral
            });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const result = await refreshTaskForm(
            interaction.client,
            interaction.channelId
        );

        if (!result.updated) {
            return interaction.editReply(
                "❌ تعذر إنشاء فورم التاسكات والورنات في هذا الروم. تأكد من صلاحيات البوت."
            );
        }

        return interaction.editReply(
            `✅ تم إنشاء وتثبيت فورم متابعة التاسكات والورنات في <#${result.channelId}>.\n` +
            "أي إضافة/إزالة عضو أو ورن هيحدث الفورم ده تلقائيًا ويمسح القديم."
        );
    }
};
