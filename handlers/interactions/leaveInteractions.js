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

const LeaveSession = require("../../database/models/LeaveSession");
const AuditLog = require("../../database/models/AuditLog");
const { sendDirectMessageWithFallback } = require("../../utils/messaging");
const { sendBotLog } = require("../../utils/logChannel");
const { getUserPermissions, getBotConfig, getThemeColors } = require("../../utils/permissions");
const { LEAVE_PANEL_TITLE, getFormRooms } = require("../../utils/forms");
const { resolveDisplayName } = require("../../utils/names");

const LEAVE_ROLE_ID = (process.env.LEAVE_ROLE_ID || "").trim();
const LEAVE_ALERT_CHANNEL_ID = (process.env.LEAVE_ALERT_CHANNEL_ID || "").trim();

function formatCairoTimestamp(date) {
    if (!date) return "—";
    const ts = Math.floor(new Date(date).getTime() / 1000);
    return `<t:${ts}:F>`;
}

async function giveLeaveRole(client, userId) {
    if (!LEAVE_ROLE_ID) return;
    for (const guild of client.guilds.cache.values()) {
        const member =
            guild.members.cache.get(userId) ||
            (await guild.members.fetch(userId).catch(() => null));
        if (member) {
            await member.roles.add(LEAVE_ROLE_ID).catch((err) =>
                console.error("❌ Add Leave Role Error:", err.message)
            );
            return;
        }
    }
}

async function removeLeaveRole(client, userId) {
    if (!LEAVE_ROLE_ID) return;
    for (const guild of client.guilds.cache.values()) {
        const member =
            guild.members.cache.get(userId) ||
            (await guild.members.fetch(userId).catch(() => null));
        if (member && member.roles.cache.has(LEAVE_ROLE_ID)) {
            await member.roles.remove(LEAVE_ROLE_ID).catch((err) =>
                console.error("❌ Remove Leave Role Error:", err.message)
            );
            return;
        }
    }
}

async function buildAdminLeavesView(guild, perms = {}) {
    const [activeLeaves, pendingLeaves] = await Promise.all([
        LeaveSession.find({ status: "active" }).sort({ startTime: -1 }).lean(),
        LeaveSession.find({ status: "pending" }).sort({ createdAt: -1 }).lean()
    ]);

    const embed = new EmbedBuilder()
        .setColor(0x4B0082)
        .setTitle("🏖️ إدارة الإجازات")
        .setDescription(
            `🟢 **إجازات نشطة حاليًا:** ${activeLeaves.length}\n` +
            `⏳ **طلبات في انتظار الموافقة:** ${pendingLeaves.length}`
        )
        .setFooter({ text: "Elfaklhany Gang" })
        .setTimestamp();

    if (activeLeaves.length) {
        embed.addFields({
            name: "🟢 الإجازات النشطة",
            value: activeLeaves
                .slice(0, 15)
                .map(
                    (l) =>
                        `• **${resolveDisplayName(l.username, guild, l.userId)}** (<@${l.userId}>) — ${l.durationDays} يوم | رجوع: ${formatCairoTimestamp(l.expectedEndDate)}`
                )
                .join("\n"),
            inline: false
        });
    }

    if (pendingLeaves.length) {
        embed.addFields({
            name: "⏳ الطلبات المعلقة",
            value: pendingLeaves
                .slice(0, 10)
                .map(
                    (l) =>
                        `• **${resolveDisplayName(l.username, guild, l.userId)}** (<@${l.userId}>) — ${l.durationDays} يوم (${l.reason || "بدون سبب"})`
                )
                .join("\n"),
            inline: false
        });
    }

    const components = [];

    if (activeLeaves.length || pendingLeaves.length) {
        const allItems = [...pendingLeaves, ...activeLeaves].slice(0, 25);
        const select = new StringSelectMenuBuilder()
            .setCustomId("admin_leave_manage_select")
            .setPlaceholder("اختر إجازة لإدارتها (قبول/رفض/إنهاء/تمديد)")
            .addOptions(
                allItems.map((l) =>
                    new StringSelectMenuOptionBuilder()
                        .setLabel(
                            `${l.status === "pending" ? "⏳" : "🟢"} ${resolveDisplayName(l.username, guild, l.userId)} (${l.durationDays} يوم)`.slice(0, 100)
                        )
                        .setValue(String(l._id))
                        .setDescription((l.reason || "بدون سبب").slice(0, 100))
                )
            );
        components.push(new ActionRowBuilder().addComponents(select));
    }

    const buttons = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("admin_leave_add")
            .setLabel("إضافة إجازة لموظف")
            .setEmoji("➕")
            .setStyle(ButtonStyle.Success)
    );

    if (perms.canDeleteOrReset) {
        buttons.addComponents(
            new ButtonBuilder()
                .setCustomId("admin_leave_purge_channel")
                .setLabel("مسح من روم الإجازات")
                .setEmoji("🧹")
                .setStyle(ButtonStyle.Danger)
        );
    }

    buttons.addComponents(
        new ButtonBuilder()
            .setCustomId("admin_back")
            .setLabel("الرئيسية")
            .setEmoji("🏠")
            .setStyle(ButtonStyle.Primary)
    );
    components.push(buttons);

    return { embeds: [embed], components };
}

