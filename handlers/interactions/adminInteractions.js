const {
    EmbedBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    RoleSelectMenuBuilder,
    MessageFlags
} = require("discord.js");

const LeaveSession = require("../../database/models/LeaveSession");
const TaskMember = require("../../database/models/TaskMember");
const TaskSelection = require("../../database/models/TaskSelection");
const WarningLog = require("../../database/models/WarningLog");
const FormState = require("../../database/models/FormState");
const AuditLog = require("../../database/models/AuditLog");
const MessageLog = require("../../database/models/MessageLog");
const RulesAcceptance = require("../../database/models/RulesAcceptance");
const BotConfig = require("../../database/models/BotConfig");

const { createAdminDashboard } = require("../../utils/adminPanel");
const {
    RANK_LABELS,
    getUserPermissions,
    getBotConfig,
    invalidateBotConfigCache
} = require("../../utils/permissions");

const pendingRankTargets = new Map();
const {
    sendDirectMessageWithFallback,
    sendChannelMessage,
    logSentMessage
} = require("../../utils/messaging");
const {
    RADIO_PANEL_KEY,
    RADIO_INFO_KEY,
    buildRadioControlPanel
} = require("../../utils/radioPanel");
const { sendBotLog, getLogChannel } = require("../../utils/logChannel");
const { getWarnRoleIds, refreshTaskForm } = require("../../utils/taskForm");
const {
    getMemberDisplayName,
    resolveDisplayName
} = require("../../utils/names");

async function buildAllChannelsSelectRows(guild, baseCustomId, placeholder) {
    const fetched = await guild.channels.fetch().catch(() => guild.channels.cache);
    const channels = [...fetched.values()]
        .filter((c) => c && c.isTextBased() && !c.isThread())
        .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0));

    const rows = [];
    const PAGE = 25;
    const limited = channels.slice(0, 100);

    for (let i = 0; i < limited.length; i += PAGE) {
        const chunk = limited.slice(i, i + PAGE);
        const idx = Math.floor(i / PAGE);
        const select = new StringSelectMenuBuilder()
            .setCustomId(idx === 0 ? baseCustomId : `${baseCustomId}_${idx}`)
            .setPlaceholder(
                limited.length > PAGE
                    ? `${placeholder} (${i + 1}-${i + chunk.length})`
                    : placeholder
            )
            .addOptions(
                chunk.map((c) =>
                    new StringSelectMenuOptionBuilder()
                        .setLabel(`#${c.name}`.slice(0, 100))
                        .setValue(c.id)
                        .setDescription(
                            c.parent?.name
                                ? `القسم: ${c.parent.name}`.slice(0, 100)
                                : "روم نصي"
                        )
                )
            );
        rows.push(new ActionRowBuilder().addComponents(select));
    }

    return { rows, totalCount: channels.length };
}

function buildAdminRulesView(records, total, page, guild) {
    const PAGE_SIZE = 15;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));

    const embed = new EmbedBuilder()
        .setColor(0x4B0082)
        .setTitle("📄 موافقات قوانين العصابة")
        .setDescription(
            records.length
                ? `إجمالي الموافقين: **${total}**\n\n` +
                  records
                      .map((r) => {
                          const ts = Math.floor(new Date(r.acceptedAt || r.createdAt).getTime() / 1000);
                          return `✅ **${resolveDisplayName(r.username, guild, r.userId)}** (<@${r.userId}>) — <t:${ts}:R>`;
                      })
                      .join("\n")
                : "لا توجد موافقات مسجلة حاليًا."
        )
        .setFooter({ text: `صفحة ${safePage + 1} من ${totalPages} • Elfaklhany Gang` })
        .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`admin_rules_page_${safePage - 1}`)
            .setLabel("السابق")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(safePage === 0),

        new ButtonBuilder()
            .setCustomId(`admin_rules_page_${safePage + 1}`)
            .setLabel("التالي")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(safePage >= totalPages - 1),

        new ButtonBuilder()
            .setCustomId("admin_back")
            .setLabel("الرئيسية")
            .setStyle(ButtonStyle.Primary)
    );

    return { embeds: [embed], components: [row] };
}

async function buildPermissionsConfigView() {
    const config = await getBotConfig();
    const fmtRoles = (arr) => (arr?.length ? arr.map((r) => `<@&${r}>`).join("، ") : "لا يوجد");
    const fmtUsers = (arr) => (arr?.length ? arr.map((u) => `<@${u}>`).join("، ") : "لا يوجد");
    const fmtRanks = (arr) =>
        arr?.length
            ? arr
                  .slice(0, 20)
                  .map((x) => `• <@${x.userId}> ➔ ${RANK_LABELS[x.rank] || x.rank}`)
                  .join("\n")
            : "لا يوجد أشخاص معينين يدويًا";

    const embed = new EmbedBuilder()
        .setColor(0x4B0082)
        .setTitle("🔐 الصلاحيات والرتب ومنع تعديل النفس")
        .setDescription("هذه اللوحة متاحة لأعضاء **الوايت ليست / Owner** فقط.")
        .addFields(
            {
                name: "👑 رتب الأشخاص المحددة بالـ ID",
                value: fmtRanks(config.userRanks),
                inline: false
            },
            {
                name: "⚠️ رولات المشرف العام / الورنات",
                value: fmtRoles(config.warnManagerRoles),
                inline: false
            },
            {
                name: "🏖️ رولات مسئول الإجازات",
                value: fmtRoles(config.leaveManagerRoles),
                inline: false
            },
            {
                name: "💰 رولات مسئول استلام الفلوس",
                value: fmtRoles(config.moneyCollectorRoles),
                inline: false
            },
            {
                name: "🚫 ممنوعين من تعديل رولات أنفسهم",
                value: fmtUsers(config.noSelfRoleUserIds),
                inline: false
            }
        )
        .setFooter({ text: "Elfaklhany Gang" })
        .setTimestamp();

    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("admin_perm_assign_rank")
            .setLabel("تعيين رتبة لشخص (ID)")
            .setEmoji("👑")
            .setStyle(ButtonStyle.Success),

        new ButtonBuilder()
            .setCustomId("admin_perm_remove_rank")
            .setLabel("إزالة رتبة شخص")
            .setEmoji("➖")
            .setStyle(ButtonStyle.Danger),

        new ButtonBuilder()
            .setCustomId("admin_perm_set_warn")
            .setLabel("تحديد رول الورنات")
            .setEmoji("⚠️")
            .setStyle(ButtonStyle.Primary),

        new ButtonBuilder()
            .setCustomId("admin_perm_set_leave")
            .setLabel("تحديد رول الإجازات")
            .setEmoji("🏖️")
            .setStyle(ButtonStyle.Primary)
    );

    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("admin_perm_set_money")
            .setLabel("تحديد رول الفلوس")
            .setEmoji("💰")
            .setStyle(ButtonStyle.Primary),

        new ButtonBuilder()
            .setCustomId("admin_perm_add_noself")
            .setLabel("منع رول النفس (ID)")
            .setEmoji("🚫")
            .setStyle(ButtonStyle.Danger),

        new ButtonBuilder()
            .setCustomId("admin_perm_remove_noself")
            .setLabel("فك منع النفس")
            .setEmoji("✅")
            .setStyle(ButtonStyle.Secondary),

        new ButtonBuilder()
            .setCustomId("admin_back")
            .setLabel("🏠 الرئيسية")
            .setStyle(ButtonStyle.Secondary)
    );

    return { content: null, embeds: [embed], components: [row1, row2] };
}

