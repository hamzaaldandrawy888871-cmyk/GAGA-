const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags
} = require("discord.js");

const { RULES_TEXT } = require("../utils/rules");
const { getUserPermissions } = require("../utils/permissions");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("rules-setup")
        .setDescription("📜 نشر لوحة قوانين العصابة مع زر الموافقة")
        .setDefaultMemberPermissions(null),

    RULES_TEXT,

    async execute(interaction) {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageWarns) {
            return interaction.reply({
                content: "❌ ليس لديك صلاحية استخدام هذا الأمر.",
                flags: MessageFlags.Ephemeral
            });
        }

        const embed = new EmbedBuilder()
            .setColor(0x4B0082)
            .setTitle("📜 قوانين عصابة Elfaklhany Gang")
            .setDescription(RULES_TEXT)
            .setFooter({
                text: "Elfaklhany Gang"
            })
            .setTimestamp();

        const acceptButton =
            new ActionRowBuilder()
                .addComponents(
                    new ButtonBuilder()
                        .setCustomId("rules_accept")
                        .setLabel("أنا موافق على القوانين")
                        .setEmoji("✅")
                        .setStyle(ButtonStyle.Success)
                );

        return interaction.reply({
            embeds: [embed],
            components: [acceptButton]
        });
    }
};