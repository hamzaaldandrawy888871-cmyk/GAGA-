const {
    Events,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");
const { fetchGuildMembers } = require("../utils/guildCache");
const { resolveInviterForMember } = require("../utils/inviteTracker");
const { sendBotLog } = require("../utils/logChannel");
const { syncSingleMemberWithDiscord } = require("../utils/taskForm");
const { applyBotBranding, attachLogoToPayload } = require("../utils/branding");

module.exports = {
    name: Events.GuildMemberAdd,

    async execute(member) {
        try {
            fetchGuildMembers(member.guild);

            const inviteInfo = await resolveInviterForMember(member.guild);
            const inviterText = inviteInfo?.inviterId
                ? `<@${inviteInfo.inviterId}> (كود: \`${inviteInfo.code}\`)`
                : "غير معروف (رابط مخصص أو دعوة مؤقتة)";

            console.log(
                `🆕 عضو جديد دخل: ${member.user.username} (${member.user.id}) | بواسطة: ${inviteInfo?.inviterTag || "غير معروف"}`
            );

            // لو العضو دخل ومعاه رول الفكهاني مباشرة، يتضاف للفورم تلقائيًا
            syncSingleMemberWithDiscord(member, member.client).catch(() => null);

            // تسجيل الدخول في روم اللوج مع معرفة مين دخّله
            sendBotLog(member.client, {
                color: 0x2ECC71,
                title: "🆕 عضو جديد انضم للسيرفر",
                description:
                    `👤 **العضو:** ${member.user} (${member.user.username})\n` +
                    `🤝 **تمت دعوته بواسطة:** ${inviterText}\n` +
                    `👥 **ترتيبه بالسيرفر:** #${member.guild.memberCount}`,
                thumbnail: member.user.displayAvatarURL({ size: 256 })
            }).catch(() => null);

            const notifyChannelId = process.env.NEW_MEMBER_CHANNEL_ID;
            if (!notifyChannelId) return;

            const channel = await member.guild.channels
                .fetch(notifyChannelId)
                .catch(() => null);

            if (!channel || !channel.isTextBased()) return;

            const memberAvatar = member.user.displayAvatarURL({ size: 512 });
            const bannerImage = process.env.WELCOME_BANNER_IMAGE_URL || null;
            const joinedTs = Math.floor(Date.now() / 1000);

            const embed = new EmbedBuilder()
                .setColor(0x4B0082)
                .setAuthor({
                    name: `${member.user.username} • عضو جديد`,
                    iconURL: memberAvatar
                })
                .setThumbnail(memberAvatar)
                .setTitle("🎉 أهلاً وسهلاً بيك في عصابة Elfaklhany Gang")
                .setDescription(
                    `👋 نورت السيرفر يا ${member.user}، انضميت لأقوى عصابة في السيرفر!\n\n` +
                    `📜 **الخطوة 1:** اقرأ القوانين ووافق عليها عشان تبقى جاهز.\n` +
                    `📝 **الخطوة 2:** اضغط زر **التقديم على العصابة** لبدء رحلة انضمامك.`
                )
                .addFields(
                    {
                        name: "🤝 تمت دعوته بواسطة",
                        value: inviteInfo?.inviterId ? `<@${inviteInfo.inviterId}>` : "دعوة مباشرة",
                        inline: true
                    },
                    {
                        name: "👥 رقم العضو",
                        value: `#${member.guild.memberCount}`,
                        inline: true
                    },
                    {
                        name: "🕒 وقت الانضمام",
                        value: `<t:${joinedTs}:R>`,
                        inline: true
                    }
                )
                .setTimestamp();
            applyBotBranding(embed, { footerText: "Elfaklhany Gang • Welcome System" });

            if (bannerImage) {
                embed.setImage(bannerImage);
            }

            const rulesChannelId = process.env.RULES_CHANNEL_ID;
            const applyChannelId = process.env.APPLY_CHANNEL_ID;

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setLabel("القوانين")
                    .setEmoji("📜")
                    .setStyle(ButtonStyle.Link)
                    .setURL(
                        rulesChannelId
                            ? `https://discord.com/channels/${member.guild.id}/${rulesChannelId}`
                            : `https://discord.com/channels/${member.guild.id}`
                    ),
                new ButtonBuilder()
                    .setLabel("التقديم على العصابة")
                    .setEmoji("📝")
                    .setStyle(ButtonStyle.Link)
                    .setURL(
                        applyChannelId
                            ? `https://discord.com/channels/${member.guild.id}/${applyChannelId}`
                            : `https://discord.com/channels/${member.guild.id}`
                    )
            );

            await channel.send(
                attachLogoToPayload({
                    content: `🎉 رحّبوا بـ ${member.user} معنا في **Elfaklhany Gang**!`,
                    embeds: [embed],
                    components: [row]
                })
            );

            // إعطاء الأوتو رول تلقائيًا للعضو الجديد بعد الترحيب
            const autoRoleId = (process.env.AUTO_ROLE_ID || "").trim();
            if (autoRoleId && !member.user.bot && !member.roles.cache.has(autoRoleId)) {
                await member.roles
                    .add(autoRoleId, "Auto Role عند دخول السيرفر")
                    .then(() => {
                        sendBotLog(member.client, {
                            title: "🎖️ إعطاء أوتو رول",
                            description: `تم إعطاء رول <@&${autoRoleId}> تلقائيًا للعضو ${member.user} بعد الترحيب.`
                        }).catch(() => null);
                    })
                    .catch((err) => {
                        console.error("❌ Auto Role Error:", err.message);
                    });
            }
        } catch (error) {
            console.error("❌ GuildMemberAdd Error:", error);
        }
    }
};
