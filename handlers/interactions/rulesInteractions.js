const { MessageFlags } = require("discord.js");
const RulesAcceptance = require("../../database/models/RulesAcceptance");
const { sendBotLog } = require("../../utils/logChannel");

async function handleRulesInteraction(interaction) {
    if (!interaction.isButton() || interaction.customId !== "rules_accept") {
        return false;
    }

    const userId = interaction.user.id;
    const username = interaction.user.username;

    const existing = await RulesAcceptance.findOne({ userId });

    if (existing) {
        await interaction.reply({
            content: "✅ أنت بالفعل مسجل موافقتك على قوانين العصابة.",
            flags: MessageFlags.Ephemeral
        });
        return true;
    }

    await RulesAcceptance.create({
        userId,
        username,
        acceptedAt: new Date()
    });

    await interaction.reply({
        content: "✅ تم تسجيل موافقتك على قوانين عصابة Elfaklhany Gang بنجاح!",
        flags: MessageFlags.Ephemeral
    });

    sendBotLog(interaction.client, {
        title: "📜 موافقة على القوانين",
        description: `وافق <@${userId}> (${username}) على قوانين العصابة.`
    }).catch(() => null);

    return true;
}

module.exports = {
    handleRulesInteraction
};