async function handleLeaveInteraction(interaction) {
    const id = interaction.customId;

    // 1) زر بدء/تقديم الإجازة (للموظف)
    if (interaction.isButton() && id === "leave_start") {
        const existing = await LeaveSession.findOne({
            userId: interaction.user.id,
            status: { $in: ["pending", "active"] }
        });

        if (existing) {
            const msg =
                existing.status === "pending"
                    ? "⏳ لديك طلب إجازة معلق بالفعل في انتظار موافقة الإدارة."
                    : `🏖️ أنت بالفعل في إجازة نشطة حتى ${formatCairoTimestamp(existing.expectedEndDate)}.`;
            await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
            return true;
        }

        const modal = new ModalBuilder()
            .setCustomId("leave_start_modal")
            .setTitle("🏖️ تقديم طلب إجازة");

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("leave_days")
                    .setLabel("عدد أيام الإجازة (أرقام فقط من 1 إلى 365)")
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder("مثال: 3")
                    .setRequired(true)
                    .setMaxLength(3)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("leave_reason")
                    .setLabel("سبب الإجازة")
                    .setStyle(TextInputStyle.Paragraph)
                    .setPlaceholder("اكتب سبب الإجازة بوضوح...")
                    .setRequired(true)
                    .setMaxLength(400)
            )
        );

        await interaction.showModal(modal);
        return true;
    }

    // 2) تقديم مودال طلب الإجازة
    if (interaction.isModalSubmit() && id === "leave_start_modal") {
        const daysRaw = interaction.fields.getTextInputValue("leave_days").trim();
        const reason = interaction.fields.getTextInputValue("leave_reason").trim();
        const days = Number(daysRaw);

        if (!Number.isInteger(days) || days < 1 || days > 365) {
            await interaction.reply({
                content: "❌ يجب إدخال عدد أيام صحيح بين 1 و 365.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const existing = await LeaveSession.findOne({
            userId: interaction.user.id,
            status: { $in: ["pending", "active"] }
        });

        if (existing) {
            await interaction.reply({
                content: "⚠️ لديك طلب إجازة معلق أو إجازة نشطة بالفعل.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const leave = await LeaveSession.create({
            userId: interaction.user.id,
            username: interaction.user.username,
            reason,
            durationDays: days,
            status: "pending",
            requestChannelId: interaction.channelId
        });

        const alertChannelId = LEAVE_ALERT_CHANNEL_ID || interaction.channelId;
        const alertChannel = await interaction.client.channels
            .fetch(alertChannelId)
            .catch(() => null);

        if (alertChannel && alertChannel.isTextBased()) {
            const embed = new EmbedBuilder()
                .setColor(0x4B0082)
                .setTitle("📩 طلب إجازة جديد")
                .setDescription(
                    `👤 **الموظف:** <@${interaction.user.id}>\n` +
                    `📅 **المدة:** ${days} يوم\n` +
                    `📝 **السبب:** ${reason}`
                )
                .setFooter({ text: "Elfaklhany Gang • يختفي الطلب فور المراجعة" })
                .setTimestamp();

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`leave_approve_${leave._id}`)
                    .setLabel("موافقة")
                    .setEmoji("✅")
                    .setStyle(ButtonStyle.Success),

                new ButtonBuilder()
                    .setCustomId(`leave_reject_${leave._id}`)
                    .setLabel("رفض")
                    .setEmoji("❌")
                    .setStyle(ButtonStyle.Danger)
            );

            const config = await getBotConfig();
            const leaveRoleIds = [
                ...(config?.leaveManagerRoles || []),
                (process.env.LEAVE_MANAGER_ROLE_ID || "").trim()
            ].filter(Boolean);
            const uniqueLeaveRoles = [...new Set(leaveRoleIds)];
            const roleMentions = uniqueLeaveRoles.length
                ? uniqueLeaveRoles.map((r) => `<@&${r}>`).join(" ")
                : undefined;

            const sentAlert = await alertChannel
                .send({
                    ...(roleMentions ? { content: roleMentions, allowedMentions: { parse: ["roles"] } } : {}),
                    embeds: [embed],
                    components: [row]
                })
                .catch(() => null);

            if (sentAlert) {
                leave.alertChannelId = alertChannel.id;
                leave.alertMessageId = sentAlert.id;
                await leave.save().catch(() => null);
            }
        }

        sendBotLog(interaction.client, {
            title: "📩 طلب إجازة جديد",
            description: `قدّم <@${interaction.user.id}> طلب إجازة لمدة **${days} يوم**.\n📝 السبب: ${reason}`
        }).catch(() => null);

        await interaction.editReply(
            `✅ تم إرسال طلب إجازتك لمدة **${days} يوم** للإدارة، وهيترد عليك أول ما يتراجع.`
        );
        return true;
    }

    // 3) زر إنهاء الإجازة (للموظف)
    if (interaction.isButton() && id === "leave_end") {
        const leave = await LeaveSession.findOne({
            userId: interaction.user.id,
            status: "active"
        });

        if (!leave) {
            await interaction.reply({
                content: "❌ ليس لديك إجازة نشطة حاليًا.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const now = new Date();
        const durationMinutes = leave.startTime
            ? Math.max(0, Math.floor((now.getTime() - new Date(leave.startTime).getTime()) / 60000))
            : 0;

        leave.status = "completed";
        leave.endTime = now;
        leave.duration = durationMinutes;
        await leave.save();

        await removeLeaveRole(interaction.client, interaction.user.id);

        sendBotLog(interaction.client, {
            title: "🔴 إنهاء إجازة",
            description: `أنهى <@${interaction.user.id}> إجازته ورجع للعمل. تم سحب رول الإجازة.`
        }).catch(() => null);

        await interaction.editReply(
            "✅ تم تسجيل انتهاء إجازتك بنجاح وتم سحب رول الإجازة. أهلاً بعودتك!"
        );
        return true;
    }

    // 4) زر حالة الإجازة
    if (interaction.isButton() && id === "leave_status") {
        const latest = await LeaveSession.findOne({
            userId: interaction.user.id
        })
            .sort({ createdAt: -1 })
            .lean();

        if (!latest) {
            await interaction.reply({
                content: "📋 لم تقم بتقديم أي طلب إجازة من قبل.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const statusMap = {
            pending: "⏳ في انتظار الموافقة",
            active: "🟢 إجازة نشطة",
            rejected: "❌ مرفوضة",
            completed: "✅ منتهية"
        };

        const embed = new EmbedBuilder()
            .setColor(0x4B0082)
            .setTitle("📋 حالة آخر طلب إجازة")
            .setDescription(
                `**الحالة:** ${statusMap[latest.status] || latest.status}\n` +
                `**المدة:** ${latest.durationDays} يوم\n` +
                `**السبب:** ${latest.reason || "—"}\n` +
                (latest.expectedEndDate
                    ? `**موعد الانتهاء المتوقع:** ${formatCairoTimestamp(latest.expectedEndDate)}\n`
                    : "") +
                (latest.rejectionReason
                    ? `**سبب الرفض:** ${latest.rejectionReason}\n`
                    : "")
            )
            .setFooter({ text: "Elfaklhany Gang" })
            .setTimestamp();

        await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        return true;
    }

    // 5) موافقة / رفض الإجازة من الإدارة -> يتمسح الريكوست فورًا من الروم
    if (interaction.isButton() && id.startsWith("leave_approve_")) {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageLeaves) {
            await interaction.reply({
                content: "❌ ليس لديك صلاحية الموافقة على الإجازات.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const leaveId = id.replace("leave_approve_", "");
        const leave = await LeaveSession.findById(leaveId);

        if (!leave) {
            await interaction.message?.delete().catch(() => null);
            await interaction.reply({
                content: "❌ لم يتم العثور على طلب الإجازة.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        if (leave.status !== "pending") {
            await interaction.message?.delete().catch(() => null);
            await interaction.reply({
                content: "⚠️ تم البت في هذا الطلب بالفعل.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const now = new Date();
        const expectedEndDate = new Date(
            now.getTime() + leave.durationDays * 24 * 60 * 60 * 1000
        );

        leave.status = "active";
        leave.startTime = now;
        leave.expectedEndDate = expectedEndDate;
        leave.approvedBy = interaction.user.id;
        await leave.save();

        await giveLeaveRole(interaction.client, leave.userId);

        // مسح رسالة الريكوست فورًا من الروم
        await interaction.message?.delete().catch(() => null);
        await interaction.reply({
            content: `✅ تمت الموافقة على إجازة <@${leave.userId}> لمدة **${leave.durationDays} يوم** وتم مسح الطلب من الروم.`,
            flags: MessageFlags.Ephemeral
        });

        // إرسال إشعار علني في روم الإجازات عشان الكل يشوف نتيجة الطلب
        const theme = await getThemeColors().catch(() => ({ success: 0x2ECC71, warn: 0xFF6B6B }));
        const { leaveRoom } = getFormRooms();
        const publicLeaveChannelId = leaveRoom || leave.requestChannelId;
        if (publicLeaveChannelId) {
            const publicChannel = await interaction.client.channels
                .fetch(publicLeaveChannelId)
                .catch(() => null);
            if (publicChannel && publicChannel.isTextBased()) {
                const publicEmbed = new EmbedBuilder()
                    .setColor(theme.success)
                    .setTitle("✅ تمت الموافقة على طلب إجازة")
                    .setDescription(
                        `👤 **العضو:** <@${leave.userId}>\n` +
                        `📅 **المدة:** ${leave.durationDays} يوم\n` +
                        `⏰ **موعد الرجوع:** ${formatCairoTimestamp(expectedEndDate)}\n` +
                        "👮 **الجهة:** إدارة Elfaklhany Gang"
                    )
                    .setFooter({ text: "Elfaklhany Gang • Leave System" })
                    .setTimestamp();
                await publicChannel
                    .send({
                        content: `<@${leave.userId}>`,
                        embeds: [publicEmbed],
                        allowedMentions: { users: [leave.userId] }
                    })
                    .catch(() => null);
            }
        }

        sendDirectMessageWithFallback(
            interaction.client,
            leave.userId,
            `## ✅ تمت الموافقة على طلب إجازتك\n\n` +
            `📅 **المدة:** ${leave.durationDays} يوم\n` +
            `⏰ **موعد الرجوع المتوقع:** ${formatCairoTimestamp(expectedEndDate)}\n\n` +
            "👮 **الجهة:** إدارة Elfaklhany Gang"
        ).catch(() => null);

        await AuditLog.create({
            adminId: interaction.user.id,
            adminUsername: interaction.user.username,
            action: "leave_approve",
            targetUserId: leave.userId,
            targetUsername: leave.username,
            details: `موافقة على إجازة ${leave.durationDays} يوم`
        }).catch(() => null);

        sendBotLog(interaction.client, {
            color: theme.success,
            title: "✅ موافقة على إجازة",
            description: `وافق <@${interaction.user.id}> على إجازة <@${leave.userId}> لمدة **${leave.durationDays} يوم**.`
        }).catch(() => null);

        return true;
    }

    if (interaction.isButton() && id.startsWith("leave_reject_")) {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageLeaves) {
            await interaction.reply({
                content: "❌ ليس لديك صلاحية رفض الإجازات.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const leaveId = id.replace("leave_reject_", "");
        const modal = new ModalBuilder()
            .setCustomId(`leave_reject_modal_${leaveId}`)
            .setTitle("❌ سبب رفض الإجازة");

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("reject_reason")
                    .setLabel("اكتب سبب الرفض")
                    .setStyle(TextInputStyle.Paragraph)
                    .setRequired(true)
                    .setMaxLength(300)
            )
        );

        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id.startsWith("leave_reject_modal_")) {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageLeaves) {
            await interaction.reply({
                content: "❌ ليس لديك صلاحية رفض الإجازات.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const leaveId = id.replace("leave_reject_modal_", "");
        const reason = interaction.fields.getTextInputValue("reject_reason").trim();
        const leave = await LeaveSession.findById(leaveId);

        if (!leave || leave.status !== "pending") {
            await interaction.message?.delete().catch(() => null);
            await interaction.reply({
                content: "⚠️ هذا الطلب غير موجود أو تم البت فيه بالفعل.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        leave.status = "rejected";
        leave.rejectedBy = interaction.user.id;
        leave.rejectionReason = reason;
        await leave.save();

        // مسح رسالة الريكوست فورًا من الروم
        if (interaction.message) {
            await interaction.message.delete().catch(() => null);
        } else if (leave.alertChannelId && leave.alertMessageId) {
            const ch = await interaction.client.channels.fetch(leave.alertChannelId).catch(() => null);
            if (ch && ch.isTextBased()) {
                const msg = await ch.messages.fetch(leave.alertMessageId).catch(() => null);
                if (msg) await msg.delete().catch(() => null);
            }
        }

        await interaction.reply({
            content: `❌ تم رفض طلب إجازة <@${leave.userId}> ومسح الطلب من الروم.`,
            flags: MessageFlags.Ephemeral
        });

        // إرسال إشعار علني في روم الإجازات عشان الكل يشوف نتيجة الطلب
        const theme = await getThemeColors().catch(() => ({ warn: 0xFF6B6B }));
        const { leaveRoom } = getFormRooms();
        const publicLeaveChannelId = leaveRoom || leave.requestChannelId;
        if (publicLeaveChannelId) {
            const publicChannel = await interaction.client.channels
                .fetch(publicLeaveChannelId)
                .catch(() => null);
            if (publicChannel && publicChannel.isTextBased()) {
                const publicEmbed = new EmbedBuilder()
                    .setColor(theme.warn)
                    .setTitle("❌ تم رفض طلب إجازة")
                    .setDescription(
                        `👤 **العضو:** <@${leave.userId}>\n` +
                        `📅 **المدة المطلوبة:** ${leave.durationDays} يوم\n` +
                        `📝 **السبب:** ${reason}\n` +
                        "👮 **الجهة:** إدارة Elfaklhany Gang"
                    )
                    .setFooter({ text: "Elfaklhany Gang • Leave System" })
                    .setTimestamp();
                await publicChannel
                    .send({
                        content: `<@${leave.userId}>`,
                        embeds: [publicEmbed],
                        allowedMentions: { users: [leave.userId] }
                    })
                    .catch(() => null);
            }
        }

        sendDirectMessageWithFallback(
            interaction.client,
            leave.userId,
            `## ❌ تم رفض طلب إجازتك\n\n📝 **السبب:** ${reason}\n\n👮 **الجهة:** إدارة Elfaklhany Gang`
        ).catch(() => null);

        await AuditLog.create({
            adminId: interaction.user.id,
            adminUsername: interaction.user.username,
            action: "leave_reject",
            targetUserId: leave.userId,
            targetUsername: leave.username,
            details: `رفض إجازة: ${reason}`
        }).catch(() => null);

        sendBotLog(interaction.client, {
            color: theme.warn,
            title: "❌ رفض إجازة",
            description: `رفض <@${interaction.user.id}> طلب إجازة <@${leave.userId}>.\n📝 السبب: ${reason}`
        }).catch(() => null);

        return true;
    }

    // 6) لوحة إدارة الإجازات للأدمن (بـ UserSelectMenu اسكرول بدون صفحات)
    if (interaction.isButton() && id === "admin_leaves") {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageLeaves) {
            await interaction.reply({
                content: "❌ ليس لديك صلاحية إدارة الإجازات.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }
        const view = await buildAdminLeavesView(interaction.guild, perms);
        await interaction.update(view);
        return true;
    }

    if (interaction.isButton() && id === "admin_leave_add") {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageLeaves) return true;

        const modal = new ModalBuilder()
            .setCustomId("admin_leave_add_id_modal")
            .setTitle("➕ إضافة إجازة لموظف بالـ User ID");

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("user_id")
                    .setLabel("User ID الموظف")
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder("مثال: 123456789012345678")
                    .setRequired(true)
                    .setMaxLength(30)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("leave_days")
                    .setLabel("عدد أيام الإجازة")
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder("مثال: 3")
                    .setRequired(true)
                    .setMaxLength(3)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("leave_reason")
                    .setLabel("سبب الإجازة (إلزامي)")
                    .setStyle(TextInputStyle.Paragraph)
                    .setPlaceholder("اكتب سبب الإجازة بوضوح...")
                    .setRequired(true)
                    .setMaxLength(300)
            )
        );
        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id === "admin_leave_add_id_modal") {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageLeaves) return true;

        const rawId = interaction.fields.getTextInputValue("user_id").trim();
        const match = rawId.match(/\d{17,20}/);
        const targetId = match ? match[0] : null;
        const days = Number(interaction.fields.getTextInputValue("leave_days").trim());
        const reason = interaction.fields.getTextInputValue("leave_reason").trim();

        if (!targetId) {
            await interaction.reply({
                content: "❌ User ID غير صحيح.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        if (!Number.isInteger(days) || days < 1 || days > 365) {
            await interaction.reply({
                content: "❌ عدد الأيام يجب أن يكون بين 1 و 365.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const member =
            interaction.guild?.members.cache.get(targetId) ||
            (await interaction.guild?.members.fetch(targetId).catch(() => null));
        if (!member) {
            await interaction.reply({
                content: "❌ لم يتم العثور على هذا العضو في السيرفر.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const username = member.user.username;
        const now = new Date();
        const expectedEndDate = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

        await LeaveSession.create({
            userId: targetId,
            username,
            reason,
            durationDays: days,
            startTime: now,
            expectedEndDate,
            status: "active",
            approvedBy: interaction.user.id
        });

        await giveLeaveRole(interaction.client, targetId);

        sendDirectMessageWithFallback(
            interaction.client,
            targetId,
            `## 🏖️ تم تسجيل إجازة لك من الإدارة\n\n📅 **المدة:** ${days} يوم\n📝 **السبب:** ${reason}\n⏰ **تنتهي في:** ${formatCairoTimestamp(expectedEndDate)}\n\n👮 **الجهة:** إدارة Elfaklhany Gang`
        ).catch(() => null);

        sendBotLog(interaction.client, {
            title: "➕ إضافة إجازة من الإدارة",
            description: `أضاف <@${interaction.user.id}> إجازة لـ <@${targetId}> لمدة **${days} يوم**.\n📝 السبب: ${reason}`
        }).catch(() => null);

        const view = await buildAdminLeavesView(interaction.guild, perms);
        await interaction.update(view).catch(async () => {
            await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
        });
        return true;
    }

    if (interaction.isStringSelectMenu() && id === "admin_leave_manage_select") {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageLeaves) return true;
        const leaveId = interaction.values[0];
        const leave = await LeaveSession.findById(leaveId).lean();

        if (!leave) {
            await interaction.reply({
                content: "❌ الإجازة غير موجودة.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const embed = new EmbedBuilder()
            .setColor(0x4B0082)
            .setTitle("🏖️ إدارة إجازة موظف")
            .setDescription(
                `👤 **الموظف:** <@${leave.userId}>\n` +
                `📌 **الحالة:** ${leave.status === "pending" ? "⏳ معلقة" : "🟢 نشطة"}\n` +
                `📅 **المدة:** ${leave.durationDays} يوم\n` +
                `📝 **السبب:** ${leave.reason || "—"}\n` +
                (leave.expectedEndDate ? `⏰ **الانتهاء:** ${formatCairoTimestamp(leave.expectedEndDate)}` : "")
            )
            .setFooter({ text: "Elfaklhany Gang" });

        const row = new ActionRowBuilder();
        if (leave.status === "pending") {
            row.addComponents(
                new ButtonBuilder()
                    .setCustomId(`leave_approve_${leave._id}`)
                    .setLabel("موافقة")
                    .setStyle(ButtonStyle.Success),
                new ButtonBuilder()
                    .setCustomId(`leave_reject_${leave._id}`)
                    .setLabel("رفض")
                    .setStyle(ButtonStyle.Danger)
            );
        } else if (leave.status === "active") {
            row.addComponents(
                new ButtonBuilder()
                    .setCustomId(`admin_leave_stop_${leave._id}`)
                    .setLabel("إنهاء الإجازة الآن")
                    .setStyle(ButtonStyle.Danger),
                new ButtonBuilder()
                    .setCustomId(`admin_leave_extend_${leave._id}`)
                    .setLabel("تمديد الإجازة")
                    .setStyle(ButtonStyle.Primary)
            );
        }
        row.addComponents(
            new ButtonBuilder()
                .setCustomId("admin_leaves")
                .setLabel("رجوع")
                .setStyle(ButtonStyle.Secondary)
        );

        await interaction.update({ embeds: [embed], components: [row] });
        return true;
    }

    if (interaction.isButton() && id.startsWith("admin_leave_stop_")) {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageLeaves) return true;
        const leaveId = id.replace("admin_leave_stop_", "");

        const modal = new ModalBuilder()
            .setCustomId(`admin_leave_stop_modal_${leaveId}`)
            .setTitle("🛑 سبب إيقاف الإجازة");

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("stop_reason")
                    .setLabel("اكتب سبب إيقاف الإجازة (سيصل للعضو في الخاص)")
                    .setStyle(TextInputStyle.Paragraph)
                    .setPlaceholder("مثال: تم استدعاؤك للعودة للعمل...")
                    .setRequired(true)
                    .setMaxLength(300)
            )
        );
        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id.startsWith("admin_leave_stop_modal_")) {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageLeaves) return true;

        const leaveId = id.replace("admin_leave_stop_modal_", "");
        const stopReason = interaction.fields.getTextInputValue("stop_reason").trim();
        const leave = await LeaveSession.findById(leaveId);

        if (leave && leave.status === "active") {
            leave.status = "completed";
            leave.endTime = new Date();
            leave.rejectionReason = `إيقاف مبكر: ${stopReason}`;
            await leave.save();
            await removeLeaveRole(interaction.client, leave.userId);

            // إرسال DM للعضو بسبب إيقاف الإجازة
            sendDirectMessageWithFallback(
                interaction.client,
                leave.userId,
                `## 🛑 تم إيقاف إجازتك من الإدارة\n\n` +
                `📝 **السبب:** ${stopReason}\n` +
                `🎖️ تم سحب رول الإجازة، برجاء العودة للعمل.\n\n` +
                "👮 **الجهة:** إدارة Elfaklhany Gang"
            ).catch(() => null);

            sendBotLog(interaction.client, {
                title: "🛑 إيقاف إجازة من الإدارة",
                description:
                    `أوقف <@${interaction.user.id}> إجازة <@${leave.userId}> وسحب الرول.\n` +
                    `📝 **السبب:** ${stopReason}`
            }).catch(() => null);
        }

        const view = await buildAdminLeavesView(interaction.guild, perms);
        await interaction.update(view).catch(async () => {
            await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
        });
        return true;
    }

    if (interaction.isButton() && id.startsWith("admin_leave_extend_")) {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageLeaves) return true;
        const leaveId = id.replace("admin_leave_extend_", "");
        const modal = new ModalBuilder()
            .setCustomId(`admin_leave_extend_modal_${leaveId}`)
            .setTitle("⏱️ تمديد الإجازة");
        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("extra_days")
                    .setLabel("عدد الأيام الإضافية")
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                    .setMaxLength(3)
            )
        );
        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id.startsWith("admin_leave_extend_modal_")) {
        const perms = await getUserPermissions(interaction);
        if (!perms.canManageLeaves) return true;
        const leaveId = id.replace("admin_leave_extend_modal_", "");
        const extraDays = Number(interaction.fields.getTextInputValue("extra_days").trim());
        if (!Number.isInteger(extraDays) || extraDays < 1 || extraDays > 365) {
            await interaction.reply({
                content: "❌ عدد الأيام الإضافية غير صحيح.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }
        const leave = await LeaveSession.findById(leaveId);
        if (leave && leave.status === "active") {
            const base = leave.expectedEndDate ? new Date(leave.expectedEndDate) : new Date();
            leave.expectedEndDate = new Date(base.getTime() + extraDays * 24 * 60 * 60 * 1000);
            leave.durationDays += extraDays;
            await leave.save();
            sendBotLog(interaction.client, {
                title: "⏱️ تمديد إجازة",
                description: `مدّد <@${interaction.user.id}> إجازة <@${leave.userId}> بـ **${extraDays} يوم** إضافية.`
            }).catch(() => null);
        }
        const view = await buildAdminLeavesView(interaction.guild, perms);
        await interaction.update(view).catch(async () => {
            await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
        });
        return true;
    }

    // 7) مسح محدد أو مسح الكل من روم الإجازات (للوايت ليست فقط)
    if (interaction.isButton() && id === "admin_leave_purge_channel") {
        const perms = await getUserPermissions(interaction);
        if (!perms.canDeleteOrReset) {
            await interaction.reply({
                content: "❌ مسح رسائل روم الإجازات متاح للوايت ليست فقط.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const { leaveRoom } = getFormRooms();
        const targetChannelId = leaveRoom || interaction.channelId;
        const channel = await interaction.client.channels
            .fetch(targetChannelId)
            .catch(() => null);

        if (!channel || !channel.isTextBased()) {
            await interaction.reply({
                content: "❌ تعذر الوصول لروم الإجازات.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const fetched = await channel.messages.fetch({ limit: 50 }).catch(() => null);
        const deletable = fetched
            ? [...fetched.values()].filter((msg) => {
                  const isLeaveForm =
                      msg.author?.id === interaction.client.user.id &&
                      (msg.embeds?.[0]?.title === LEAVE_PANEL_TITLE ||
                          msg.attachments?.some((a) => a.name === "leave_panel.jpg"));
                  return !isLeaveForm && !msg.pinned;
              })
            : [];

        const embed = new EmbedBuilder()
            .setColor(0xE74C3C)
            .setTitle("🧹 مسح رسائل من روم الإجازات")
            .setDescription(
                deletable.length
                    ? `يوجد **${deletable.length}** رسالة قابلة للمسح في <#${targetChannelId}>.\n` +
                      "تقدر **تحدد رسائل معينة** لمسحها فقط، أو تختار **مسح الكل** ما عدا فورم تقديم الإجازة."
                    : `لا توجد رسائل إضافية في <#${targetChannelId}> غير فورم تقديم الإجازة.`
            )
            .setFooter({ text: "Elfaklhany Gang" });

        const components = [];

        if (deletable.length) {
            const options = deletable.slice(0, 25).map((m) => {
                const title = m.embeds?.[0]?.title || m.content || "رسالة";
                const desc = m.embeds?.[0]?.description || m.author?.username || "";
                return new StringSelectMenuOptionBuilder()
                    .setLabel(title.replace(/\n/g, " ").slice(0, 100) || "رسالة")
                    .setValue(m.id)
                    .setDescription(desc.replace(/\n/g, " ").slice(0, 100) || `ID: ${m.id}`);
            });

            components.push(
                new ActionRowBuilder().addComponents(
                    new StringSelectMenuBuilder()
                        .setCustomId("admin_leave_purge_select")
                        .setPlaceholder("حدد الرسائل اللي عايز تمسحها فقط")
                        .setMinValues(1)
                        .setMaxValues(options.length)
                        .addOptions(options)
                )
            );
        }

        const btnRow = new ActionRowBuilder();
        if (deletable.length) {
            btnRow.addComponents(
                new ButtonBuilder()
                    .setCustomId("admin_leave_purge_confirm")
                    .setLabel("مسح الكل ما عدا الفورم")
                    .setEmoji("🗑️")
                    .setStyle(ButtonStyle.Danger)
            );
        }
        btnRow.addComponents(
            new ButtonBuilder()
                .setCustomId("admin_leaves")
                .setLabel("رجوع")
                .setStyle(ButtonStyle.Secondary)
        );
        components.push(btnRow);

        await interaction.update({ embeds: [embed], components });
        return true;
    }

    if (interaction.isStringSelectMenu() && id === "admin_leave_purge_select") {
        const perms = await getUserPermissions(interaction);
        if (!perms.canDeleteOrReset) return true;

        await interaction.deferUpdate();

        const { leaveRoom } = getFormRooms();
        const targetChannelId = leaveRoom || interaction.channelId;
        const channel = await interaction.client.channels
            .fetch(targetChannelId)
            .catch(() => null);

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
            title: "🧹 مسح رسائل محددة من روم الإجازات",
            description: `مسح <@${interaction.user.id}> عدد **${deletedCount}** رسالة محددة من <#${targetChannelId}>.`
        }).catch(() => null);

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x2ECC71)
                    .setTitle("✅ تم مسح الرسائل المحددة")
                    .setDescription(`تم مسح **${deletedCount}** رسالة بنجاح.`)
            ],
            components: [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_leaves")
                        .setLabel("⬅️ رجوع لإدارة الإجازات")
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

    if (interaction.isButton() && id === "admin_leave_purge_confirm") {
        const perms = await getUserPermissions(interaction);
        if (!perms.canDeleteOrReset) return true;

        await interaction.deferUpdate();

        const { leaveRoom } = getFormRooms();
        const targetChannelId = leaveRoom || interaction.channelId;
        const channel = await interaction.client.channels
            .fetch(targetChannelId)
            .catch(() => null);

        if (!channel || !channel.isTextBased()) {
            await interaction.editReply({
                content: "❌ تعذر الوصول لروم الإجازات.",
                embeds: [],
                components: []
            });
            return true;
        }

        let deletedCount = 0;
        let lastId = null;

        while (true) {
            const fetched = await channel.messages
                .fetch({ limit: 100, ...(lastId ? { before: lastId } : {}) })
                .catch(() => null);

            if (!fetched || fetched.size === 0) break;

            const toDelete = fetched.filter((msg) => {
                const isLeaveForm =
                    msg.author?.id === interaction.client.user.id &&
                    (msg.embeds?.[0]?.title === LEAVE_PANEL_TITLE ||
                        msg.attachments?.some((a) => a.name === "leave_panel.jpg"));
                return !isLeaveForm && !msg.pinned;
            });

            if (toDelete.size > 0) {
                const recent = toDelete.filter(
                    (m) => Date.now() - m.createdTimestamp < 14 * 24 * 60 * 60 * 1000
                );
                const old = toDelete.filter(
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
            }

            if (fetched.size < 100) break;
            lastId = fetched.last()?.id;
            if (!lastId) break;
        }

        sendBotLog(interaction.client, {
            title: "🧹 مسح روم الإجازات",
            description: `مسح <@${interaction.user.id}> **${deletedCount}** رسالة من روم الإجازات <#${targetChannelId}> مع الإبقاء على فورم تقديم الإجازة.`
        }).catch(() => null);

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x2ECC71)
                    .setTitle("✅ تم تنظيف روم الإجازات")
                    .setDescription(
                        `تم مسح **${deletedCount}** رسالة من <#${targetChannelId}>، وبقي **فورم تقديم الإجازة** سليمًا.`
                    )
            ],
            components: [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_leaves")
                        .setLabel("رجوع لإدارة الإجازات")
                        .setStyle(ButtonStyle.Primary),
                    new ButtonBuilder()
                        .setCustomId("admin_back")
                        .setLabel("الرئيسية")
                        .setStyle(ButtonStyle.Secondary)
                )
            ]
        });
        return true;
    }

    return false;
}

module.exports = {
    handleLeaveInteraction
};
