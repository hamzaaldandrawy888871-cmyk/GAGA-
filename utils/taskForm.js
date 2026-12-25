const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const TaskMember = require("../database/models/TaskMember");
const TaskSelection = require("../database/models/TaskSelection");
const WarningLog = require("../database/models/WarningLog");
const FormState = require("../database/models/FormState");
const { sendBotLog } = require("./logChannel");
const { applyBotBranding, attachLogoToPayload } = require("./branding");
const { getThemeColors } = require("./permissions");

const TASK_FORM_KEY = "task_warn_form";
const TASK_SELECTION_KEY = "task_selection_form";
const TASK_FORM_TITLE = "📋 حالة أعضاء العصابة والورنات";
const TASK_SELECTION_TITLE = "🎯 فورم التحديد والورنات والتحذيرات";
const SELECTION_TTL_MS = 12 * 60 * 60 * 1000; // 12 ساعة
const MAX_WARN_LEVEL = 3;

function getWarnRoleIds() {
    return [
        (process.env.WARN_ROLE_1_ID || "").trim(),
        (process.env.WARN_ROLE_2_ID || "").trim(),
        (process.env.WARN_ROLE_3_ID || "").trim()
    ];
}

function getFakhanyRoleIds() {
    return [
        (process.env.FAKHANY_ROLE_ID || "").trim(),
        (process.env.NEW_FAKHANY_ROLE_ID || "").trim()
    ].filter(Boolean);
}

function getWarnChannelId() {
    return (process.env.WARN_CHANNEL_ID || "").trim() || null;
}

function getTaskFormChannelId() {
    return (process.env.TASK_FORM_CHANNEL_ID || "").trim() || null;
}

function memberHasFakhanyRole(member) {
    const fakhanyRoles = getFakhanyRoleIds();
    if (!fakhanyRoles.length) return true;
    return fakhanyRoles.some((roleId) => member?.roles?.cache?.has(roleId));
}

async function getActiveTaskSelection() {
    const doc = await TaskSelection.findOne({ key: "active_selection" }).lean();
    if (!doc || !doc.userIds?.length) {
        return { userIds: [], lastUpdatedBy: null, lastUpdatedAt: null, expired: false };
    }

    const updatedMs = doc.lastUpdatedAt ? new Date(doc.lastUpdatedAt).getTime() : 0;
    if (updatedMs && Date.now() - updatedMs >= SELECTION_TTL_MS) {
        await TaskSelection.updateOne(
            { key: "active_selection" },
            { $set: { userIds: [], lastUpdatedBy: null, lastUpdatedAt: null } }
        );
        return { userIds: [], lastUpdatedBy: null, lastUpdatedAt: null, expired: true };
    }

    return {
        userIds: doc.userIds,
        lastUpdatedBy: doc.lastUpdatedBy,
        lastUpdatedAt: doc.lastUpdatedAt,
        expired: false
    };
}

async function setActiveTaskSelection(userIds, adminId) {
    const uniqueIds = [...new Set((userIds || []).filter(Boolean))];
    return TaskSelection.findOneAndUpdate(
        { key: "active_selection" },
        {
            key: "active_selection",
            userIds: uniqueIds,
            lastUpdatedBy: adminId,
            lastUpdatedAt: new Date()
        },
        { upsert: true, new: true }
    ).lean();
}

async function clearActiveTaskSelection() {
    return TaskSelection.findOneAndUpdate(
        { key: "active_selection" },
        {
            key: "active_selection",
            userIds: [],
            lastUpdatedBy: null,
            lastUpdatedAt: null
        },
        { upsert: true, new: true }
    ).lean();
}

function formatMemberLine(memberDoc) {
    const level = Math.max(0, Math.min(MAX_WARN_LEVEL, Number(memberDoc.warnLevel || 0)));
    const mention = `<@${memberDoc.userId}>`;

    if (level >= MAX_WARN_LEVEL) {
        return `• ~~${mention}~~ — 🔴 **تحت التحقيق** (ورن 3/3)`;
    }
    if (level === 2) {
        return `• ${mention} — 🚨 **ورن 2/3**`;
    }
    if (level === 1) {
        return `• ${mention} — ⚠️ **ورن 1/3**`;
    }
    return `• ${mention} — ✅ سليم`;
}

