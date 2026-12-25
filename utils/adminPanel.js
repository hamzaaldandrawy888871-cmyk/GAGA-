const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");
const { RANK_LABELS } = require("./permissions");

function chunkButtons(buttons, size = 4) {
    const rows = [];
    for (let i = 0; i < buttons.length; i += size) {
        rows.push(new ActionRowBuilder().addComponents(buttons.slice(i, i + size)));
    }
    return rows;
}

function createAdminDashboard(permsInput = false) {
    const perms =
        typeof permsInput === "boolean"
            ? {
                  rank: permsInput ? "owner" : "supervisor",
                  isWhitelisted: permsInput,
                  canManageWarns: true,
                  canManageLeaves: true,
                  canSendMessages: true,
                  canManageMemberRoles: true,
                  canManageVoices: true,
                  canDeleteOrReset: permsInput,
                  canFullReset: permsInput,
                  canConfigureRoles: permsInput
              }
            : permsInput || {};

    const rankLabel = perms.rank ? RANK_LABELS[perms.rank] || perms.rank : "إدارة";

    const embed = new EmbedBuilder()
        .setColor(0x4B0082)
        .setTitle("🛠️ لوحة إدارة البوت")
        .setDescription(
            `🎖️ **رتبتك الحالية:** ${rankLabel}\n` +
            "الأزرار الظاهرة بالأسفل مخصصة لصلاحياتك فقط."
        )
        .setFooter({ text: "Elfaklhany Gang" })
        .setTimestamp();

    const mainButtons = [];

    if (perms.canManageLeaves) {
        mainButtons.push(
            new ButtonBuilder()
                .setCustomId("admin_leaves")
                .setLabel("إدارة الإجازات")
                .setEmoji("🏖️")
                .setStyle(ButtonStyle.Secondary)
        );
    }

    if (perms.canDeleteOrReset) {
        mainButtons.push(
            new ButtonBuilder()
                .setCustomId("admin_leave_purge_channel")
                .setLabel("مسح روم الإجازات")
                .setEmoji("🧹")
                .setStyle(ButtonStyle.Danger),

            new ButtonBuilder()
                .setCustomId("admin_purge_any_channel")
                .setLabel("تصفية رسائل روم")
                .setEmoji("🗑️")
                .setStyle(ButtonStyle.Danger)
        );
    }

    if (perms.canManageWarns) {
        mainButtons.push(
            new ButtonBuilder()
                .setCustomId("admin_task_form")
                .setLabel("فورم التاسكات")
                .setEmoji("📋")
                .setStyle(ButtonStyle.Primary),

            new ButtonBuilder()
                .setCustomId("admin_warn_log")
                .setLabel("سجل الورنات")
                .setEmoji("🗂️")
                .setStyle(ButtonStyle.Secondary),

            new ButtonBuilder()
                .setCustomId("admin_radio_reset")
                .setLabel("تصفير الراديو")
                .setEmoji("📡")
                .setStyle(ButtonStyle.Danger)
        );
    }

    if (perms.canManageVoices) {
        mainButtons.push(
            new ButtonBuilder()
                .setCustomId("admin_voice_panel")
                .setLabel("إدارة الفويسات")
                .setEmoji("🔊")
                .setStyle(ButtonStyle.Primary)
        );
    }

    if (perms.canManageMemberRoles) {
        mainButtons.push(
            new ButtonBuilder()
                .setCustomId("admin_roles_manage")
                .setLabel("إدارة رولات الأعضاء")
                .setEmoji("🎖️")
                .setStyle(ButtonStyle.Primary)
        );
    }

    if (perms.canSendMessages) {
        mainButtons.push(
            new ButtonBuilder()
                .setCustomId("admin_send")
                .setLabel("إرسال رسالة")
                .setEmoji("📨")
                .setStyle(ButtonStyle.Success)
        );
    }

    if (perms.canManageWarns || perms.canManageLeaves) {
        mainButtons.push(
            new ButtonBuilder()
                .setCustomId("admin_rules")
                .setLabel("موافقات القوانين")
                .setEmoji("📄")
                .setStyle(ButtonStyle.Primary)
        );
    }

    mainButtons.push(
        new ButtonBuilder()
            .setCustomId("admin_back")
            .setLabel("🏠 الرئيسية")
            .setStyle(ButtonStyle.Secondary)
    );

    const components = chunkButtons(mainButtons, 4);

    if (perms.canConfigureRoles || perms.canFullReset || perms.isEnvWhitelisted) {
        const ownerRow = new ActionRowBuilder();
        if (perms.canConfigureRoles) {
            ownerRow.addComponents(
                new ButtonBuilder()
                    .setCustomId("admin_perms_config")
                    .setLabel("الصلاحيات والرتب ومنع النفس")
                    .setEmoji("🔐")
                    .setStyle(ButtonStyle.Primary)
            );
        }
        if (perms.isEnvWhitelisted) {
            ownerRow.addComponents(
                new ButtonBuilder()
                    .setCustomId("admin_bot_status")
                    .setLabel("حالة البوت")
                    .setEmoji("🟢")
                    .setStyle(ButtonStyle.Secondary)
            );
        }
        if (perms.canFullReset) {
            ownerRow.addComponents(
                new ButtonBuilder()
                    .setCustomId("admin_bot_full_reset")
                    .setLabel("ريست البوت بالكامل")
                    .setEmoji("⚠️")
                    .setStyle(ButtonStyle.Danger)
            );
        }
        if (components.length < 5 && ownerRow.components.length) {
            components.push(ownerRow);
        }
    }

    return {
        content: null,
        embeds: [embed],
        components,
        files: []
    };
}

module.exports = {
    createAdminDashboard
};
