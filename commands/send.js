const {
    SlashCommandBuilder,
    MessageFlags
} = require("discord.js");

const { getUserPermissions } = require("../utils/permissions");
const {
    sendDirectMessageWithFallback,
    sendChannelMessage,
    logSentMessage
} = require("../utils/messaging");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("send")
        .setDescription("إرسال رسالة بواسطة البوت (خاص أو روم مع عنوان وصورة)")
        .addStringOption((option) =>
            option
                .setName("type")
                .setDescription("نوع الإرسال")
                .setRequired(true)
                .addChoices(
                    { name: "📨 رسالة خاصة", value: "private" },
                    { name: "💬 إرسال في روم", value: "channel" }
                )
        )
        .addStringOption((option) =>
            option
                .setName("message")
                .setDescription("نص الرسالة (يمكن استخدام \\n لسطر جديد)")
                .setRequired(true)
                .setMaxLength(2000)
        )
        .addUserOption((option) =>
            option
                .setName("user")
                .setDescription("الشخص الذي ستصل إليه الرسالة الخاصة")
                .setRequired(false)
        )
        .addChannelOption((option) =>
            option
                .setName("channel")
                .setDescription("الروم الذي سيتم إرسال الرسالة فيه")
                .setRequired(false)
        )
        .addStringOption((option) =>
            option
                .setName("title")
                .setDescription("عنوان الرسالة (اختياري)")
                .setRequired(false)
                .setMaxLength(200)
        )
        .addAttachmentOption((option) =>
            option
                .setName("image")
                .setDescription("صورة مرفقة مع الرسالة (اختياري)")
                .setRequired(false)
        )
        .addStringOption((option) =>
            option
                .setName("image_url")
                .setDescription("أو رابط صورة مباشر (اختياري)")
                .setRequired(false)
                .setMaxLength(500)
        )
        .addStringOption((option) =>
            option
                .setName("mention")
                .setDescription("منشن حقيقي في الروم (اختياري)")
                .setRequired(false)
                .addChoices(
                    { name: "@everyone", value: "@everyone" },
                    { name: "@here", value: "@here" }
                )
        )
        .addRoleOption((option) =>
            option
                .setName("mention_role")
                .setDescription("منشن لرول معين (اختياري)")
                .setRequired(false)
        )
        .addStringOption((option) =>
            option
                .setName("style")
                .setDescription("شكل الرسالة (الافتراضي: نص طبيعي واضح بدون بوكس)")
                .setRequired(false)
                .addChoices(
                    { name: "نص طبيعي واضح (الافتراضي)", value: "normal" },
                    { name: "إيمبد (بوكس بنفسجي)", value: "embed" }
                )
        )
        .setDefaultMemberPermissions(null),

    async execute(interaction) {
        const perms = await getUserPermissions(interaction);
        if (!perms.canSendMessages) {
            return interaction.reply({
                content: "❌ ليس لديك صلاحية استخدام هذا الأمر.",
                flags: MessageFlags.Ephemeral
            });
        }

        const type = interaction.options.getString("type");
        const message = interaction.options.getString("message").trim();
        const user = interaction.options.getUser("user");
        const channel = interaction.options.getChannel("channel");
        const title = interaction.options.getString("title")?.trim() || null;
        const attachment = interaction.options.getAttachment("image");
        const imageUrl =
            attachment?.url ||
            interaction.options.getString("image_url")?.trim() ||
            null;
        const mentionRole = interaction.options.getRole("mention_role");
        const mentionChoice = interaction.options.getString("mention") || null;
        const mention = mentionRole ? `<@&${mentionRole.id}>` : mentionChoice;
        const style = interaction.options.getString("style") || "normal";

        if (!message) {
            return interaction.reply({
                content: "❌ لا يمكن إرسال رسالة فارغة.",
                flags: MessageFlags.Ephemeral
            });
        }

        if (type === "private") {
            if (!user) {
                return interaction.reply({
                    content: "❌ يجب اختيار الشخص لإرسال رسالة خاصة له.",
                    flags: MessageFlags.Ephemeral
                });
            }

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            const result = await sendDirectMessageWithFallback(
                interaction.client,
                user.id,
                message,
                { title, imageUrl }
            );

            if (!result.delivered) {
                return interaction.editReply({
                    content:
                        `❌ لم أستطع إرسال الرسالة إلى ${user}.\n` +
                        "الرسائل الخاصة مغلقة لديه، ولا يوجد روم احتياطي متحدد في إعدادات البوت (`DM_FALLBACK_CHANNEL_ID`)."
                });
            }

            await logSentMessage({
                senderId: interaction.user.id,
                senderUsername: interaction.user.username,
                targetType: "dm",
                targetId: user.id,
                targetLabel: user.username,
                content: message
            });

            if (result.viaFallback) {
                return interaction.editReply({
                    content: `⚠️ الرسائل الخاصة مغلقة لدى ${user}، فتم إرسال الرسالة له في روم الاحتياط.`
                });
            }

            return interaction.editReply({
                content: `✅ تم إرسال الرسالة الخاصة إلى ${user}.`
            });
        }

        if (type === "channel") {
            if (!channel) {
                return interaction.reply({
                    content: "❌ يجب اختيار الروم الذي تريد إرسال الرسالة فيه.",
                    flags: MessageFlags.Ephemeral
                });
            }

            if (!channel.isTextBased()) {
                return interaction.reply({
                    content: "❌ يجب اختيار روم كتابة.",
                    flags: MessageFlags.Ephemeral
                });
            }

            try {
                await sendChannelMessage(channel, message, { title, imageUrl, mention, style });

                await logSentMessage({
                    senderId: interaction.user.id,
                    senderUsername: interaction.user.username,
                    targetType: "channel",
                    targetId: channel.id,
                    targetLabel: channel.name,
                    content: message
                });

                return interaction.reply({
                    content: `✅ تم إرسال الرسالة في ${channel}.`,
                    flags: MessageFlags.Ephemeral
                });
            } catch (error) {
                console.error("❌ /send Channel Error:", error);
                return interaction.reply({
                    content:
                        "❌ لم أستطع إرسال الرسالة في هذا الروم.\nتأكد أن البوت لديه صلاحية إرسال الرسائل.",
                    flags: MessageFlags.Ephemeral
                });
            }
        }

        return interaction.reply({
            content: "❌ نوع الإرسال غير صحيح.",
            flags: MessageFlags.Ephemeral
        });
    }
};
