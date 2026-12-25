const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    RoleSelectMenuBuilder,
    ChannelType,
    OverwriteType,
    PermissionFlagsBits,
    MessageFlags
} = require("discord.js");

const LockedVoiceChannel = require("../../database/models/LockedVoiceChannel");
const BotConfig = require("../../database/models/BotConfig");
const {
    getUserPermissions,
    getBotConfig,
    invalidateBotConfigCache
} = require("../../utils/permissions");
const { sendBotLog } = require("../../utils/logChannel");

async function buildVoiceDashboardView(guild) {
    const [lockedDocs, config] = await Promise.all([
        LockedVoiceChannel.find({ guildId: guild.id }).sort({ lockedAt: -1 }).lean(),
        getBotConfig()
    ]);

    const viewRoles = config.voiceViewRoleIds || [];
    const lockedListText = lockedDocs.length
        ? lockedDocs
              .slice(0, 15)
              .map((d) => `🔒 <#${d.channelId}> (بواسطة <@${d.lockedBy}>)`)
              .join("\n")
        : "لا توجد فويسات مقفولة عن طريق البوت حاليًا.";

    const embed = new EmbedBuilder()
        .setColor(0x4B0082)
        .setTitle("🔊 إدارة وقفل الفويسات")
        .setDescription(
            "تحكم كامل في قفل وفتح الرومات الصوتية دون طرد المتواجدين بداخلها.\n" +
            "زر **فتح فويس** يعرض فقط الفويسات المقفولة عن طريق البوت."
        )
        .addFields(
            {
                name: `🔒 الفويسات المقفولة بالبوت (${lockedDocs.length})`,
                value: lockedListText,
                inline: false
            },
            {
                name: "👁️ رولات الرؤية المحددة (View Channel)",
                value: viewRoles.length ? viewRoles.map((r) => `<@&${r}>`).join("، ") : "لا يوجد رولات محددة",
                inline: false
            }
        )
        .setFooter({ text: "Elfaklhany Gang • Voice Control" })
        .setTimestamp();

    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("admin_voice_lock_menu")
            .setLabel("قفل فويس")
            .setEmoji("🔒")
            .setStyle(ButtonStyle.Danger),

        new ButtonBuilder()
            .setCustomId("admin_voice_unlock_menu")
            .setLabel("فتح فويس")
            .setEmoji("🔓")
            .setStyle(ButtonStyle.Success),

        new ButtonBuilder()
            .setCustomId("admin_voice_view_roles")
            .setLabel("تحديد رولات الرؤية")
            .setEmoji("👁️")
            .setStyle(ButtonStyle.Primary),

        new ButtonBuilder()
            .setCustomId("admin_voice_apply_view")
            .setLabel("فتح الرؤية لفويس")
            .setEmoji("✨")
            .setStyle(ButtonStyle.Secondary)
    );

    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("admin_back")
            .setLabel("🏠 الرئيسية")
            .setStyle(ButtonStyle.Primary)
    );

    return { content: null, embeds: [embed], components: [row1, row2] };
}

function buildVoiceSelectRows(channels, customId, placeholder) {
    const rows = [];
    const PAGE = 25;
    const limited = channels.slice(0, 100);

    for (let i = 0; i < limited.length; i += PAGE) {
        const chunk = limited.slice(i, i + PAGE);
        const idx = Math.floor(i / PAGE);
        const select = new StringSelectMenuBuilder()
            .setCustomId(idx === 0 ? customId : `${customId}_${idx}`)
            .setPlaceholder(
                limited.length > PAGE
                    ? `${placeholder} (${i + 1}-${i + chunk.length})`
                    : placeholder
            )
            .setMinValues(1)
            .setMaxValues(chunk.length)
            .addOptions(
                chunk.map((c) => {
                    const memberCount = c.members?.size || 0;
                    return new StringSelectMenuOptionBuilder()
                        .setLabel(`🔊 ${c.name}`.slice(0, 100))
                        .setValue(c.id)
                        .setDescription(
                            `متواجدين: ${memberCount}${c.parent?.name ? ` • ${c.parent.name}` : ""}`.slice(0, 100)
                        );
                })
            );
        rows.push(new ActionRowBuilder().addComponents(select));
    }

    return rows;
}