// الفورم الأول: حالة الأعضاء والورنات (زرارين فقط: إضافة عضو / إزالة عضو)
function buildTaskFormPayload(members = [], primaryColor = 0x7b2cbf) {
    const total = members.length;
    const cleanCount = members.filter((m) => (m.warnLevel || 0) === 0).length;
    const warnedCount = members.filter((m) => (m.warnLevel || 0) > 0 && (m.warnLevel || 0) < MAX_WARN_LEVEL).length;
    const investigationCount = members.filter((m) => (m.warnLevel || 0) >= MAX_WARN_LEVEL).length;

    const embed = new EmbedBuilder()
        .setColor(primaryColor)
        .setTitle(TASK_FORM_TITLE)
        .setDescription(
            "عرض حالة أعضاء العصابة ومستوى الورنات (3 مستويات).\n" +
            "يتم تحديث مستوى الورن تلقائيًا عند التعديل أو إزالة الرول.\n\n" +
            `👥 **الإجمالي:** ${total} | ✅ **سليم:** ${cleanCount} | ⚠️ **بـ ورن:** ${warnedCount} | 🔴 **تحت التحقيق:** ${investigationCount}`
        )
        .setTimestamp();
    applyBotBranding(embed, { footerText: "Elfaklhany Gang", withThumbnail: true });

    if (!members.length) {
        embed.addFields({
            name: "📋 قائمة الأعضاء",
            value: "لا يوجد أعضاء مسجلين حاليًا. اضغط **➕ إضافة عضو** لإضافة عضو بالـ ID.",
            inline: false
        });
    } else {
        const lines = members.map(formatMemberLine);
        const chunks = [];
        let current = "";

        for (const line of lines) {
            if (current.length + line.length + 1 > 1000) {
                chunks.push(current);
                current = line;
            } else {
                current = current ? `${current}\n${line}` : line;
            }
        }
        if (current) {
            chunks.push(current);
        }

        chunks.slice(0, 20).forEach((chunk, index) => {
            embed.addFields({
                name: index === 0 ? "📋 قائمة الأعضاء" : `📋 قائمة الأعضاء (${index + 1})`,
                value: chunk,
                inline: false
            });
        });
    }

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("task_form_add_member")
            .setLabel("إضافة عضو")
            .setEmoji("➕")
            .setStyle(ButtonStyle.Success),

        new ButtonBuilder()
            .setCustomId("task_form_remove_member")
            .setLabel("إزالة عضو")
            .setEmoji("➖")
            .setStyle(ButtonStyle.Danger),

        new ButtonBuilder()
            .setCustomId("task_form_clear_all_warns")
            .setLabel("تصفية جميع الورنات")
            .setEmoji("🧹")
            .setStyle(ButtonStyle.Secondary)
    );

    return attachLogoToPayload({
        embeds: [embed],
        components: [row]
    });
}

