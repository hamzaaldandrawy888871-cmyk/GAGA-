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
    MessageFlags
} = require("discord.js");

const TaskMember = require("../../database/models/TaskMember");
const TaskSelection = require("../../database/models/TaskSelection");
const WarningLog = require("../../database/models/WarningLog");
const { getUserPermissions, getThemeColors } = require("../../utils/permissions");
const { sendDirectMessageWithFallback } = require("../../utils/messaging");
const { sendBotLog } = require("../../utils/logChannel");
const { resolveDisplayName } = require("../../utils/names");
const {
    MAX_WARN_LEVEL,
    getWarnChannelId,
    getTaskFormChannelId,
    memberHasFakhanyRole,
    getActiveTaskSelection,
    setActiveTaskSelection,
    clearActiveTaskSelection,
    refreshTaskForm,
    applyWarnRoleToMember,
    getWarnLevelFromMemberRoles
} = require("../../utils/taskForm");

const pendingTaskActions = new Map();

setInterval(() => {
    const now = Date.now();
    for (const [key, val] of pendingTaskActions) {
        if (now - val.createdAt > 10 * 60 * 1000) {
            pendingTaskActions.delete(key);
        }
    }
}, 5 * 60 * 1000).unref();

function buildMemberSelectRows(members, baseCustomId, placeholder, guild, selectedSet = new Set()) {
    const rows = [];
    const PAGE = 25;
    const maxMembers = members.slice(0, 100);

    for (let i = 0; i < maxMembers.length; i += PAGE) {
        const chunk = maxMembers.slice(i, i + PAGE);
        const groupIdx = Math.floor(i / PAGE);
        const select = new StringSelectMenuBuilder()
            .setCustomId(groupIdx === 0 ? baseCustomId : `${baseCustomId}_${groupIdx}`)
            .setPlaceholder(
                maxMembers.length > PAGE
                    ? `${placeholder} (${i + 1}-${i + chunk.length})`
                    : placeholder
            )
            .setMinValues(1)
            .setMaxValues(chunk.length)
            .addOptions(
                chunk.map((m) =>
                    new StringSelectMenuOptionBuilder()
                        .setLabel(resolveDisplayName(m.username, guild, m.userId).slice(0, 100))
                        .setValue(m.userId)
                        .setDescription(`الورن الحالي: ${m.warnLevel || 0}/${MAX_WARN_LEVEL}`)
                        .setDefault(selectedSet.has(m.userId))
                )
            );
        rows.push(new ActionRowBuilder().addComponents(select));
    }

    return rows;
}

function buildWarnLogView(logs, total, page, guild) {
    const PAGE_SIZE = 10;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));

    const typeLabels = {
        alert: "🔔 تحذير",
        warn: "⚠️ ورن",
        unwarn: "✅ إزالة ورن",
        manual_sync: "🔄 مزامنة يدوية"
    };

    const embed = new EmbedBuilder()
        .setColor(0x4B0082)
        .setTitle("🗂️ سجل التحذيرات والورنات")
        .setDescription(
            logs.length
                ? logs
                      .map((l) => {
                          const ts = Math.floor(new Date(l.createdAt).getTime() / 1000);
                          const name = resolveDisplayName(l.username, guild, l.userId);
                          return (
                              `${typeLabels[l.type] || l.type} | **${name}** (<@${l.userId}>) — مستوى **${l.warnLevel}/${MAX_WARN_LEVEL}**\n` +
                              `📝 ${l.reason} • بواسطة <@${l.sentBy}> • <t:${ts}:R>`
                          );
                      })
                      .join("\n\n")
                : "لا توجد تحذيرات أو ورنات مسجلة حاليًا."
        )
        .setFooter({ text: `صفحة ${safePage + 1} من ${totalPages} • Elfaklhany Gang` })
        .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`admin_warn_log_page_${safePage - 1}`)
            .setLabel("السابق")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(safePage === 0),

        new ButtonBuilder()
            .setCustomId(`admin_warn_log_page_${safePage + 1}`)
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

