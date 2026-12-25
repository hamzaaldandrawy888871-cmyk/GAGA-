const { MessageFlags } = require("discord.js");
const { checkRateLimit } = require("../utils/rateLimit");
const { fetchGuildMembers } = require("../utils/guildCache");
const { handleRulesInteraction } = require("./interactions/rulesInteractions");
const { handleLeaveInteraction } = require("./interactions/leaveInteractions");
const { handleTaskWarnInteraction } = require("./interactions/taskWarnInteractions");
const { handleVoiceInteraction } = require("./interactions/voiceInteractions");
const { handleRadioInteraction } = require("./interactions/radioInteractions");
const { handleCraftingInteraction } = require("./interactions/craftingInteractions");
const { handleLaundryInteraction } = require("./interactions/laundryInteractions");
const { handleAdminInteraction } = require("./interactions/adminInteractions");

console.log("✅ interactionHandler.js loaded (modular)");

module.exports = async (interaction) => {
    // 1) أوامر السلاش
    if (interaction.isChatInputCommand()) {
        const command = interaction.client.commands.get(interaction.commandName);
        if (!command) return;
        await command.execute(interaction);
        return;
    }

    // تحديث كاش الأعضاء في الخلفية
    if (interaction.guild) {
        fetchGuildMembers(interaction.guild);
    }

    // 2) حماية من السبام على الأزرار والقوائم
    if (
        interaction.isButton() ||
        interaction.isAnySelectMenu()
    ) {
        const rate = checkRateLimit(interaction.user.id);
        if (!rate.allowed) {
            const msg = rate.blocked
                ? `⏳ تم إيقافك مؤقتًا بسبب الضغط السريع. حاول بعد ${rate.remainingSeconds} ثانية.`
                : "⏳ من فضلك اهدأ قليلًا بين الضغطات.";
            await interaction
                .reply({ content: msg, flags: MessageFlags.Ephemeral })
                .catch(() => null);
            return;
        }
    }

    // 3) تمرير التفاعل للمعالج المناسب
    if (await handleRulesInteraction(interaction)) return;
    if (await handleLeaveInteraction(interaction)) return;
    if (await handleTaskWarnInteraction(interaction)) return;
    if (await handleVoiceInteraction(interaction)) return;
    if (await handleRadioInteraction(interaction)) return;
    if (await handleCraftingInteraction(interaction)) return;
    if (await handleLaundryInteraction(interaction)) return;
    if (await handleAdminInteraction(interaction)) return;
};