function buildMemberRoleEditorView(guild, targetMember) {
    const botHighest = guild.members.me?.roles?.highest?.position ?? 0;
    const currentRoles = [...targetMember.roles.cache.values()]
        .filter((r) => r.id !== guild.id && !r.managed)
        .sort((a, b) => b.position - a.position);

    const removableRoles = currentRoles.filter((r) => r.position < botHighest).slice(0, 25);

    const embed = new EmbedBuilder()
        .setColor(0x4B0082)
        .setTitle(`🎖️ إدارة رولات: ${getMemberDisplayName(targetMember)}`)
        .setDescription(
            `👤 **العضو:** <@${targetMember.id}>\n` +
            `🎭 **الرولات الحالية (${currentRoles.length}):**\n` +
            (currentRoles.length ? currentRoles.map((r) => `<@&${r.id}>`).join(" ") : "لا يوجد رولات")
        )
        .setFooter({ text: "Elfaklhany Gang" })
        .setTimestamp();

    const components = [];

    const addSelect = new RoleSelectMenuBuilder()
        .setCustomId(`admin_roles_add_${targetMember.id}`)
        .setPlaceholder("➕ اختر رول أو أكثر لإضافتها للعضو")
        .setMinValues(1)
        .setMaxValues(25);
    components.push(new ActionRowBuilder().addComponents(addSelect));

    if (removableRoles.length) {
        const removeSelect = new StringSelectMenuBuilder()
            .setCustomId(`admin_roles_remove_${targetMember.id}`)
            .setPlaceholder("➖ اختر رول أو أكثر لإزالتها من العضو")
            .setMinValues(1)
            .setMaxValues(removableRoles.length)
            .addOptions(
                removableRoles.map((r) =>
                    new StringSelectMenuOptionBuilder()
                        .setLabel(r.name.slice(0, 100))
                        .setValue(r.id)
                )
            );
        components.push(new ActionRowBuilder().addComponents(removeSelect));
    }

    components.push(
        new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("admin_roles_manage")
                .setLabel("اختيار عضو آخر")
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId("admin_back")
                .setLabel("الرئيسية")
                .setStyle(ButtonStyle.Primary)
        )
    );

    return { embeds: [embed], components };
}

