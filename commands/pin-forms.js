const { SlashCommandBuilder, MessageFlags } = require("discord.js");

const { isWhitelisted } = require("../utils/permissions");
const {
    buildLeavePanel,
    getFormRooms,
    sendAndPinPanel
} = require("../utils/forms");
const { refreshTaskForm } = require("../utils/taskForm");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("pin-forms")
        .setDescription("تثبيت لوحة الإجازات وفورم التاسكات والورنات في روماتها")
        .setDefaultMemberPermissions(null),

    async execute(interaction) {
        if (!isWhitelisted(interaction)) {
            return interaction.reply({
                content: "❌ ليس لديك صلاحية استخدام هذا الأمر.",
                flags: MessageFlags.Ephemeral
            });
        }

        const { leaveRoom, taskRoom } = getFormRooms();
        const leaveChannelId = leaveRoom || interaction.channelId;
        const taskChannelId = taskRoom || interaction.channelId;

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const leaveResult = await sendAndPinPanel(
            interaction.client,
            leaveChannelId,
            buildLeavePanel()
        );

        const taskResult = await refreshTaskForm(
            interaction.client,
            taskChannelId
        );

        const lines = [];

        if (leaveResult.sent) {
            lines.push(`✅ لوحة الإجازات اتثبتت في <#${leaveResult.channelId}>`);
        } else {
            lines.push(`❌ لوحة الإجازات متبعتتش (${leaveResult.reason})`);
        }

        if (taskResult.updated) {
            lines.push(`✅ فورم التاسكات والورنات اتحدث واتثبت في <#${taskResult.channelId}>`);
        } else {
            lines.push(`❌ فورم التاسكات والورنات متبعتش (${taskResult.reason})`);
        }

        return interaction.editReply(lines.join("\n"));
    }
};