async function handleTaskWarnInteraction(interaction) {
    const id = interaction.customId;

    const isTaskButton =
        id.startsWith("task_") ||
        id === "admin_task_form" ||
        id === "admin_task_form_refresh" ||
        id === "admin_task_remove_warn" ||
        id === "admin_warn_log" ||
        id.startsWith("admin_warn_log_page_");

    if (!isTaskButton) {
        return false;
    }

    const perms = await getUserPermissions(interaction);
    if (!perms.canManageWarns) {
        await interaction.reply({
            content: "❌ ليس لديك صلاحية إدارة التاسكات والورنات.",
            flags: MessageFlags.Ephemeral
        });
        return true;
    }

    // -------------------------------------------------
    // الفورم الأول: إضافة عضو (فقط من لديه الرول وغير مضاف)، إزالة عضو (المضافين فقط)، تصفية جميع الورنات
    // -------------------------------------------------

    if (interaction.isButton() && id === "task_form_add_member") {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const [existingDocs, allMembers] = await Promise.all([
            TaskMember.find({}).select("userId").lean(),
            interaction.guild.members.fetch().catch(() => interaction.guild.members.cache)
        ]);

        const existingSet = new Set(existingDocs.map((d) => d.userId));
        const available = [];

        for (const member of allMembers.values()) {
            if (member.user?.bot) continue;
            if (existingSet.has(member.id)) continue;
            if (!memberHasFakhanyRole(member)) continue;

            available.push({
                userId: member.id,
                username: member.user.username,
                warnLevel: getWarnLevelFromMemberRoles(member)
            });
        }

        available.sort((a, b) =>
            resolveDisplayName(a.username, interaction.guild, a.userId).localeCompare(
                resolveDisplayName(b.username, interaction.guild, b.userId),
                "ar"
            )
        );

        if (!available.length) {
            await interaction.editReply(
                "✅ كل الأعضاء اللي معاهم رول **الفكهاني / الفكهاني نيو** مضافين بالفعل في الفورم (أو مفيش أعضاء بالرول حاليًا)."
            );
            return true;
        }

        const rows = buildMemberSelectRows(
            available,
            "task_add_member_select",
            "اختر الأعضاء لإضافتهم للفورم (اسكرول)",
            interaction.guild
        );

        await interaction.editReply({
            content: `👥 متاح للإضافة (${available.length} عضو معاه رول الفكهاني ومش مضاف في الفورم):`,
            components: rows
        });
        return true;
    }

    if (interaction.isStringSelectMenu() && id.startsWith("task_add_member_select")) {
        await interaction.deferUpdate();

        const added = [];
        const rejectedNoRole = [];

        for (const uid of interaction.values) {
            const member =
                interaction.guild?.members.cache.get(uid) ||
                (await interaction.guild?.members.fetch(uid).catch(() => null));
            if (!member || member.user.bot) continue;

            if (!memberHasFakhanyRole(member)) {
                rejectedNoRole.push(`<@${uid}>`);
                continue;
            }

            const currentWarnLevel = getWarnLevelFromMemberRoles(member);
            const existing = await TaskMember.findOne({ userId: uid });
            if (!existing) {
                await TaskMember.create({
                    userId: uid,
                    username: member.user.username,
                    warnLevel: currentWarnLevel,
                    addedBy: interaction.user.id
                });
                added.push(`<@${uid}>`);
            }
        }

        if (added.length) {
            await refreshTaskForm(interaction.client, interaction.channelId, { statusOnly: true });
            sendBotLog(interaction.client, {
                title: "➕ إضافة أعضاء لفورم الحالة",
                description: `أضاف <@${interaction.user.id}>: ${added.join("، ")}`
            }).catch(() => null);
        }

        const lines = [];
        if (added.length) lines.push(`✅ **تمت الإضافة:** ${added.join("، ")}`);
        if (rejectedNoRole.length) {
            lines.push(`⚠️ **مرفوض (معهوش رول الفكهاني/النيو فكهاني الإلزامي):** ${rejectedNoRole.join("، ")}`);
        }

        await interaction.editReply({
            content: lines.join("\n") || "⚠️ الأعضاء المختارين مضافين بالفعل.",
            components: []
        });
        return true;
    }

    if (interaction.isButton() && id === "task_form_clear_all_warns") {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const warned = await TaskMember.find({ warnLevel: { $gt: 0 } });
        if (!warned.length) {
            await interaction.editReply("✅ مفيش أي عضو عليه ورن حاليًا.");
            return true;
        }

        for (const doc of warned) {
            const prev = doc.warnLevel;
            doc.warnLevel = 0;
            await doc.save();
            await applyWarnRoleToMember(interaction.guild, doc.userId, 0);

            await WarningLog.create({
                userId: doc.userId,
                username: doc.username,
                type: "unwarn",
                warnLevel: 0,
                reason: `تصفية جميع الورنات (${prev} ➔ 0)`,
                sentBy: interaction.user.id,
                sentByUsername: interaction.user.username,
                guildId: interaction.guildId || null
            }).catch(() => null);
        }

        await refreshTaskForm(interaction.client, interaction.channelId);

        sendBotLog(interaction.client, {
            title: "🧹 تصفية جميع الورنات",
            description: `صفّى <@${interaction.user.id}> ورنات **${warned.length}** عضو من الفورم بالكامل.`
        }).catch(() => null);

        await interaction.editReply(`✅ تم تصفية جميع الورنات عن **${warned.length}** عضو وسحب رولات الورن منهم.`);
        return true;
    }

    if (interaction.isButton() && id === "task_selection_clear_warns") {
        const selection = await getActiveTaskSelection();
        if (!selection.userIds.length) {
            await interaction.reply({
                content: "⚠️ حدد أعضاء الأول في فورم التحديد.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        let clearedCount = 0;
        for (const uid of selection.userIds) {
            const doc = await TaskMember.findOne({ userId: uid });
            if (!doc) continue;
            const prev = doc.warnLevel;
            if (prev > 0) {
                doc.warnLevel = 0;
                await doc.save();
                await applyWarnRoleToMember(interaction.guild, uid, 0);
                clearedCount++;

                await WarningLog.create({
                    userId: uid,
                    username: doc.username,
                    type: "unwarn",
                    warnLevel: 0,
                    reason: `تصفية ورنات المحددين (${prev} ➔ 0)`,
                    sentBy: interaction.user.id,
                    sentByUsername: interaction.user.username,
                    guildId: interaction.guildId || null
                }).catch(() => null);
            }
        }

        await clearActiveTaskSelection();
        await refreshTaskForm(interaction.client, interaction.channelId);

        sendBotLog(interaction.client, {
            title: "🧹 تصفية ورنات الأعضاء المحددين",
            description: `صفّى <@${interaction.user.id}> ورنات **${clearedCount}** عضو محدد: ${selection.userIds.map((u) => `<@${u}>`).join(" ")}`
        }).catch(() => null);

        await interaction.editReply(
            `✅ تم تصفية جميع الورنات عن **${clearedCount}** عضو من المحددين ومسح التحديد.`
        );
        return true;
    }

    if (interaction.isButton() && id === "task_form_remove_member") {
        const members = await TaskMember.find({}).sort({ username: 1 }).lean();
        if (!members.length) {
            await interaction.reply({
                content: "⚠️ الفورم فاضي حاليًا مفيش أعضاء لإزالتهم.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const rows = buildMemberSelectRows(
            members,
            "task_remove_member_select",
            "اختر الأعضاء لإزالتهم من الفورم",
            interaction.guild
        );

        await interaction.reply({
            content: "➖ اختر الأعضاء اللي عايز تشيلهم من فورم الحالة:",
            components: rows,
            flags: MessageFlags.Ephemeral
        });
        return true;
    }

    if (interaction.isStringSelectMenu() && id.startsWith("task_remove_member_select")) {
        await interaction.deferUpdate();
        const res = await TaskMember.deleteMany({ userId: { $in: interaction.values } });
        await TaskSelection.updateOne(
            { key: "active_selection" },
            { $pull: { userIds: { $in: interaction.values } } }
        ).catch(() => null);

        await refreshTaskForm(interaction.client, interaction.channelId);

        sendBotLog(interaction.client, {
            title: "➖ إزالة أعضاء من فورم الحالة",
            description: `أزال <@${interaction.user.id}> عدد **${res.deletedCount}** عضو.`
        }).catch(() => null);

        await interaction.editReply({
            content: `✅ تم إزالة **${res.deletedCount}** عضو وتحديث الفورم.`,
            components: []
        });
        return true;
    }

    // -------------------------------------------------
    // الفورم الثاني: تحديد عضو / إزالة من التحديد / إرسال تحذير / إعطاء ورن
    // -------------------------------------------------

    if (interaction.isButton() && id === "task_form_select_members") {
        const members = await TaskMember.find({}).sort({ username: 1 }).lean();
        if (!members.length) {
            await interaction.reply({
                content: "⚠️ الفورم الأول فاضي حاليًا. أضف أعضاء بالـ ID أولاً.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const currentSelection = await getActiveTaskSelection();
        const selectedSet = new Set(currentSelection.userIds || []);
        const rows = buildMemberSelectRows(
            members,
            "task_select_members_save",
            "اختر الأعضاء لإضافتهم لفورم التحديد",
            interaction.guild,
            selectedSet
        );

        await interaction.reply({
            content:
                "🎯 **تحديد أعضاء في الفورم الثاني:**\n" +
                "الاختيار هيظهر في فورم التحديد لمدة **12 ساعة** من آخر تعديل عشان أي إداري يكمل عليه.",
            components: rows,
            flags: MessageFlags.Ephemeral
        });
        return true;
    }

    if (interaction.isStringSelectMenu() && id.startsWith("task_select_members_save")) {
        await interaction.deferUpdate();
        const current = await getActiveTaskSelection();
        const merged = [...new Set([...(current.userIds || []), ...interaction.values])];

        await setActiveTaskSelection(merged, interaction.user.id);
        await refreshTaskForm(interaction.client, interaction.channelId, { selectionOnly: true });

        await interaction.editReply({
            content: `✅ تم التحديد! إجمالي المحددين في الفورم الثاني الآن: **${merged.length}** عضو.`,
            components: []
        });
        return true;
    }

    if (interaction.isButton() && id === "task_form_unselect_members") {
        const current = await getActiveTaskSelection();
        if (!current.userIds.length) {
            await interaction.reply({
                content: "⚠️ مفيش أعضاء محددين حاليًا.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const selectedDocs = await TaskMember.find({
            userId: { $in: current.userIds }
        }).lean();
        const docMap = new Map(selectedDocs.map((d) => [d.userId, d]));

        const list = current.userIds.map((uid) =>
            docMap.get(uid) || { userId: uid, username: uid, warnLevel: 0 }
        );

        const rows = buildMemberSelectRows(
            list,
            "task_unselect_members_save",
            "اختر الأعضاء لإزالتهم من التحديد",
            interaction.guild
        );

        await interaction.reply({
            content: "➖ اختر الأعضاء اللي عايز تشيلهم من فورم التحديد:",
            components: rows,
            flags: MessageFlags.Ephemeral
        });
        return true;
    }

    if (interaction.isStringSelectMenu() && id.startsWith("task_unselect_members_save")) {
        await interaction.deferUpdate();
        const current = await getActiveTaskSelection();
        const toRemove = new Set(interaction.values);
        const remaining = (current.userIds || []).filter((uid) => !toRemove.has(uid));

        if (remaining.length) {
            await setActiveTaskSelection(remaining, interaction.user.id);
        } else {
            await clearActiveTaskSelection();
        }
        await refreshTaskForm(interaction.client, interaction.channelId, { selectionOnly: true });

        await interaction.editReply({
            content: `✅ تم إزالة **${interaction.values.length}** عضو من التحديد.`,
            components: []
        });
        return true;
    }

    // إرسال تحذير للمحددين في الفورم الثاني -> يمسح التحديد تلقائيًا بعد الإرسال
    if (interaction.isButton() && id === "task_form_send_alert") {
        const selection = await getActiveTaskSelection();
        if (!selection.userIds.length) {
            await interaction.reply({
                content: "⚠️ حدد أعضاء الأول في فورم التحديد قبل إرسال التحذير.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        pendingTaskActions.set(`alert_${interaction.user.id}`, {
            userIds: selection.userIds,
            channelId: interaction.channelId,
            createdAt: Date.now()
        });

        const modal = new ModalBuilder()
            .setCustomId("task_alert_modal")
            .setTitle(`🔔 تحذير لـ ${selection.userIds.length} عضو محدد`);

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("alert_reason")
                    .setLabel("سبب التحذير (إلزامي)")
                    .setStyle(TextInputStyle.Paragraph)
                    .setPlaceholder("مثال: عدم تسليم التاسك في الموعد المحدد...")
                    .setRequired(true)
                    .setMaxLength(500)
            )
        );

        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id === "task_alert_modal") {
        const flow = pendingTaskActions.get(`alert_${interaction.user.id}`);
        pendingTaskActions.delete(`alert_${interaction.user.id}`);

        if (!flow || !flow.userIds?.length) {
            await interaction.reply({
                content: "⚠️ انتهت مهلة الاختيار، حاول تاني.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const reason = interaction.fields.getTextInputValue("alert_reason").trim();
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const warnChannelId = getWarnChannelId() || flow.channelId;
        const warnChannel = await interaction.client.channels
            .fetch(warnChannelId)
            .catch(() => null);

        const mentions = flow.userIds.map((uid) => `<@${uid}>`).join(" ");

        if (warnChannel && warnChannel.isTextBased()) {
            const theme = await getThemeColors().catch(() => ({ alert: 0xFFF176 }));
            const embed = new EmbedBuilder()
                .setColor(theme.alert)
                .setTitle("🔔 تحذير شفوي")
                .setDescription(
                    `👥 **المعنيين:** ${mentions}\n` +
                    `📝 **السبب:** ${reason}\n` +
                    "👮 **الجهة:** إدارة Elfaklhany Gang"
                )
                .setFooter({ text: "Elfaklhany Gang" })
                .setTimestamp();

            await warnChannel.send({ content: mentions, embeds: [embed] }).catch(() => null);
        }

        for (const uid of flow.userIds) {
            const doc = await TaskMember.findOne({ userId: uid }).lean();
            await sendDirectMessageWithFallback(
                interaction.client,
                uid,
                `## 🔔 تحذير شفوي\n\n📝 **السبب:** ${reason}\n\n👮 **الجهة:** إدارة Elfaklhany Gang`
            ).catch(() => null);

            await WarningLog.create({
                userId: uid,
                username: doc?.username || uid,
                type: "alert",
                warnLevel: doc?.warnLevel || 0,
                reason,
                sentBy: interaction.user.id,
                sentByUsername: interaction.user.username,
                guildId: interaction.guildId || null
            }).catch(() => null);
        }

        // مسح فورم التحديد تلقائيًا بعد الإرسال
        await clearActiveTaskSelection();
        await refreshTaskForm(interaction.client, flow.channelId, { selectionOnly: true });

        sendBotLog(interaction.client, {
            title: "🔔 إرسال تحذير",
            description: `أرسل <@${interaction.user.id}> تحذيرًا إلى: ${mentions}\n📝 السبب: ${reason}`
        }).catch(() => null);

        await interaction.editReply(
            `✅ تم إرسال التحذير بسريّة لـ **${flow.userIds.length}** عضو ومسح فورم التحديد تلقائيًا.`
        );
        return true;
    }

    // إعطاء ورن للمحددين في الفورم الثاني -> تسلسل فردي (0->1, 1->2, 2->3) + مسح التحديد تلقائيًا
    if (interaction.isButton() && id === "task_form_give_warn") {
        const selection = await getActiveTaskSelection();
        if (!selection.userIds.length) {
            await interaction.reply({
                content: "⚠️ حدد أعضاء الأول في فورم التحديد قبل إعطاء الورن.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        pendingTaskActions.set(`warn_${interaction.user.id}`, {
            userIds: selection.userIds,
            channelId: interaction.channelId,
            createdAt: Date.now()
        });

        const modal = new ModalBuilder()
            .setCustomId("task_warn_modal")
            .setTitle(`⚠️ ورن لـ ${selection.userIds.length} عضو محدد`);

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("warn_reason")
                    .setLabel("سبب الورن (إلزامي)")
                    .setStyle(TextInputStyle.Paragraph)
                    .setPlaceholder("اكتب سبب الورن بوضوح...")
                    .setRequired(true)
                    .setMaxLength(500)
            )
        );

        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id === "task_warn_modal") {
        const flow = pendingTaskActions.get(`warn_${interaction.user.id}`);
        pendingTaskActions.delete(`warn_${interaction.user.id}`);

        if (!flow || !flow.userIds?.length) {
            await interaction.reply({
                content: "⚠️ انتهت مهلة الاختيار، حاول تاني.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const reason = interaction.fields.getTextInputValue("warn_reason").trim();
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const warnChannelId = getWarnChannelId() || flow.channelId;
        const warnChannel = await interaction.client.channels
            .fetch(warnChannelId)
            .catch(() => null);

        const summaryLines = [];

        for (const uid of flow.userIds) {
            const doc = await TaskMember.findOne({ userId: uid });
            if (!doc) continue;

            // تسلسل فردي: اللي معاه 0 ياخد 1، اللي معاه 1 ياخد 2، اللي معاه 2 ياخد 3
            const newLevel = Math.min(MAX_WARN_LEVEL, Number(doc.warnLevel || 0) + 1);
            doc.warnLevel = newLevel;
            doc.lastWarnReason = reason;
            doc.lastWarnAt = new Date();
            await doc.save();

            await applyWarnRoleToMember(interaction.guild, uid, newLevel);

            const isInvestigation = newLevel >= MAX_WARN_LEVEL;
            const statusText = isInvestigation
                ? `🔴 **ورن ${newLevel}/${MAX_WARN_LEVEL} — تحت التحقيق**`
                : `⚠️ **ورن ${newLevel}/${MAX_WARN_LEVEL}**`;

            summaryLines.push(`• <@${uid}> ➔ ${statusText}`);

            await sendDirectMessageWithFallback(
                interaction.client,
                uid,
                `## ⚠️ تم تسليمك ورن (${newLevel}/${MAX_WARN_LEVEL})\n\n` +
                `📝 **السبب:** ${reason}\n` +
                (isInvestigation ? "🔴 **تنبيه:** وصلت للحد الأقصى (3 ورنات) وأصبحت الآن **تحت التحقيق**.\n" : "") +
                "\n👮 **الجهة:** إدارة Elfaklhany Gang"
            ).catch(() => null);

            await WarningLog.create({
                userId: uid,
                username: doc.username,
                type: "warn",
                warnLevel: newLevel,
                reason,
                sentBy: interaction.user.id,
                sentByUsername: interaction.user.username,
                guildId: interaction.guildId || null
            }).catch(() => null);
        }

        const mentions = flow.userIds.map((uid) => `<@${uid}>`).join(" ");

        if (warnChannel && warnChannel.isTextBased() && summaryLines.length) {
            const theme = await getThemeColors().catch(() => ({ warn: 0xFF6B6B }));
            const embed = new EmbedBuilder()
                .setColor(theme.warn)
                .setTitle("⚠️ تسليم ورن رسمي")
                .setDescription(
                    `${summaryLines.join("\n")}\n\n` +
                    `📝 **السبب:** ${reason}\n` +
                    "👮 **الجهة:** إدارة Elfaklhany Gang"
                )
                .setFooter({ text: "Elfaklhany Gang" })
                .setTimestamp();

            await warnChannel.send({ content: mentions, embeds: [embed] }).catch(() => null);
        }

        // مسح فورم التحديد تلقائيًا وتحديث الفورم الأول والتاني
        await clearActiveTaskSelection();
        await refreshTaskForm(interaction.client, flow.channelId);

        sendBotLog(interaction.client, {
            title: "⚠️ إعطاء ورن",
            description: `أعطى <@${interaction.user.id}> ورن إلى: ${mentions}\n📝 السبب: ${reason}`
        }).catch(() => null);

        await interaction.editReply(
            `✅ تم تسليم الورن بسريّة لـ **${summaryLines.length}** عضو (كل واحد حسب تسلسله)، ومسح فورم التحديد وتحديث فورم الحالة.`
        );
        return true;
    }

    // إزالة درجة ورن (من لوحة الأدمن)
    if (interaction.isButton() && id === "admin_task_remove_warn") {
        const warnedMembers = await TaskMember.find({ warnLevel: { $gt: 0 } })
            .sort({ warnLevel: -1, username: 1 })
            .lean();

        if (!warnedMembers.length) {
            await interaction.update({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0x2ECC71)
                        .setTitle("✅ لا توجد ورنات")
                        .setDescription("مفيش أي عضو معاه ورن حاليًا.")
                ],
                components: [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId("admin_task_form")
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

        const rows = buildMemberSelectRows(
            warnedMembers,
            "task_unwarn_user_select",
            "اختر العضو لإزالة درجة ورن واحدة منه",
            interaction.guild
        );

        await interaction.update({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x4B0082)
                    .setTitle("✅ إزالة ورن عن عضو")
                    .setDescription("اختر الأعضاء اللي عايز تشيل منهم درجة ورن:")
            ],
            components: [
                ...rows.slice(0, 4),
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_task_form")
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

    if (interaction.isStringSelectMenu() && id.startsWith("task_unwarn_user_select")) {
        await interaction.deferUpdate();

        for (const uid of interaction.values) {
            const doc = await TaskMember.findOne({ userId: uid });
            if (!doc || doc.warnLevel <= 0) continue;

            const newLevel = Math.max(0, doc.warnLevel - 1);
            doc.warnLevel = newLevel;
            await doc.save();

            await applyWarnRoleToMember(interaction.guild, uid, newLevel);

            await sendDirectMessageWithFallback(
                interaction.client,
                uid,
                `## ✅ تم تخفيف/إزالة درجة ورن عنك\n\nمستواك الحالي: **${newLevel}/${MAX_WARN_LEVEL}**\n\n👮 **الجهة:** إدارة Elfaklhany Gang`
            ).catch(() => null);

            await WarningLog.create({
                userId: uid,
                username: doc.username,
                type: "unwarn",
                warnLevel: newLevel,
                reason: `إزالة ورن من الإدارة (${newLevel + 1} ➔ ${newLevel})`,
                sentBy: interaction.user.id,
                sentByUsername: interaction.user.username,
                guildId: interaction.guildId || null
            }).catch(() => null);
        }

        await refreshTaskForm(interaction.client, null, { statusOnly: true });

        sendBotLog(interaction.client, {
            title: "✅ إزالة ورن",
            description: `أزال <@${interaction.user.id}> درجة ورن من ${interaction.values.map((u) => `<@${u}>`).join(" ")}.`
        }).catch(() => null);

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x2ECC71)
                    .setTitle("✅ تم إزالة درجة الورن")
                    .setDescription("تم إزالة درجة الورن وتحديث الرولات والفورم بنجاح.")
            ],
            components: [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_task_form")
                        .setLabel("⬅️ رجوع لإدارة التاسكات")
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
    // لوحة الأدمن: فورم التاسكات وسجل الورنات
    // -------------------------------------------------

    if (interaction.isButton() && id === "admin_task_form") {
        const [total, warned, underInv, sel] = await Promise.all([
            TaskMember.countDocuments({}),
            TaskMember.countDocuments({ warnLevel: { $gt: 0, $lt: MAX_WARN_LEVEL } }),
            TaskMember.countDocuments({ warnLevel: { $gte: MAX_WARN_LEVEL } }),
            getActiveTaskSelection()
        ]);

        const taskChannelId = getTaskFormChannelId();

        const embed = new EmbedBuilder()
            .setColor(0x4B0082)
            .setTitle("📋 إدارة فورم التاسكات والورنات")
            .setDescription(
                `📌 **روم الفورم:** ${taskChannelId ? `<#${taskChannelId}>` : "غير محدد في `.env` (استخدم `/task-setup`)"}\n` +
                `👥 **المسجلين بالفورم:** ${total}\n` +
                `🎯 **المحددين حاليًا:** ${sel.userIds.length}\n` +
                `⚠️ **عليهم ورنات:** ${warned}\n` +
                `🔴 **تحت التحقيق (3/3):** ${underInv}`
            )
            .setFooter({ text: "Elfaklhany Gang" });

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("admin_task_form_refresh")
                .setLabel("تحديث الفورمين الآن")
                .setEmoji("🔄")
                .setStyle(ButtonStyle.Primary),

            new ButtonBuilder()
                .setCustomId("admin_task_remove_warn")
                .setLabel("إزالة ورن عن عضو")
                .setEmoji("✅")
                .setStyle(ButtonStyle.Success),

            new ButtonBuilder()
                .setCustomId("admin_warn_log")
                .setLabel("سجل الورنات")
                .setEmoji("🗂️")
                .setStyle(ButtonStyle.Secondary),

            new ButtonBuilder()
                .setCustomId("admin_back")
                .setLabel("الرئيسية")
                .setEmoji("🏠")
                .setStyle(ButtonStyle.Secondary)
        );

        await interaction.update({ embeds: [embed], components: [row] });
        return true;
    }

    if (interaction.isButton() && id === "admin_task_form_refresh") {
        await interaction.deferUpdate();
        const res = await refreshTaskForm(interaction.client);
        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(res.updated ? 0x2ECC71 : 0xF39C12)
                    .setTitle(res.updated ? "✅ تم تحديث الفورمين" : "⚠️ تعذر التحديث")
                    .setDescription(
                        res.updated
                            ? `تم تحديث فورم الحالة وفورم التحديد في <#${res.channelId}>.`
                            : "لم يتم العثور على روم الفورم. استخدم `/task-setup` في الروم المطلوب."
                    )
            ],
            components: [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_task_form")
                        .setLabel("⬅️ رجوع لإدارة التاسكات")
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
        interaction.isButton() &&
        (id === "admin_warn_log" || id.startsWith("admin_warn_log_page_"))
    ) {
        const page = id.startsWith("admin_warn_log_page_")
            ? Number(id.replace("admin_warn_log_page_", "")) || 0
            : 0;

        const PAGE_SIZE = 10;
        const [total, logs] = await Promise.all([
            WarningLog.countDocuments({}),
            WarningLog.find({})
                .sort({ createdAt: -1 })
                .skip(page * PAGE_SIZE)
                .limit(PAGE_SIZE)
                .lean()
        ]);

        await interaction.update(buildWarnLogView(logs, total, page, interaction.guild));
        return true;
    }

    return false;
}

module.exports = {
    handleTaskWarnInteraction
};