async function handleAdminInteraction(interaction) {
    const id = interaction.customId;

    if (!id.startsWith("admin_")) {
        return false;
    }

    const perms = await getUserPermissions(interaction);
    if (!perms.canOpenAdmin) {
        await interaction.reply({
            content: "❌ ليس لديك صلاحية استخدام لوحة الإدارة.",
            flags: MessageFlags.Ephemeral
        });
        return true;
    }

    // فتح لوحة الأدمن كرسالة مخفية من اللوحة المثبتة في الروم
    if (interaction.isButton() && id === "admin_open_ephemeral") {
        await interaction.reply({
            ...createAdminDashboard(perms),
            flags: MessageFlags.Ephemeral
        });
        return true;
    }

    // الرجوع للرئيسية
    if (interaction.isButton() && id === "admin_back") {
        await interaction.update(createAdminDashboard(perms));
        return true;
    }

    // -------------------------------------------------
    // إرسال رسالة بالبوت (مع عنوان وصورة ومنشن حقيقي)
    // -------------------------------------------------
    if (interaction.isButton() && id === "admin_send") {
        if (!perms.canSendMessages) {
            await interaction.reply({
                content: "❌ ليس لديك صلاحية إرسال رسائل بالبوت.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const embed = new EmbedBuilder()
            .setColor(0x4B0082)
            .setTitle("📨 إرسال رسالة بواسطة البوت")
            .setDescription(
                "اختر نوع الإرسال (يدعم إضافة **عنوان** و**صورة** و**`@everyone` / `@here`**):"
            )
            .setFooter({ text: "Elfaklhany Gang" });

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("admin_send_dm")
                .setLabel("رسالة خاصة (DM)")
                .setEmoji("📨")
                .setStyle(ButtonStyle.Primary),

            new ButtonBuilder()
                .setCustomId("admin_send_channel")
                .setLabel("إرسال في روم")
                .setEmoji("💬")
                .setStyle(ButtonStyle.Success),

            new ButtonBuilder()
                .setCustomId("admin_back")
                .setLabel("الرئيسية")
                .setEmoji("🏠")
                .setStyle(ButtonStyle.Secondary)
        );

        await interaction.update({ embeds: [embed], components: [row] });
        return true;
    }

    if (interaction.isButton() && id === "admin_send_dm") {
        if (!perms.canSendMessages) return true;

        const modal = new ModalBuilder()
            .setCustomId("admin_send_dm_id_modal")
            .setTitle("📨 إرسال رسالة خاصة بالـ User ID");

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("user_id")
                    .setLabel("User ID العضو")
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder("مثال: 123456789012345678")
                    .setRequired(true)
                    .setMaxLength(30)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("dm_title")
                    .setLabel("عنوان الرسالة (اختياري)")
                    .setStyle(TextInputStyle.Short)
                    .setRequired(false)
                    .setMaxLength(200)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("dm_content")
                    .setLabel("نص الرسالة")
                    .setStyle(TextInputStyle.Paragraph)
                    .setRequired(true)
                    .setMaxLength(2000)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("dm_image_url")
                    .setLabel("رابط صورة مباشر (اختياري)")
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder("https://...")
                    .setRequired(false)
                    .setMaxLength(500)
            )
        );

        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id === "admin_send_dm_id_modal") {
        if (!perms.canSendMessages) return true;
        const rawId = interaction.fields.getTextInputValue("user_id").trim();
        const match = rawId.match(/\d{17,20}/);
        const targetId = match ? match[0] : null;
        const title = interaction.fields.getTextInputValue("dm_title")?.trim() || null;
        const content = interaction.fields.getTextInputValue("dm_content").trim();
        const imageUrl = interaction.fields.getTextInputValue("dm_image_url")?.trim() || null;

        if (!targetId) {
            await interaction.reply({
                content: "❌ User ID غير صحيح.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const res = await sendDirectMessageWithFallback(
            interaction.client,
            targetId,
            content,
            { title, imageUrl }
        );

        if (!res.delivered) {
            await interaction.editReply("❌ تعذر إرسال الرسالة — الخاص مقفول ولا يوجد روم احتياطي.");
            return true;
        }

        const user = await interaction.client.users.fetch(targetId).catch(() => null);
        await logSentMessage({
            senderId: interaction.user.id,
            senderUsername: interaction.user.username,
            targetType: "dm",
            targetId,
            targetLabel: user?.username || targetId,
            content
        });

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x2ECC71)
                    .setTitle("✅ تم إرسال الرسالة الخاصة")
                    .setDescription(`تم إرسال الرسالة إلى <@${targetId}>${res.viaFallback ? " (عبر الروم الاحتياطي)" : ""}.`)
            ],
            components: [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_send")
                        .setLabel("⬅️ رجوع")
                        .setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder()
                        .setCustomId("admin_back")
                        .setLabel("🏠 الرئيسية")
                        .setStyle(ButtonStyle.Primary)
                )
            ]
        });
        return true;
    }

    if (interaction.isButton() && id === "admin_send_channel") {
        if (!perms.canSendMessages) return true;
        await interaction.deferUpdate();

        const { rows, totalCount } = await buildAllChannelsSelectRows(
            interaction.guild,
            "admin_send_channel_select",
            "اختر الروم للإرسال (كل رومات السيرفر)"
        );

        const backRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("admin_send")
                .setLabel("⬅️ رجوع")
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId("admin_back")
                .setLabel("🏠 الرئيسية")
                .setStyle(ButtonStyle.Primary)
        );

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x4B0082)
                    .setTitle("💬 إرسال رسالة في روم")
                    .setDescription(`تم عرض **${Math.min(100, totalCount)}** روم من أصل **${totalCount}** روم في السيرفر. اختر الروم المطلوب:`)
            ],
            components: [...rows, backRow]
        });
        return true;
    }

    if (interaction.isStringSelectMenu() && id.startsWith("admin_send_channel_select")) {
        if (!perms.canSendMessages) return true;
        const channelId = interaction.values[0];
        const modal = new ModalBuilder()
            .setCustomId(`admin_send_channel_modal_${channelId}`)
            .setTitle("💬 إرسال رسالة في روم");

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("channel_title")
                    .setLabel("عنوان الرسالة (اختياري)")
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder("⚠️ تنويه هام")
                    .setRequired(false)
                    .setMaxLength(200)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("channel_content")
                    .setLabel("نص الرسالة (اكتب @everyone أو @here لو عايز منشن)")
                    .setStyle(TextInputStyle.Paragraph)
                    .setRequired(true)
                    .setMaxLength(2000)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("channel_image_url")
                    .setLabel("رابط صورة مباشر (اختياري)")
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder("https://...")
                    .setRequired(false)
                    .setMaxLength(500)
            )
        );

        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id.startsWith("admin_send_channel_modal_")) {
        if (!perms.canSendMessages) return true;
        const channelId = id.replace("admin_send_channel_modal_", "");
        const title = interaction.fields.getTextInputValue("channel_title")?.trim() || null;
        const content = interaction.fields.getTextInputValue("channel_content").trim();
        const imageUrl = interaction.fields.getTextInputValue("channel_image_url")?.trim() || null;

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
        if (!channel || !channel.isTextBased()) {
            await interaction.editReply("❌ الروم غير صالح.");
            return true;
        }

        await sendChannelMessage(channel, content, { title, imageUrl });
        await logSentMessage({
            senderId: interaction.user.id,
            senderUsername: interaction.user.username,
            targetType: "channel",
            targetId: channel.id,
            targetLabel: channel.name,
            content
        });

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x2ECC71)
                    .setTitle("✅ تم إرسال الرسالة")
                    .setDescription(`تم إرسال الرسالة بنجاح في <#${channel.id}>.`)
            ],
            components: [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_send_channel")
                        .setLabel("⬅️ رجوع لاختيار روم")
                        .setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder()
                        .setCustomId("admin_back")
                        .setLabel("🏠 الرئيسية")
                        .setStyle(ButtonStyle.Primary)
                )
            ]
        });
        return true;
    }

    // -------------------------------------------------
    // إدارة رولات الأعضاء (مع منع تعديل رولات النفس لمن تم منعه)
    // -------------------------------------------------
    if (interaction.isButton() && id === "admin_roles_manage") {
        if (!perms.canManageMemberRoles) {
            await interaction.reply({
                content: "❌ ليس لديك صلاحية إدارة رولات الأعضاء.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const modal = new ModalBuilder()
            .setCustomId("admin_roles_user_id_modal")
            .setTitle("🎖️ إدارة رولات عضو بالـ User ID");

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("user_id")
                    .setLabel("أدخل User ID العضو")
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder("مثال: 123456789012345678")
                    .setRequired(true)
                    .setMaxLength(30)
            )
        );

        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id === "admin_roles_user_id_modal") {
        if (!perms.canManageMemberRoles) return true;
        const rawId = interaction.fields.getTextInputValue("user_id").trim();
        const match = rawId.match(/\d{17,20}/);
        const targetId = match ? match[0] : null;

        if (!targetId) {
            await interaction.reply({
                content: "❌ User ID غير صحيح.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        if (perms.isSelfRoleBlocked && targetId === interaction.user.id) {
            await interaction.reply({
                content:
                    "❌ غير مسموح لك بإضافة أو إزالة رولات لنفسك. يمكنك تعديل رولات الأعضاء الآخرين فقط.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const targetMember =
            interaction.guild.members.cache.get(targetId) ||
            (await interaction.guild.members.fetch(targetId).catch(() => null));

        if (!targetMember) {
            await interaction.reply({
                content: "❌ لم يتم العثور على هذا العضو في السيرفر.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const view = buildMemberRoleEditorView(interaction.guild, targetMember);
        await interaction.update(view).catch(async () => {
            await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
        });
        return true;
    }

    if (interaction.isRoleSelectMenu() && id.startsWith("admin_roles_add_")) {
        if (!perms.canManageMemberRoles) return true;
        const targetId = id.replace("admin_roles_add_", "");

        if (perms.isSelfRoleBlocked && targetId === interaction.user.id) {
            await interaction.reply({
                content: "❌ غير مسموح لك بإضافة رولات لنفسك.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const targetMember =
            interaction.guild.members.cache.get(targetId) ||
            (await interaction.guild.members.fetch(targetId).catch(() => null));

        if (!targetMember) return true;

        const botHighest = interaction.guild.members.me?.roles?.highest?.position ?? 0;
        const addedNames = [];

        for (const roleId of interaction.values) {
            const role = interaction.guild.roles.cache.get(roleId);
            if (!role || role.managed || role.id === interaction.guild.id) continue;
            if (role.position >= botHighest) continue;
            if (!targetMember.roles.cache.has(roleId)) {
                await targetMember.roles.add(roleId).catch(() => null);
                addedNames.push(role.name);
            }
        }

        sendBotLog(interaction.client, {
            title: "➕ إضافة رولات لعضو",
            description:
                `أضاف <@${interaction.user.id}> رولات لـ <@${targetId}>: ` +
                (addedNames.length ? addedNames.join("، ") : "لا يوجد تغيير")
        }).catch(() => null);

        await interaction.update(buildMemberRoleEditorView(interaction.guild, targetMember));
        return true;
    }

    if (interaction.isStringSelectMenu() && id.startsWith("admin_roles_remove_")) {
        if (!perms.canManageMemberRoles) return true;
        const targetId = id.replace("admin_roles_remove_", "");

        if (perms.isSelfRoleBlocked && targetId === interaction.user.id) {
            await interaction.reply({
                content: "❌ غير مسموح لك بإزالة رولات من نفسك.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const targetMember =
            interaction.guild.members.cache.get(targetId) ||
            (await interaction.guild.members.fetch(targetId).catch(() => null));

        if (!targetMember) return true;

        const removedNames = [];
        for (const roleId of interaction.values) {
            const role = interaction.guild.roles.cache.get(roleId);
            if (targetMember.roles.cache.has(roleId)) {
                await targetMember.roles.remove(roleId).catch(() => null);
                removedNames.push(role?.name || roleId);
            }
        }

        sendBotLog(interaction.client, {
            title: "➖ إزالة رولات من عضو",
            description:
                `أزال <@${interaction.user.id}> رولات من <@${targetId}>: ` +
                (removedNames.length ? removedNames.join("، ") : "لا يوجد تغيير")
        }).catch(() => null);

        await interaction.update(buildMemberRoleEditorView(interaction.guild, targetMember));
        return true;
    }

    // -------------------------------------------------
    // إعداد صلاحيات الرولات ومنع النفس (للوايت ليست فقط)
    // -------------------------------------------------
    if (interaction.isButton() && id === "admin_perms_config") {
        if (!perms.canConfigureRoles) {
            await interaction.reply({
                content: "❌ هذه اللوحة متاحة لأعضاء الوايت ليست (`.env`) فقط.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }
        await interaction.update(await buildPermissionsConfigView());
        return true;
    }

    // تعيين رتبة لشخص بالـ User ID (Owner / Co-Owner / مسئول إجازات / مشرف عام / كتابة فقط)
    if (interaction.isButton() && id === "admin_perm_assign_rank") {
        if (!perms.canConfigureRoles) return true;

        const modal = new ModalBuilder()
            .setCustomId("admin_perm_assign_rank_modal")
            .setTitle("👑 تعيين رتبة لشخص بالـ User ID");

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("user_id")
                    .setLabel("أدخل User ID واحد أو عدة IDs (مفصولة بمسافة أو فاصلة)")
                    .setStyle(TextInputStyle.Paragraph)
                    .setPlaceholder("مثال: 123456789012345678, 987654321098765432")
                    .setRequired(true)
                    .setMaxLength(1000)
            )
        );
        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id === "admin_perm_assign_rank_modal") {
        if (!perms.canConfigureRoles) return true;
        const rawId = interaction.fields.getTextInputValue("user_id").trim();
        const targetIds = [...new Set(rawId.match(/\d{17,20}/g) || [])];

        if (!targetIds.length) {
            await interaction.reply({
                content: "❌ لم يتم العثور على أي User ID صحيح.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const batchKey = `${interaction.user.id}_${Date.now()}`;
        pendingRankTargets.set(batchKey, targetIds);
        setTimeout(() => pendingRankTargets.delete(batchKey), 10 * 60 * 1000);

        const select = new StringSelectMenuBuilder()
            .setCustomId(`admin_perm_rank_select_${batchKey}`)
            .setPlaceholder("اختر الرتبة المطلوب منحها")
            .addOptions(
                new StringSelectMenuOptionBuilder()
                    .setLabel("Owner — كل الصلاحيات + ريست البوت")
                    .setValue("owner")
                    .setEmoji("👑"),
                new StringSelectMenuOptionBuilder()
                    .setLabel("Co-Owner — كل الصلاحيات ما عدا الريست")
                    .setValue("co_owner")
                    .setEmoji("🛡️"),
                new StringSelectMenuOptionBuilder()
                    .setLabel("مسئول الإجازات — إدارة الإجازات + الكتابة")
                    .setValue("leave_manager")
                    .setEmoji("🏖️"),
                new StringSelectMenuOptionBuilder()
                    .setLabel("مشرف عام — الورنات، الرولات، الفويسات، الكتابة")
                    .setValue("supervisor")
                    .setEmoji("⭐"),
                new StringSelectMenuOptionBuilder()
                    .setLabel("مسئول غسيل — إدارة غسيل الأموال وطلباته من الويب")
                    .setValue("laundry_manager")
                    .setEmoji("🧼"),
                new StringSelectMenuOptionBuilder()
                    .setLabel("كتابة فقط — الكتابة بالبوت والأدمن و /say")
                    .setValue("writer")
                    .setEmoji("✍️")
            );

        const payload = {
            content: null,
            embeds: [
                new EmbedBuilder()
                    .setColor(0x4B0082)
                    .setTitle("👑 اختيار رتبة")
                    .setDescription(`اختر الرتبة التي تريد منحها لـ (${targetIds.length}): ${targetIds.map((u) => `<@${u}>`).join("، ")}`)
            ],
            components: [
                new ActionRowBuilder().addComponents(select),
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_perms_config")
                        .setLabel("⬅️ رجوع")
                        .setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder()
                        .setCustomId("admin_back")
                        .setLabel("🏠 الرئيسية")
                        .setStyle(ButtonStyle.Primary)
                )
            ]
        };

        await interaction.update(payload).catch(async () => {
            await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
        });
        return true;
    }

    if (interaction.isStringSelectMenu() && id.startsWith("admin_perm_rank_select_")) {
        if (!perms.canConfigureRoles) return true;
        const keyOrId = id.replace("admin_perm_rank_select_", "");
        const targetIds = pendingRankTargets.get(keyOrId) || (/^\d{17,20}$/.test(keyOrId) ? [keyOrId] : []);
        pendingRankTargets.delete(keyOrId);

        if (!targetIds.length) {
            await interaction.reply({
                content: "❌ انتهت صلاحية الجلسة، حاول مرة أخرى.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const rank = interaction.values[0];

        await BotConfig.findOneAndUpdate(
            { key: "main" },
            { $pull: { userRanks: { userId: { $in: targetIds } } } },
            { upsert: true }
        );
        await BotConfig.findOneAndUpdate(
            { key: "main" },
            { $push: { userRanks: { $each: targetIds.map((userId) => ({ userId, rank })) } } },
            { upsert: true }
        );
        invalidateBotConfigCache();

        sendBotLog(interaction.client, {
            title: "👑 تعيين رتبة في البوت",
            description: `عيّن <@${interaction.user.id}> رتبة **${RANK_LABELS[rank] || rank}** لـ: ${targetIds.map((u) => `<@${u}>`).join("، ")}.`
        }).catch(() => null);

        await interaction.update(await buildPermissionsConfigView());
        return true;
    }

    if (interaction.isButton() && id === "admin_perm_remove_rank") {
        if (!perms.canConfigureRoles) return true;
        const config = await getBotConfig();
        const ranks = config.userRanks || [];
        if (!ranks.length) {
            await interaction.update({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xF39C12)
                        .setTitle("⚠️ لا توجد رتب معينة")
                        .setDescription("لا يوجد أشخاص معينين برتب يدوية حاليًا.")
                ],
                components: [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId("admin_perms_config")
                            .setLabel("⬅️ رجوع")
                            .setStyle(ButtonStyle.Secondary)
                    )
                ]
            });
            return true;
        }

        const select = new StringSelectMenuBuilder()
            .setCustomId("admin_perm_remove_rank_select")
            .setPlaceholder("اختر الأشخاص لإزالة رتبهم")
            .setMinValues(1)
            .setMaxValues(Math.min(25, ranks.length))
            .addOptions(
                ranks.slice(0, 25).map((r) =>
                    new StringSelectMenuOptionBuilder()
                        .setLabel(resolveDisplayName(null, interaction.guild, r.userId).slice(0, 100))
                        .setValue(r.userId)
                        .setDescription((RANK_LABELS[r.rank] || r.rank).slice(0, 100))
                )
            );

        await interaction.update({
            content: "➖ اختر الأشخاص اللي عايز تشيل رتبهم اليدوية:",
            embeds: [],
            components: [
                new ActionRowBuilder().addComponents(select),
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_perms_config")
                        .setLabel("⬅️ رجوع")
                        .setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder()
                        .setCustomId("admin_back")
                        .setLabel("🏠 الرئيسية")
                        .setStyle(ButtonStyle.Primary)
                )
            ]
        });
        return true;
    }

    if (interaction.isStringSelectMenu() && id === "admin_perm_remove_rank_select") {
        if (!perms.canConfigureRoles) return true;

        await BotConfig.findOneAndUpdate(
            { key: "main" },
            { $pull: { userRanks: { userId: { $in: interaction.values } } } },
            { upsert: true }
        );
        invalidateBotConfigCache();

        sendBotLog(interaction.client, {
            title: "➖ إزالة رتب من البوت",
            description: `أزال <@${interaction.user.id}> الرتبة اليدوية عن: ${interaction.values.map((u) => `<@${u}>`).join("، ")}`
        }).catch(() => null);

        await interaction.update(await buildPermissionsConfigView());
        return true;
    }

    if (
        interaction.isButton() &&
        (id === "admin_perm_set_warn" ||
            id === "admin_perm_set_leave" ||
            id === "admin_perm_set_money")
    ) {
        if (!perms.canConfigureRoles) return true;

        const select = new RoleSelectMenuBuilder()
            .setCustomId(`${id}_select`)
            .setPlaceholder("اختر رول أو أكثر")
            .setMinValues(1)
            .setMaxValues(25);

        await interaction.update({
            content: "🎭 اختر الرولات المطلوبة:",
            embeds: [],
            components: [
                new ActionRowBuilder().addComponents(select),
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_perms_config")
                        .setLabel("⬅️ رجوع")
                        .setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder()
                        .setCustomId("admin_back")
                        .setLabel("🏠 الرئيسية")
                        .setStyle(ButtonStyle.Primary)
                )
            ]
        });
        return true;
    }

    if (
        interaction.isRoleSelectMenu() &&
        (id === "admin_perm_set_warn_select" ||
            id === "admin_perm_set_leave_select" ||
            id === "admin_perm_set_money_select")
    ) {
        if (!perms.canConfigureRoles) return true;

        const fieldMap = {
            admin_perm_set_warn_select: "warnManagerRoles",
            admin_perm_set_leave_select: "leaveManagerRoles",
            admin_perm_set_money_select: "moneyCollectorRoles"
        };

        await BotConfig.findOneAndUpdate(
            { key: "main" },
            { $set: { [fieldMap[id]]: interaction.values } },
            { upsert: true }
        );
        invalidateBotConfigCache();

        sendBotLog(interaction.client, {
            title: "🔐 تحديث صلاحيات الرولات",
            description: `حدّث <@${interaction.user.id}> (${fieldMap[id]}): ${interaction.values.map((r) => `<@&${r}>`).join("، ")}`
        }).catch(() => null);

        await interaction.update(await buildPermissionsConfigView());
        return true;
    }

    if (interaction.isButton() && id === "admin_perm_add_noself") {
        if (!perms.canConfigureRoles) return true;

        const modal = new ModalBuilder()
            .setCustomId("admin_perm_add_noself_modal")
            .setTitle("🚫 منع شخص من تعديل رولات نفسه");

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("user_ids")
                    .setLabel("أدخل User ID الشخص (أو عدة آيديهات)")
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder("مثال: 123456789012345678")
                    .setRequired(true)
                    .setMaxLength(300)
            )
        );

        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id === "admin_perm_add_noself_modal") {
        if (!perms.canConfigureRoles) return true;

        const raw = interaction.fields.getTextInputValue("user_ids");
        const ids = [...new Set(raw.match(/\d{17,20}/g) || [])];

        if (!ids.length) {
            await interaction.reply({
                content: "❌ لم يتم العثور على أي User ID صحيح.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        await BotConfig.findOneAndUpdate(
            { key: "main" },
            { $addToSet: { noSelfRoleUserIds: { $each: ids } } },
            { upsert: true }
        );
        invalidateBotConfigCache();

        sendBotLog(interaction.client, {
            title: "🚫 إضافة لقائمة منع تعديل النفس",
            description: `أضاف <@${interaction.user.id}>: ${ids.map((u) => `<@${u}>`).join("، ")}`
        }).catch(() => null);

        await interaction.update(await buildPermissionsConfigView()).catch(async () => {
            await interaction.reply({
                ...(await buildPermissionsConfigView()),
                flags: MessageFlags.Ephemeral
            });
        });
        return true;
    }

    if (interaction.isButton() && id === "admin_perm_remove_noself") {
        if (!perms.canConfigureRoles) return true;

        const config = await getBotConfig();
        const blockedIds = config.noSelfRoleUserIds || [];
        if (!blockedIds.length) {
            await interaction.reply({
                content: "⚠️ قائمة منع تعديل النفس فاضية حاليًا.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const select = new StringSelectMenuBuilder()
            .setCustomId("admin_perm_remove_noself_select")
            .setPlaceholder("اختر الأشخاص لإزالتهم من القائمة")
            .setMinValues(1)
            .setMaxValues(Math.min(25, blockedIds.length))
            .addOptions(
                blockedIds.slice(0, 25).map((uid) =>
                    new StringSelectMenuOptionBuilder()
                        .setLabel(resolveDisplayName(null, interaction.guild, uid).slice(0, 100))
                        .setValue(uid)
                        .setDescription(`ID: ${uid}`)
                )
            );

        await interaction.update({
            content: "➖ اختر الأشخاص اللي عايز تشيلهم من قائمة منع تعديل النفس:",
            embeds: [],
            components: [
                new ActionRowBuilder().addComponents(select),
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_perms_config")
                        .setLabel("⬅️ رجوع")
                        .setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder()
                        .setCustomId("admin_back")
                        .setLabel("🏠 الرئيسية")
                        .setStyle(ButtonStyle.Primary)
                )
            ]
        });
        return true;
    }

    if (interaction.isStringSelectMenu() && id === "admin_perm_remove_noself_select") {
        if (!perms.canConfigureRoles) return true;

        await BotConfig.findOneAndUpdate(
            { key: "main" },
            { $pull: { noSelfRoleUserIds: { $in: interaction.values } } },
            { upsert: true }
        );
        invalidateBotConfigCache();

        sendBotLog(interaction.client, {
            title: "✅ إزالة من قائمة منع تعديل النفس",
            description: `أزال <@${interaction.user.id}>: ${interaction.values.map((u) => `<@${u}>`).join("، ")}`
        }).catch(() => null);

        await interaction.update(await buildPermissionsConfigView());
        return true;
    }

    if (interaction.isButton() && id === "admin_perm_clear_noself") {
        if (!perms.canConfigureRoles) return true;

        await BotConfig.findOneAndUpdate(
            { key: "main" },
            { $set: { noSelfRoleUserIds: [] } },
            { upsert: true }
        );
        invalidateBotConfigCache();

        await interaction.update(await buildPermissionsConfigView());
        return true;
    }

    // -------------------------------------------------
    // موافقات القوانين
    // -------------------------------------------------
    if (
        interaction.isButton() &&
        (id === "admin_rules" || id.startsWith("admin_rules_page_"))
    ) {
        if (!perms.canManageWarns && !perms.canManageLeaves) return true;

        const page = id.startsWith("admin_rules_page_")
            ? Number(id.replace("admin_rules_page_", "")) || 0
            : 0;

        const PAGE_SIZE = 15;
        const [total, records] = await Promise.all([
            RulesAcceptance.countDocuments({}),
            RulesAcceptance.find({})
                .sort({ acceptedAt: -1 })
                .skip(page * PAGE_SIZE)
                .limit(PAGE_SIZE)
                .lean()
        ]);

        await interaction.update(buildAdminRulesView(records, total, page, interaction.guild));
        return true;
    }

    // -------------------------------------------------
    // تصفية رسائل أي روم (تحديد رسائل معينة اسكرول أو مسح الكل - للوايت ليست فقط)
    // -------------------------------------------------
    if (interaction.isButton() && id === "admin_purge_any_channel") {
        if (!perms.canDeleteOrReset) {
            await interaction.reply({
                content: "❌ تصفية رسائل الرومات متاحة للوايت ليست فقط.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        await interaction.deferUpdate();

        const { rows, totalCount } = await buildAllChannelsSelectRows(
            interaction.guild,
            "admin_purge_channel_select",
            "اختر الروم اللي عايز تصفي رسايله (كل الرومات)"
        );

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0xE74C3C)
                    .setTitle("🗑️ تصفية رسائل روم")
                    .setDescription(
                        `تم عرض **${Math.min(100, totalCount)}** روم من أصل **${totalCount}** روم في السيرفر.\nاختر الروم الذي تريد مسح رسائل معينة منه أو مسح كل رسائله:`
                    )
            ],
            components: [
                ...rows,
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_back")
                        .setLabel("🏠 الرئيسية")
                        .setStyle(ButtonStyle.Secondary)
                )
            ]
        });
        return true;
    }

    if (interaction.isStringSelectMenu() && id.startsWith("admin_purge_channel_select")) {
        if (!perms.canDeleteOrReset) return true;

        const channelId = interaction.values[0];
        const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
        if (!channel || !channel.isTextBased()) {
            await interaction.reply({
                content: "❌ الروم غير صالح.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const fetched = await channel.messages.fetch({ limit: 25 }).catch(() => null);
        const msgs = fetched ? [...fetched.values()] : [];

        const components = [];
        if (msgs.length) {
            const options = msgs.map((m) => {
                const preview =
                    m.content ||
                    m.embeds?.[0]?.title ||
                    m.embeds?.[0]?.description ||
                    (m.attachments?.size ? "📎 مرفق/صورة" : "رسالة");
                return new StringSelectMenuOptionBuilder()
                    .setLabel(`${m.author?.username || "عضو"}: ${preview.replace(/\n/g, " ")}`.slice(0, 100))
                    .setValue(m.id)
                    .setDescription(`ID: ${m.id}`);
            });

            components.push(
                new ActionRowBuilder().addComponents(
                    new StringSelectMenuBuilder()
                        .setCustomId(`admin_purge_msg_select_${channelId}`)
                        .setPlaceholder("حدد الرسائل اللي عايز تمسحها (اسكرول)")
                        .setMinValues(1)
                        .setMaxValues(options.length)
                        .addOptions(options)
                )
            );
        }

        const btnRow = new ActionRowBuilder();
        if (msgs.length) {
            btnRow.addComponents(
                new ButtonBuilder()
                    .setCustomId(`admin_purge_all_${channelId}`)
                    .setLabel("مسح كل اللي في الروم")
                    .setEmoji("🗑️")
                    .setStyle(ButtonStyle.Danger)
            );
        }
        btnRow.addComponents(
            new ButtonBuilder()
                .setCustomId("admin_purge_any_channel")
                .setLabel("اختيار روم آخر")
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId("admin_back")
                .setLabel("الرئيسية")
                .setStyle(ButtonStyle.Primary)
        );
        components.push(btnRow);

        await interaction.update({
            embeds: [
                new EmbedBuilder()
                    .setColor(0xE74C3C)
                    .setTitle(`🗑️ تصفية رسائل: #${channel.name}`)
                    .setDescription(
                        msgs.length
                            ? `تم جلب آخر **${msgs.length}** رسالة. حدد الرسائل المطلوب مسحها من القائمة أو اضغط **مسح كل اللي في الروم**.`
                            : "هذا الروم فارغ تمامًا."
                    )
            ],
            components
        });
        return true;
    }

    if (interaction.isStringSelectMenu() && id.startsWith("admin_purge_msg_select_")) {
        if (!perms.canDeleteOrReset) return true;
        const channelId = id.replace("admin_purge_msg_select_", "");
        await interaction.deferUpdate();

        const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
        let deletedCount = 0;
        if (channel && channel.isTextBased()) {
            for (const msgId of interaction.values) {
                const msg = await channel.messages.fetch(msgId).catch(() => null);
                if (msg) {
                    await msg.delete().catch(() => null);
                    deletedCount++;
                }
            }
        }

        sendBotLog(interaction.client, {
            title: "🗑️ تصفية رسائل محددة",
            description: `مسح <@${interaction.user.id}> عدد **${deletedCount}** رسالة محددة من <#${channelId}>.`
        }).catch(() => null);

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x2ECC71)
                    .setTitle("✅ تم مسح الرسائل المحددة")
                    .setDescription(`تم مسح **${deletedCount}** رسالة من <#${channelId}> بنجاح.`)
            ],
            components: [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_purge_any_channel")
                        .setLabel("تصفية روم آخر")
                        .setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder()
                        .setCustomId("admin_back")
                        .setLabel("الرئيسية")
                        .setStyle(ButtonStyle.Primary)
                )
            ]
        });
        return true;
    }

    if (interaction.isButton() && id.startsWith("admin_purge_all_")) {
        if (!perms.canDeleteOrReset) return true;
        const channelId = id.replace("admin_purge_all_", "");
        await interaction.deferUpdate();

        const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
        let deletedCount = 0;

        if (channel && channel.isTextBased()) {
            let lastId = null;
            while (true) {
                const fetched = await channel.messages
                    .fetch({ limit: 100, ...(lastId ? { before: lastId } : {}) })
                    .catch(() => null);
                if (!fetched || fetched.size === 0) break;

                const recent = fetched.filter(
                    (m) => Date.now() - m.createdTimestamp < 14 * 24 * 60 * 60 * 1000
                );
                const old = fetched.filter(
                    (m) => Date.now() - m.createdTimestamp >= 14 * 24 * 60 * 60 * 1000
                );

                if (recent.size > 0) {
                    const bulk = await channel.bulkDelete(recent, true).catch(() => null);
                    deletedCount += bulk ? bulk.size : 0;
                }
                for (const m of old.values()) {
                    await m.delete().catch(() => null);
                    deletedCount++;
                }

                if (fetched.size < 100) break;
                lastId = fetched.last()?.id;
                if (!lastId) break;
            }
        }

        sendBotLog(interaction.client, {
            color: 0xE74C3C,
            title: "🗑️ مسح كل رسائل روم",
            description: `مسح <@${interaction.user.id}> عدد **${deletedCount}** رسالة من <#${channelId}>.`
        }).catch(() => null);

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x2ECC71)
                    .setTitle("✅ تم مسح الروم بالكامل")
                    .setDescription(`تم مسح **${deletedCount}** رسالة من <#${channelId}>.`)
            ],
            components: [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_back")
                        .setLabel("الرئيسية")
                        .setStyle(ButtonStyle.Primary)
                )
            ]
        });
        return true;
    }

    // -------------------------------------------------
    // تصفير لوحة الراديو (مسح كل الرسايل وإعادة إرسال فورم الراديو مع تفعيل إنشاء راديو)
    // -------------------------------------------------
    if (interaction.isButton() && id === "admin_radio_reset") {
        if (!perms.canManageWarns && !perms.canDeleteOrReset) {
            await interaction.reply({
                content: "❌ ليس لديك صلاحية تصفير لوحة الراديو.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        await interaction.deferUpdate();

        const panelState = await FormState.findOne({ key: RADIO_PANEL_KEY }).lean();
        const radioChannelId =
            (process.env.RADIO_CHANNEL_ID || "").trim() || panelState?.channelId;

        if (!radioChannelId) {
            await interaction.editReply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xE74C3C)
                        .setTitle("❌ تعذر العثور على روم الراديو")
                        .setDescription("تأكد من وجود `RADIO_CHANNEL_ID` في ملف `.env`.")
                ],
                components: [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId("admin_back")
                            .setLabel("🏠 الرئيسية")
                            .setStyle(ButtonStyle.Primary)
                    )
                ]
            });
            return true;
        }

        const radioChannel = await interaction.client.channels
            .fetch(radioChannelId)
            .catch(() => null);

        if (!radioChannel || !radioChannel.isTextBased()) {
            await interaction.editReply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xE74C3C)
                        .setTitle("❌ الروم غير صالح")
                        .setDescription(`تعذر الوصول لروم الراديو <#${radioChannelId}>.`)
                ],
                components: [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId("admin_back")
                            .setLabel("🏠 الرئيسية")
                            .setStyle(ButtonStyle.Primary)
                    )
                ]
            });
            return true;
        }

        // مسح كل الرسايل في روم الراديو
        let deletedCount = 0;
        let lastId = null;
        while (true) {
            const fetched = await radioChannel.messages
                .fetch({ limit: 100, ...(lastId ? { before: lastId } : {}) })
                .catch(() => null);
            if (!fetched || fetched.size === 0) break;

            const recent = fetched.filter(
                (m) => Date.now() - m.createdTimestamp < 14 * 24 * 60 * 60 * 1000
            );
            const old = fetched.filter(
                (m) => Date.now() - m.createdTimestamp >= 14 * 24 * 60 * 60 * 1000
            );

            if (recent.size > 0) {
                const bulk = await radioChannel.bulkDelete(recent, true).catch(() => null);
                deletedCount += bulk ? bulk.size : 0;
            }
            for (const m of old.values()) {
                await m.delete().catch(() => null);
                deletedCount++;
            }

            if (fetched.size < 100) break;
            lastId = fetched.last()?.id;
            if (!lastId) break;
        }

        await FormState.deleteOne({ key: RADIO_INFO_KEY }).catch(() => null);

        const freshPanel = buildRadioControlPanel(false);
        const sent = await radioChannel
            .send({
                ...(freshPanel.content ? { content: freshPanel.content } : {}),
                components: freshPanel.components,
                ...(freshPanel.files ? { files: freshPanel.files } : {})
            })
            .catch(() => null);

        if (sent) {
            await FormState.findOneAndUpdate(
                { key: RADIO_PANEL_KEY },
                {
                    key: RADIO_PANEL_KEY,
                    channelId: radioChannel.id,
                    messageId: sent.id,
                    guildId: interaction.guildId || null
                },
                { upsert: true, new: true }
            );
        }

        sendBotLog(interaction.client, {
            title: "📡 تصفير لوحة الراديو",
            description:
                `صفّر <@${interaction.user.id}> روم الراديو <#${radioChannel.id}> (مسح **${deletedCount}** رسالة) وأعاد تفعيل زر **إنشاء راديو**.`
        }).catch(() => null);

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x2ECC71)
                    .setTitle("✅ تم تصفير لوحة الراديو بنجاح")
                    .setDescription(
                        `تم مسح **${deletedCount}** رسالة من <#${radioChannel.id}>، وإعادة إرسال لوحة الراديو مع تفعيل زر **➕ إنشاء راديو**.`
                    )
            ],
            components: [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_back")
                        .setLabel("🏠 الرئيسية")
                        .setStyle(ButtonStyle.Primary)
                )
            ]
        });
        return true;
    }

    // -------------------------------------------------
    // تغيير حالة البوت في ديسكورد (للوايت ليست في .env فقط)
    // -------------------------------------------------
    if (interaction.isButton() && id === "admin_bot_status") {
        if (!perms.isEnvWhitelisted) {
            await interaction.reply({
                content: "❌ تغيير حالة البوت متاح فقط للوايت ليست في ملف `.env`.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const config = await getBotConfig();
        const current = config.botPresenceStatus || "online";
        const statusLabels = {
            online: "🟢 Online",
            idle: "🌙 Idle",
            dnd: "⛔ Do Not Disturb",
            invisible: "🔘 Invisible"
        };

        const embed = new EmbedBuilder()
            .setColor(0x4B0082)
            .setTitle("🟢 تغيير حالة البوت")
            .setDescription(`**الحالة الحالية:** ${statusLabels[current] || current}`)
            .addFields(
                { name: "🟢 Online", value: "متاح ونشط", inline: true },
                { name: "🌙 Idle", value: "خامل مؤقتًا", inline: true },
                {
                    name: "⛔ Do Not Disturb",
                    value: "You will not receive desktop notifications",
                    inline: false
                },
                {
                    name: "🔘 Invisible",
                    value: "You will appear offline",
                    inline: false
                }
            )
            .setFooter({ text: "Elfaklhany Gang" });

        const row1 = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("admin_bot_status_set_online")
                .setLabel("Online")
                .setEmoji("🟢")
                .setStyle(current === "online" ? ButtonStyle.Success : ButtonStyle.Secondary),

            new ButtonBuilder()
                .setCustomId("admin_bot_status_set_idle")
                .setLabel("Idle")
                .setEmoji("🌙")
                .setStyle(current === "idle" ? ButtonStyle.Primary : ButtonStyle.Secondary),

            new ButtonBuilder()
                .setCustomId("admin_bot_status_set_dnd")
                .setLabel("Do Not Disturb")
                .setEmoji("⛔")
                .setStyle(current === "dnd" ? ButtonStyle.Danger : ButtonStyle.Secondary),

            new ButtonBuilder()
                .setCustomId("admin_bot_status_set_invisible")
                .setLabel("Invisible")
                .setEmoji("🔘")
                .setStyle(current === "invisible" ? ButtonStyle.Primary : ButtonStyle.Secondary)
        );

        const row2 = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("admin_back")
                .setLabel("🏠 الرئيسية")
                .setStyle(ButtonStyle.Primary)
        );

        await interaction.update({ content: null, embeds: [embed], components: [row1, row2] });
        return true;
    }

    if (interaction.isButton() && id.startsWith("admin_bot_status_set_")) {
        if (!perms.isEnvWhitelisted) return true;
        const status = id.replace("admin_bot_status_set_", "");
        if (!["online", "idle", "dnd", "invisible"].includes(status)) return true;

        interaction.client.user.setPresence({ status });
        await BotConfig.findOneAndUpdate(
            { key: "main" },
            { $set: { botPresenceStatus: status } },
            { upsert: true }
        );
        invalidateBotConfigCache();

        sendBotLog(interaction.client, {
            title: "🟢 تغيير حالة البوت",
            description: `غيّر <@${interaction.user.id}> حالة البوت إلى: **${status.toUpperCase()}**.`
        }).catch(() => null);

        // إعادة عرض شاشة الحالة محدثة مع زرار الرئيسية
        const statusLabels = {
            online: "🟢 Online",
            idle: "🌙 Idle",
            dnd: "⛔ Do Not Disturb",
            invisible: "🔘 Invisible"
        };

        const embed = new EmbedBuilder()
            .setColor(0x2ECC71)
            .setTitle("✅ تم تغيير حالة البوت")
            .setDescription(`**الحالة الحالية الآن:** ${statusLabels[status]}`)
            .setFooter({ text: "Elfaklhany Gang" });

        await interaction.update({
            content: null,
            embeds: [embed],
            components: [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_bot_status")
                        .setLabel("⬅️ رجوع")
                        .setStyle(ButtonStyle.Secondary),
                    new ButtonBuilder()
                        .setCustomId("admin_back")
                        .setLabel("🏠 الرئيسية")
                        .setStyle(ButtonStyle.Primary)
                )
            ]
        });
        return true;
    }

    // -------------------------------------------------
    // ريست البوت بالكامل (للوايت ليست فقط)
    // -------------------------------------------------
    if (interaction.isButton() && id === "admin_bot_full_reset") {
        if (!perms.canFullReset) {
            await interaction.reply({
                content: "❌ ريست البوت بالكامل متاح للـ Owner فقط.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const embed = new EmbedBuilder()
            .setColor(0xE74C3C)
            .setTitle("⚠️ تأكيد ريست البوت بالكامل")
            .setDescription(
                "هذا الإجراء سيقوم بالآتي:\n" +
                "• إيقاف الإجازات النشطة وسحب رول الإجازة، ومسح كل سجلات الإجازات.\n" +
                "• مسح جميع اللوجات (الورنات، العمليات، الرسائل، موافقات القوانين) ومسح رسائل روم اللوج.\n" +
                "• تصفير ورنات الأعضاء وسحب رولات الورن وإفراغ التحديدات مع **إبقاء الفورمات في مكانها وتحديثها**."
            );

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("admin_bot_full_reset_confirm")
                .setLabel("تأكيد المسح النهائي")
                .setStyle(ButtonStyle.Danger),
            new ButtonBuilder()
                .setCustomId("admin_back")
                .setLabel("إلغاء")
                .setStyle(ButtonStyle.Secondary)
        );

        await interaction.update({ embeds: [embed], components: [row] });
        return true;
    }

    if (interaction.isButton() && id === "admin_bot_full_reset_confirm") {
        if (!perms.canFullReset) return true;

        await interaction.deferUpdate();

        const guild = interaction.guild;
        const leaveRoleId = (process.env.LEAVE_ROLE_ID || "").trim();
        const warnRoleIds = getWarnRoleIds();

        // 1) إيقاف الإجازات النشطة وسحب رول الإجازة من الأعضاء
        const activeLeaves = await LeaveSession.find({ status: "active" }).lean();
        if (guild && leaveRoleId && activeLeaves.length) {
            for (const lv of activeLeaves) {
                const member = await guild.members.fetch(lv.userId).catch(() => null);
                if (member && member.roles.cache.has(leaveRoleId)) {
                    await member.roles.remove(leaveRoleId, "ريست كامل للبوت").catch(() => null);
                }
            }
        }

        // 2) سحب رولات الورن من الأعضاء وتصفير الورنات مع إبقاء الأعضاء في الفورم
        const warnedMembers = await TaskMember.find({ warnLevel: { $gt: 0 } }).lean();
        if (guild && warnRoleIds.length && warnedMembers.length) {
            for (const tm of warnedMembers) {
                const member = await guild.members.fetch(tm.userId).catch(() => null);
                if (member) {
                    const toRemove = warnRoleIds.filter((rId) => member.roles.cache.has(rId));
                    if (toRemove.length) {
                        await member.roles.remove(toRemove, "ريست كامل للبوت").catch(() => null);
                    }
                }
            }
        }

        await Promise.all([
            LeaveSession.deleteMany({}),
            TaskMember.updateMany({}, { $set: { warnLevel: 0, lastWarnReason: "", lastWarnAt: null } }),
            TaskSelection.deleteMany({}),
            WarningLog.deleteMany({}),
            AuditLog.deleteMany({}),
            MessageLog.deleteMany({}),
            RulesAcceptance.deleteMany({})
        ]);

        // 3) مسح كل رسائل روم اللوج
        let purgedLogCount = 0;
        const logChannel = await getLogChannel(interaction.client).catch(() => null);
        if (logChannel) {
            let loops = 0;
            while (loops < 20) {
                loops += 1;
                const batch = await logChannel.messages.fetch({ limit: 100 }).catch(() => null);
                if (!batch || batch.size === 0) break;

                const twoWeeksAgo = Date.now() - 14 * 24 * 60 * 60 * 1000;
                const bulkable = batch.filter((m) => m.createdTimestamp > twoWeeksAgo);
                const older = batch.filter((m) => m.createdTimestamp <= twoWeeksAgo);

                if (bulkable.size > 1) {
                    const deleted = await logChannel.bulkDelete(bulkable, true).catch(() => null);
                    purgedLogCount += deleted ? deleted.size : 0;
                } else if (bulkable.size === 1) {
                    const single = bulkable.first();
                    if (single && (await single.delete().catch(() => null))) purgedLogCount += 1;
                }

                for (const m of older.values()) {
                    const ok = await m.delete().catch(() => null);
                    if (ok) purgedLogCount += 1;
                }

                if (batch.size < 100) break;
            }
        }

        // 4) تحديث الفورمات في مكانها بدون حذفها
        await refreshTaskForm(interaction.client).catch(() => null);

        sendBotLog(interaction.client, {
            color: 0xE74C3C,
            title: "🧹 ريست كامل للبوت",
            description:
                `نفّذ <@${interaction.user.id}> ريست كامل: إيقاف الإجازات النشطة، تصفير الورنات، مسح السجلات وروم اللوج (**${purgedLogCount}** رسالة)، وتحديث الفورمات في مكانها.`
        }).catch(() => null);

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x2ECC71)
                    .setTitle("✅ تم عمل ريست كامل للبوت")
                    .setDescription(
                        `تم مسح السجلات والإجازات واللوجات (**${purgedLogCount}** رسالة من روم اللوج)، وإيقاف الإجازات النشطة، وتصفير الورنات وتحديث الفورمات في مكانها.`
                    )
            ],
            components: [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_back")
                        .setLabel("الرئيسية")
                        .setStyle(ButtonStyle.Primary)
                )
            ]
        });
        return true;
    }

    return false;
}

module.exports = {
    handleAdminInteraction
};