// الفورم الثاني: فورم التحديد والورنات والتحذيرات (4 أزرار)
function buildSelectionFormPayload(selection = null, membersMap = new Map(), primaryColor = 0x7b2cbf) {
    const selectedIds = Array.isArray(selection?.userIds) ? selection.userIds : [];

    const embed = new EmbedBuilder()
        .setColor(primaryColor)
        .setTitle(TASK_SELECTION_TITLE)
        .setDescription(
            "حدد الأعضاء المطلوبين من الفورم الأول، ثم أرسل لهم تحذيرًا أو ورنًا.\n" +
            "يستمر التحديد مشتركًا بين الإداريين لمدة **12 ساعة** من آخر تعديل، ويُمسح تلقائيًا بعد الإرسال."
        )
        .setTimestamp();
    applyBotBranding(embed, { footerText: "Elfaklhany Gang", withThumbnail: true });

    if (!selectedIds.length) {
        embed.addFields({
            name: "🎯 الأعضاء المحددين حاليًا (0)",
            value: "لا يوجد أعضاء محددين حاليًا. اضغط **🎯 تحديد عضو** للاختيار.",
            inline: false
        });
    } else {
        const expiresAtTs = selection?.lastUpdatedAt
            ? Math.floor((new Date(selection.lastUpdatedAt).getTime() + SELECTION_TTL_MS) / 1000)
            : null;

        const lines = selectedIds.map((uid) => {
            const doc = membersMap.get(uid);
            const lvl = doc ? Number(doc.warnLevel || 0) : 0;
            return `• <@${uid}> (الورن الحالي: **${lvl}/${MAX_WARN_LEVEL}**)`;
        });

        embed.addFields({
            name: `🎯 الأعضاء المحددين حاليًا (${selectedIds.length})`,
            value:
                lines.join("\n").slice(0, 900) +
                `\n\n👮 **آخر تحديد بواسطة:** ${selection.lastUpdatedBy ? `<@${selection.lastUpdatedBy}>` : "—"}` +
                (expiresAtTs ? ` | ⏳ **ينتهي التحديد:** <t:${expiresAtTs}:R>` : ""),
            inline: false
        });
    }

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("task_form_select_members")
            .setLabel("تحديد عضو")
            .setEmoji("🎯")
            .setStyle(ButtonStyle.Primary),

        new ButtonBuilder()
            .setCustomId("task_form_unselect_members")
            .setLabel("إزالة من التحديد")
            .setEmoji("➖")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(selectedIds.length === 0),

        new ButtonBuilder()
            .setCustomId("task_selection_clear_warns")
            .setLabel("تصفية جميع الورنات")
            .setEmoji("🧹")
            .setStyle(ButtonStyle.Success)
            .setDisabled(selectedIds.length === 0),

        new ButtonBuilder()
            .setCustomId("task_form_send_alert")
            .setLabel("إرسال تحذير")
            .setEmoji("🔔")
            .setStyle(ButtonStyle.Primary)
            .setDisabled(selectedIds.length === 0),

        new ButtonBuilder()
            .setCustomId("task_form_give_warn")
            .setLabel("إعطاء ورن")
            .setEmoji("⚠️")
            .setStyle(ButtonStyle.Danger)
            .setDisabled(selectedIds.length === 0)
    );

    return attachLogoToPayload({
        embeds: [embed],
        components: [row]
    });
}

let refreshLock = Promise.resolve();

async function replaceFormMessage(channel, formKey, payload) {
    const state = await FormState.findOne({ key: formKey }).lean();
    if (state?.messageId && state.channelId === channel.id) {
        const oldMsg = await channel.messages.fetch(state.messageId).catch(() => null);
        if (oldMsg) {
            // تعديل نفس الرسالة في مكانها بدون مسحها أو تحريكها لتحت، مع تصفير المرفقات القديمة حتى لا تتكرر الصورة فوق الفورم
            await oldMsg.edit({ ...payload, attachments: [] }).catch(() => null);
            return oldMsg.id;
        }
    }

    // إرسال بدون pin فقط لو الرسالة القديمة مش موجودة
    const sent = await channel.send(payload);

    await FormState.findOneAndUpdate(
        { key: formKey },
        {
            key: formKey,
            channelId: channel.id,
            messageId: sent.id,
            guildId: channel.guildId || null
        },
        { upsert: true, new: true }
    );

    return sent.id;
}