async function handleVoiceInteraction(interaction) {
    const id = interaction.customId;
    if (!id.startsWith("admin_voice_")) {
        return false;
    }

    const perms = await getUserPermissions(interaction);
    if (!perms.canManageVoices) {
        await interaction.reply({
            content: "❌ ليس لديك صلاحية إدارة الفويسات.",
            flags: MessageFlags.Ephemeral
        });
        return true;
    }

    if (interaction.isButton() && id === "admin_voice_panel") {
        await interaction.update(await buildVoiceDashboardView(interaction.guild));
        return true;
    }

    // 1) قائمة قفل فويس (كل الفويسات في السيرفر)
    if (interaction.isButton() && id === "admin_voice_lock_menu") {
        await interaction.deferUpdate();

        const [fetched, lockedDocs] = await Promise.all([
            interaction.guild.channels.fetch().catch(() => interaction.guild.channels.cache),
            LockedVoiceChannel.find({ guildId: interaction.guild.id }).select("channelId").lean()
        ]);

        const lockedSet = new Set(lockedDocs.map((d) => d.channelId));
        const voices = [...fetched.values()]
            .filter(
                (c) =>
                    c &&
                    (c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice) &&
                    !lockedSet.has(c.id)
            )
            .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0));

        if (!voices.length) {
            await interaction.editReply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xF39C12)
                        .setTitle("🔒 قفل فويس")
                        .setDescription("كل الفويسات مقفولة بالفعل أو لا توجد فويسات متاحة للقفل.")
                ],
                components: [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId("admin_voice_panel")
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

        const rows = buildVoiceSelectRows(
            voices,
            "admin_voice_lock_select",
            "اختر الفويس أو الفويسات لقفلها"
        );

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0xE74C3C)
                    .setTitle("🔒 قفل فويس")
                    .setDescription(
                        "اختر الفويسات المطلوب قفلها (يمكنك قفل الفويس وأنت متواجد بداخله ولن يتم طرد أحد):"
                    )
            ],
            components: [
                ...rows.slice(0, 4),
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_voice_panel")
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

    if (interaction.isStringSelectMenu() && id.startsWith("admin_voice_lock_select")) {
        await interaction.deferUpdate();
        const config = await getBotConfig();
        const viewRoles = config.voiceViewRoleIds || [];
        const botMember = interaction.guild.members.me;
        const lockedNames = [];
        const failedNames = [];

        for (const chId of interaction.values) {
            const channel = await interaction.guild.channels.fetch(chId).catch(() => null);
            if (!channel) continue;

            const botPerms = botMember ? channel.permissionsFor(botMember) : null;
            if (!botPerms?.has(PermissionFlagsBits.ManageChannels) && !botPerms?.has(PermissionFlagsBits.ManageRoles)) {
                failedNames.push(`<#${chId}> (البوت ناقصه صلاحية Manage Channels / Manage Roles)`);
                continue;
            }

            const everyoneOverwrite = channel.permissionOverwrites.cache.get(interaction.guild.id);
            let prevConnect = null;
            if (everyoneOverwrite) {
                if (everyoneOverwrite.allow.has(PermissionFlagsBits.Connect)) prevConnect = true;
                else if (everyoneOverwrite.deny.has(PermissionFlagsBits.Connect)) prevConnect = false;
            }

            try {
                // قفل الدخول على @everyone مع إبقاء المتواجدين بالداخل
                await channel.permissionOverwrites.edit(
                    interaction.guild.id,
                    { Connect: false },
                    { reason: `Voice locked by ${interaction.user.username}` }
                );

                // قفل أي رول كان عنده Connect: true صريح جوه الفويس عشان القفل يشتغل على الكل
                const prevRoleConnects = [];
                const botHighest = botMember?.roles?.highest?.position ?? 0;

                for (const ow of channel.permissionOverwrites.cache.values()) {
                    if (ow.type !== OverwriteType.Role || ow.id === interaction.guild.id) continue;
                    if (!ow.allow.has(PermissionFlagsBits.Connect)) continue;

                    const role = interaction.guild.roles.cache.get(ow.id);
                    if (role && (role.managed || role.position >= botHighest)) continue;

                    await channel.permissionOverwrites
                        .edit(ow.id, { Connect: false }, { reason: `Voice locked by ${interaction.user.username}` })
                        .then(() => {
                            prevRoleConnects.push({ targetId: ow.id, prevConnect: true });
                        })
                        .catch(() => null);
                }

                // إعطاء ViewChannel للرولات المحددة إن وجدت
                for (const roleId of viewRoles) {
                    await channel.permissionOverwrites
                        .edit(roleId, { ViewChannel: true })
                        .catch(() => null);
                }

                await LockedVoiceChannel.findOneAndUpdate(
                    { channelId: chId },
                    {
                        channelId: chId,
                        guildId: interaction.guild.id,
                        channelName: channel.name,
                        lockedBy: interaction.user.id,
                        prevEveryoneConnect: prevConnect,
                        prevRoleConnects,
                        lockedAt: new Date()
                    },
                    { upsert: true, new: true }
                );

                lockedNames.push(`<#${chId}>`);
            } catch (err) {
                console.error("❌ Voice Lock Error:", err.message);
                failedNames.push(`<#${chId}> (${err.message})`);
            }
        }

        if (lockedNames.length) {
            sendBotLog(interaction.client, {
                color: 0xE74C3C,
                title: "🔒 قفل فويسات",
                description: `قفل <@${interaction.user.id}> الفويسات التالية: ${lockedNames.join("، ")}`
            }).catch(() => null);
        }

        if (failedNames.length) {
            await interaction.editReply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xE74C3C)
                        .setTitle("⚠️ تعذر قفل بعض الفويسات")
                        .setDescription(
                            (lockedNames.length ? `✅ **تم قفل:** ${lockedNames.join("، ")}\n\n` : "") +
                            `❌ **فشل:**\n${failedNames.join("\n")}`
                        )
                ],
                components: [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId("admin_voice_panel")
                            .setLabel("⬅️ رجوع لإدارة الفويسات")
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

        await interaction.editReply(await buildVoiceDashboardView(interaction.guild));
        return true;
    }

    // 2) قائمة فتح فويس (تظهر فقط الفويسات المقفولة عن طريق البوت)
    if (interaction.isButton() && id === "admin_voice_unlock_menu") {
        await interaction.deferUpdate();

        const lockedDocs = await LockedVoiceChannel.find({ guildId: interaction.guild.id }).lean();
        if (!lockedDocs.length) {
            await interaction.editReply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0x2ECC71)
                        .setTitle("🔓 فتح فويس")
                        .setDescription("لا توجد فويسات مقفولة عن طريق البوت حاليًا.")
                ],
                components: [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId("admin_voice_panel")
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

        const voiceChannels = [];
        for (const doc of lockedDocs) {
            const ch = await interaction.guild.channels.fetch(doc.channelId).catch(() => null);
            if (!ch) {
                await LockedVoiceChannel.deleteOne({ channelId: doc.channelId }).catch(() => null);
                continue;
            }

            const everyoneOverwrite = ch.permissionOverwrites?.cache?.get(interaction.guild.id);
            const isStillLocked = everyoneOverwrite?.deny?.has(PermissionFlagsBits.Connect) ?? false;
            if (!isStillLocked) {
                // اتفتح يدويًا من ديسكورد -> نشيله تلقائيًا من القائمة
                await LockedVoiceChannel.deleteOne({ channelId: doc.channelId }).catch(() => null);
                continue;
            }

            voiceChannels.push(ch);
        }

        if (!voiceChannels.length) {
            await interaction.editReply(await buildVoiceDashboardView(interaction.guild));
            return true;
        }

        const rows = buildVoiceSelectRows(
            voiceChannels,
            "admin_voice_unlock_select",
            "اختر الفويسات المقفولة بالبوت لفتحها"
        );

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x2ECC71)
                    .setTitle("🔓 فتح فويس")
                    .setDescription("تظهر هنا **فقط الفويسات المقفولة عن طريق البوت**:")
            ],
            components: [
                ...rows.slice(0, 4),
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_voice_panel")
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

    if (interaction.isStringSelectMenu() && id.startsWith("admin_voice_unlock_select")) {
        await interaction.deferUpdate();
        const unlockedNames = [];
        const failedNames = [];

        for (const chId of interaction.values) {
            const doc = await LockedVoiceChannel.findOne({ channelId: chId }).lean();
            const channel = await interaction.guild.channels.fetch(chId).catch(() => null);

            if (channel) {
                try {
                    const restoreVal = doc?.prevEveryoneConnect === true ? true : null;
                    await channel.permissionOverwrites.edit(
                        interaction.guild.id,
                        { Connect: restoreVal },
                        { reason: `Voice unlocked by ${interaction.user.username}` }
                    );

                    // استرجاع صلاحيات Connect للرولات اللي كانت مفتوحة قبل القفل
                    if (Array.isArray(doc?.prevRoleConnects)) {
                        for (const entry of doc.prevRoleConnects) {
                            if (!entry?.targetId) continue;
                            await channel.permissionOverwrites
                                .edit(
                                    entry.targetId,
                                    { Connect: entry.prevConnect ? true : null },
                                    { reason: `Voice unlocked by ${interaction.user.username}` }
                                )
                                .catch(() => null);
                        }
                    }

                    unlockedNames.push(`<#${chId}>`);
                    await LockedVoiceChannel.deleteOne({ channelId: chId }).catch(() => null);
                } catch (err) {
                    console.error("❌ Voice Unlock Error:", err.message);
                    failedNames.push(`<#${chId}> (${err.message})`);
                }
            } else {
                await LockedVoiceChannel.deleteOne({ channelId: chId }).catch(() => null);
            }
        }

        if (unlockedNames.length) {
            sendBotLog(interaction.client, {
                color: 0x2ECC71,
                title: "🔓 فتح فويسات",
                description: `فتح <@${interaction.user.id}> الفويسات التالية: ${unlockedNames.join("، ")}`
            }).catch(() => null);
        }

        if (failedNames.length) {
            await interaction.editReply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xE74C3C)
                        .setTitle("⚠️ تعذر فتح بعض الفويسات")
                        .setDescription(
                            (unlockedNames.length ? `✅ **تم فتح:** ${unlockedNames.join("، ")}\n\n` : "") +
                            `❌ **فشل:**\n${failedNames.join("\n")}`
                        )
                ],
                components: [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId("admin_voice_panel")
                            .setLabel("⬅️ رجوع لإدارة الفويسات")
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

        await interaction.editReply(await buildVoiceDashboardView(interaction.guild));
        return true;
    }

    // 3) تحديد رولات الرؤية (ViewChannel)
    if (interaction.isButton() && id === "admin_voice_view_roles") {
        const select = new RoleSelectMenuBuilder()
            .setCustomId("admin_voice_view_roles_save")
            .setPlaceholder("اختر الرولات المسموح لها برؤية الفويسات (View Channel)")
            .setMinValues(1)
            .setMaxValues(10);

        await interaction.update({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x4B0082)
                    .setTitle("👁️ تحديد رولات الرؤية (View Channel)")
                    .setDescription("اختر الرولات التي تحصل على صلاحية رؤية الفويسات:")
            ],
            components: [
                new ActionRowBuilder().addComponents(select),
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_voice_panel")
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

    if (interaction.isRoleSelectMenu() && id === "admin_voice_view_roles_save") {
        await BotConfig.findOneAndUpdate(
            { key: "main" },
            { $set: { voiceViewRoleIds: interaction.values } },
            { upsert: true }
        );
        invalidateBotConfigCache();

        await interaction.update(await buildVoiceDashboardView(interaction.guild));
        return true;
    }

    // 4) فتح الرؤية (ViewChannel) يدويًا من البوت لفويس معين للرولات المحددة
    if (interaction.isButton() && id === "admin_voice_apply_view") {
        const config = await getBotConfig();
        const viewRoles = config.voiceViewRoleIds || [];
        if (!viewRoles.length) {
            await interaction.update({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xF39C12)
                        .setTitle("⚠️ لا توجد رولات محددة")
                        .setDescription("اضغط أولاً على **👁️ تحديد رولات الرؤية** لاختيار الرولات.")
                ],
                components: [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId("admin_voice_panel")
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

        await interaction.deferUpdate();
        const fetched = await interaction.guild.channels.fetch().catch(() => interaction.guild.channels.cache);
        const voices = [...fetched.values()]
            .filter(
                (c) =>
                    c &&
                    (c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice)
            )
            .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0));

        const rows = buildVoiceSelectRows(
            voices,
            "admin_voice_apply_view_select",
            "اختر الفويس لفتح الرؤية (View Channel) للرولات المحددة"
        );

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x4B0082)
                    .setTitle("✨ فتح الرؤية (View Channel) لفويس")
                    .setDescription(
                        `سيتم منح صلاحية \`ViewChannel\` للرولات: ${viewRoles.map((r) => `<@&${r}>`).join("، ")}`
                    )
            ],
            components: [
                ...rows.slice(0, 4),
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("admin_voice_panel")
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

    if (interaction.isStringSelectMenu() && id.startsWith("admin_voice_apply_view_select")) {
        await interaction.deferUpdate();
        const config = await getBotConfig();
        const viewRoles = config.voiceViewRoleIds || [];
        const updatedNames = [];

        for (const chId of interaction.values) {
            const channel = await interaction.guild.channels.fetch(chId).catch(() => null);
            if (!channel) continue;
            for (const roleId of viewRoles) {
                await channel.permissionOverwrites
                    .edit(roleId, { ViewChannel: true })
                    .catch(() => null);
            }
            updatedNames.push(`<#${chId}>`);
        }

        sendBotLog(interaction.client, {
            title: "👁️ فتح رؤية فويسات",
            description: `منح <@${interaction.user.id}> صلاحية ViewChannel للرولات المحددة على: ${updatedNames.join("، ")}`
        }).catch(() => null);

        await interaction.editReply(await buildVoiceDashboardView(interaction.guild));
        return true;
    }

    return false;
}

module.exports = {
    handleVoiceInteraction
};
