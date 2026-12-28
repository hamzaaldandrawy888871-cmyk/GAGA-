const {
    SlashCommandBuilder,
    MessageFlags
} = require("discord.js");

const { getUserPermissions } = require("../utils/permissions");
const {
    sendChannelMessage,
    logSentMessage
} = require("../utils/messaging");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("say")
        .setDescription("إرسال رسالة احترافية بالبوت في نفس الروم (مع عنوان وصورة ومنشن اختياري)")
        .addStringOption((option) =>
            option
                .setName("message")
                .setDescription("نص الرسالة (يمكن استخدام \\n لسطر جديد - اختياري لو بعت صورة/ملف)")
                .setRequired(false)
                .setMaxLength(2000)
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
        .addAttachmentOption((option) =>
            option
                .setName("file")
                .setDescription("ملف مرفق مع الرسالة (PDF / ZIP / فيديو / أي ملف - اختياري)")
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
                .setDescription("إرسال منشن حقيقي مع الرسالة (اختياري)")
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
        .addIntegerOption((option) =>
            option
                .setName("delete_after")
                .setDescription("حذف الرسالة تلقائياً بعد وقت محدد (اختياري)")
                .setRequired(false)
                .addChoices(
                    { name: "10 ثواني", value: 10 },
                    { name: "30 ثانية", value: 30 },
                    { name: "دقيقة واحدة", value: 60 },
                    { name: "5 دقائق", value: 300 },
                    { name: "10 دقائق", value: 600 },
                    { name: "15 دقيقة", value: 900 },
                    { name: "30 دقيقة", value: 1800 },
                    { name: "ساعة واحدة", value: 3600 },
                    { name: "3 ساعات", value: 10800 },
                    { name: "6 ساعات", value: 21600 },
                    { name: "12 ساعة", value: 43200 },
                    { name: "24 ساعة (يوم)", value: 86400 }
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

        const message = interaction.options.getString("message")?.trim() || "";
        const title = interaction.options.getString("title")?.trim() || null;
        const attachment = interaction.options.getAttachment("image");
        const fileAttachment = interaction.options.getAttachment("file");
        const imageUrl =
            attachment?.url ||
            interaction.options.getString("image_url")?.trim() ||
            null;
        const fileUrls = fileAttachment?.url ? [fileAttachment.url] : [];
        const mentionRole = interaction.options.getRole("mention_role");
        const mentionChoice = interaction.options.getString("mention") || null;
        const mention = mentionRole ? `<@&${mentionRole.id}>` : mentionChoice;
        const style = interaction.options.getString("style") || "normal";
        const deleteAfterSeconds = interaction.options.getInteger("delete_after") || 0;

        if (!message && !imageUrl && !fileUrls.length) {
            return interaction.reply({
                content: "❌ لا يمكن إرسال رسالة فارغة.",
                flags: MessageFlags.Ephemeral
            });
        }

        const channel = interaction.channel;
        if (!channel || !channel.isTextBased()) {
            return interaction.reply({
                content: "❌ لا يمكن الإرسال في هذا الروم.",
                flags: MessageFlags.Ephemeral
            });
        }

        try {
            const sentMessage = await sendChannelMessage(channel, message, { title, imageUrl, fileUrls, mention, style });

            if (deleteAfterSeconds > 0 && sentMessage?.delete) {
                const timer = setTimeout(() => {
                    sentMessage.delete().catch(() => {});
                }, deleteAfterSeconds * 1000);
                if (typeof timer.unref === "function") timer.unref();
            }

            await logSentMessage({
                senderId: interaction.user.id,
                senderUsername: interaction.user.username,
                targetType: "channel",
                targetId: channel.id,
                targetLabel: channel.name,
                content: message || "📎 مرفق صورة/ملف"
            });

            const durationLabel =
                deleteAfterSeconds >= 3600
                    ? `${deleteAfterSeconds / 3600} ساعة`
                    : deleteAfterSeconds >= 60
                        ? `${deleteAfterSeconds / 60} دقيقة`
                        : `${deleteAfterSeconds} ثانية`;

            return interaction.reply({
                content: deleteAfterSeconds > 0
                    ? `✅ تم الإرسال. (سيتم حذف الرسالة تلقائياً بعد ${durationLabel})`
                    : "✅ تم الإرسال.",
                flags: MessageFlags.Ephemeral
            });
        } catch (error) {
            console.error("❌ /say Error:", error);
            return interaction.reply({
                content:
                    "❌ لم أستطع إرسال الرسالة هنا.\nتأكد أن البوت لديه صلاحية إرسال الرسائل في هذا الروم.",
                flags: MessageFlags.Ephemeral
            });
        }
    }
};