async function ensureTaskFormsExist(client, channelIdOverride = null) {
    const statusState = await FormState.findOne({ key: TASK_FORM_KEY }).lean();
    const selState = await FormState.findOne({ key: TASK_SELECTION_KEY }).lean();
    const targetChannelId = channelIdOverride || statusState?.channelId || getTaskFormChannelId();
    if (!targetChannelId) return { updated: false, reason: "no_channel" };

    const channel = await client.channels.fetch(targetChannelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return { updated: false, reason: "invalid_channel" };

    const statusMsg =
        statusState?.messageId && statusState.channelId === targetChannelId
            ? await channel.messages.fetch(statusState.messageId).catch(() => null)
            : null;
    const selMsg =
        selState?.messageId && selState.channelId === targetChannelId
            ? await channel.messages.fetch(selState.messageId).catch(() => null)
            : null;

    // لو الفورمين موجودين بالفعل في مكانهم -> نسيبهم زي ما هما من غير ما ننزلهم لتحت
    if (statusMsg && selMsg) {
        return { updated: false, reason: "already_exists", channelId: targetChannelId };
    }

    return refreshTaskForm(client, targetChannelId);
}

async function refreshTaskForm(client, channelIdOverride = null, { statusOnly = false, selectionOnly = false } = {}) {
    const run = async () => {
        try {
            const statusState = await FormState.findOne({ key: TASK_FORM_KEY }).lean();
            const targetChannelId =
                channelIdOverride ||
                statusState?.channelId ||
                getTaskFormChannelId();

            if (!targetChannelId) {
                return { updated: false, reason: "no_channel" };
            }

            const channel = await client.channels.fetch(targetChannelId).catch(() => null);
            if (!channel || !channel.isTextBased()) {
                return { updated: false, reason: "invalid_channel" };
            }

            const [members, selection, theme] = await Promise.all([
                TaskMember.find({}).sort({ warnLevel: -1, username: 1 }).lean(),
                getActiveTaskSelection(),
                getThemeColors().catch(() => ({ primary: 0x7b2cbf }))
            ]);

            const membersMap = new Map(members.map((m) => [m.userId, m]));

            let msgId = statusState?.messageId || null;
            if (!selectionOnly) {
                msgId = await replaceFormMessage(channel, TASK_FORM_KEY, buildTaskFormPayload(members, theme.primary));
            }

            if (!statusOnly) {
                await replaceFormMessage(
                    channel,
                    TASK_SELECTION_KEY,
                    buildSelectionFormPayload(selection, membersMap, theme.primary)
                );
            }

            return {
                updated: true,
                channelId: targetChannelId,
                messageId: msgId
            };
        } catch (error) {
            console.error("❌ refreshTaskForm Error:", error);
            return { updated: false, reason: "error" };
        }
    };

    refreshLock = refreshLock.then(run, run);
    return refreshLock;
}

function getWarnLevelFromMemberRoles(member) {
    if (!member?.roles?.cache) return 0;
    const roleIds = getWarnRoleIds();
    for (let i = roleIds.length - 1; i >= 0; i--) {
        if (roleIds[i] && member.roles.cache.has(roleIds[i])) {
            return i + 1;
        }
    }
    return 0;
}

async function applyWarnRoleToMember(guild, userId, targetLevel) {
    if (!guild) return false;
    const roleIds = getWarnRoleIds();
    if (!roleIds.some(Boolean)) return false;

    const member =
        guild.members.cache.get(userId) ||
        (await guild.members.fetch(userId).catch(() => null));

    if (!member) return false;

    const desiredRoleId =
        targetLevel >= 1 && targetLevel <= MAX_WARN_LEVEL
            ? roleIds[targetLevel - 1]
            : null;

    const rolesToRemove = roleIds.filter(
        (id) => id && id !== desiredRoleId && member.roles.cache.has(id)
    );

    if (rolesToRemove.length) {
        await member.roles.remove(rolesToRemove).catch((err) =>
            console.error("❌ Remove Warn Roles Error:", err.message)
        );
    }

    if (desiredRoleId && !member.roles.cache.has(desiredRoleId)) {
        await member.roles.add(desiredRoleId).catch((err) =>
            console.error("❌ Add Warn Role Error:", err.message)
        );
    }

    return true;
}

// مزامنة عضو واحد مسجل فقط: يُزال تلقائيًا عند سحب رول الفكهاني، ويُحدّث ورنه (بدون إضافة تلقائية)
async function syncSingleMemberWithDiscord(member, client) {
    try {
        if (!member || member.user?.bot) return false;

        const existing = await TaskMember.findOne({ userId: member.id });
        if (!existing) return false;

        const hasFakhany = memberHasFakhanyRole(member);
        const discordWarnLevel = getWarnLevelFromMemberRoles(member);

        let changed = false;

        if (!hasFakhany) {
            await TaskMember.deleteOne({ userId: member.id });
            await TaskSelection.updateOne(
                { key: "active_selection" },
                { $pull: { userIds: member.id } }
            ).catch(() => null);
            changed = true;

            await sendBotLog(client, {
                title: "➖ إزالة تلقائية من الفورم",
                description: `تم إزالة <@${member.id}> من الفورمين تلقائيًا بعد سحب رول الفكهاني.`
            }).catch(() => null);
        } else if (existing.warnLevel !== discordWarnLevel) {
            const prevLevel = existing.warnLevel;
            existing.warnLevel = discordWarnLevel;
            existing.username = member.user?.username || existing.username;
            await existing.save();
            changed = true;

            await WarningLog.create({
                userId: member.id,
                username: existing.username,
                type: "manual_sync",
                warnLevel: discordWarnLevel,
                reason: `تحديث تلقائي من رول ديسكورد (${prevLevel} ➔ ${discordWarnLevel})`,
                sentBy: "system",
                sentByUsername: "System Sync",
                guildId: member.guild?.id || null
            }).catch(() => null);

            await sendBotLog(client, {
                title: "🔄 مزامنة رول ورن يدويًا",
                description:
                    `تم تحديث مستوى الورن لـ <@${member.id}> تلقائيًا من رول ديسكورد\n` +
                    `**المستوى:** ${prevLevel}/${MAX_WARN_LEVEL} ➔ **${discordWarnLevel}/${MAX_WARN_LEVEL}**` +
                    (discordWarnLevel >= MAX_WARN_LEVEL ? "\n🔴 **الحالة:** تحت التحقيق" : "")
            }).catch(() => null);
        }

        if (changed) {
            await refreshTaskForm(client);
        }
        return changed;
    } catch (error) {
        console.error("❌ syncSingleMemberWithDiscord Error:", error);
        return false;
    }
}

// مزامنة الأعضاء المسجلين فقط: إزالة من سُحب منه الرول أو خرج + تحديث مستوى الورن (بدون إضافة تلقائية)
async function syncAllFakhanyAndWarnMembers(client) {
    let anyChanged = false;
    const fakhanyRoles = getFakhanyRoleIds();
    const trackedMembers = await TaskMember.find({});
    if (!trackedMembers.length) return false;

    for (const doc of trackedMembers) {
        let discordMember = null;
        for (const guild of client.guilds.cache.values()) {
            discordMember =
                guild.members.cache.get(doc.userId) ||
                (await guild.members.fetch(doc.userId).catch(() => null));
            if (discordMember) break;
        }

        if (!discordMember) {
            await TaskMember.deleteOne({ userId: doc.userId });
            await TaskSelection.updateOne(
                { key: "active_selection" },
                { $pull: { userIds: doc.userId } }
            ).catch(() => null);
            anyChanged = true;
            continue;
        }

        const hasFakhany = fakhanyRoles.length
            ? fakhanyRoles.some((r) => discordMember.roles.cache.has(r))
            : true;

        if (!hasFakhany) {
            await TaskMember.deleteOne({ userId: doc.userId });
            await TaskSelection.updateOne(
                { key: "active_selection" },
                { $pull: { userIds: doc.userId } }
            ).catch(() => null);
            anyChanged = true;
            continue;
        }

        const discordWarnLevel = getWarnLevelFromMemberRoles(discordMember);
        if (doc.warnLevel !== discordWarnLevel) {
            const prev = doc.warnLevel;
            doc.warnLevel = discordWarnLevel;
            doc.username = discordMember.user.username;
            await doc.save();
            anyChanged = true;

            await WarningLog.create({
                userId: doc.userId,
                username: doc.username,
                type: "manual_sync",
                warnLevel: discordWarnLevel,
                reason: `مزامنة دورية لرول ديسكورد (${prev} ➔ ${discordWarnLevel})`,
                sentBy: "system",
                sentByUsername: "System Sync",
                guildId: discordMember.guild.id
            }).catch(() => null);
        }
    }

    return anyChanged;
}

module.exports = {
    TASK_FORM_KEY,
    TASK_SELECTION_KEY,
    TASK_FORM_TITLE,
    TASK_SELECTION_TITLE,
    SELECTION_TTL_MS,
    MAX_WARN_LEVEL,
    getWarnRoleIds,
    getFakhanyRoleIds,
    getWarnChannelId,
    getTaskFormChannelId,
    memberHasFakhanyRole,
    getActiveTaskSelection,
    setActiveTaskSelection,
    clearActiveTaskSelection,
    buildTaskFormPayload,
    buildSelectionFormPayload,
    ensureTaskFormsExist,
    refreshTaskForm,
    getWarnLevelFromMemberRoles,
    applyWarnRoleToMember,
    syncSingleMemberWithDiscord,
    syncAllFakhanyAndWarnMembers
};
