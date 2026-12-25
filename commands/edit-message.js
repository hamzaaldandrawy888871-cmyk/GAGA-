const {
    SlashCommandBuilder,
    MessageFlags
} = require("discord.js");

const { getUserPermissions } = require("../utils/permissions");
const { buildBotMessagePayload } = require("../utils/messaging");
const { sendBotLog } = require("../utils/logChannel");

function parseMessageReference(input, fallbackChannelId) {
    const trimmed = String(input || "").trim();
    const linkMatch = trimmed.match(/discord\.com\/channels\/\d+\/(\d+)\/(\d+)/);
    if (linkMatch) {
        return { channelId: linkMatch[1], messageId: linkMatch[2] };
    }
    const idMatch = trimmed.match(/^\d{17,20}$/);
    if (idMatch) {
        return { channelId: fallbackChannelId, messageId: idMatch[0] };
    }
    return null;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("edit-message")
        .setDescription("تعديل رسالة بعتها البوت سابقًا (/say أو /send) بدون ما تمسحها")
        .addStringOption((option) =>
            option
                .setName("message_id")
                .setDescription("آي دي الرسالة (Message ID) أو رابط الرسالة (Copy Message Link)")
                .setRequired(true)
                .setMaxLength(200)
        )
        .addStringOption((option) =>
            option
                .setName("new_message")
                .setDescription("النص الجديد للرسالة (استخدم \\n لسطر جديد)")
                .setRequired(true)
                .setMaxLength(2000)
        )
        .addChannelOption((option) =>
            option
                .setName("channel")
                .setDescription("الروم الموجود فيه الرسالة (الافتراضي: الروم الحالي)")
                .setRequired(false)
        )
        .addStringOption((option) =>
            option
                .setName("title")
                .setDescription("عنوان جديد (اختياري)")
                .setRequired(false)
                .setMaxLength(200)
        )
        .addAttachmentOption((option) =>
            option
                .setName("image")
                .setDescription("صورة جديدة (اختياري)")
                .setRequired(false)
        )
        .addAttachmentOption((option) =>
            option
                .setName("file")
                .setDescription("ملف مرفق جديد (اختياري)")
                .setRequired(false)
        )
        .addStringOption((option) =>
            option
                .setName("mention")
                .setDescription("منشن حقيقي (اختياري)")
                .setRequired(false)
                .addChoices(
                    { name: "@everyone", value: "@everyone" },
                    { name: "@here", value: "@here" }
                )
        )
        .addStringOption((option) =>
            option
                .setName("style")
                .setDescription("شكل الرسالة (اختياري)")
                .setRequired(false)
                .addChoices(
                    { name: "نص طبيعي واضح", value: "normal" },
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

        const rawRef = interaction.options.getString("message_id");
        const chosenChannel = interaction.options.getChannel("channel");
        const newMessage = interaction.options.getString("new_message").trim();
        const title = interaction.options.getString("title")?.trim() || null;
        const imageAttachment = interaction.options.getAttachment("image");
        const fileAttachment = interaction.options.getAttachment("file");
        const mention = interaction.options.getString("mention") || null;
        const explicitStyle = interaction.options.getString("style");

        const parsed = parseMessageReference(
            rawRef,
            chosenChannel?.id || interaction.channelId
        );

        if (!parsed) {
            return interaction.reply({
                content: "❌ آي دي الرسالة أو رابط الرسالة غير صحيح.",
                flags: MessageFlags.Ephemeral
            });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const targetChannel = await interaction.client.channels
            .fetch(parsed.channelId)
            .catch(() => null);

        if (!targetChannel || !targetChannel.isTextBased()) {
            return interaction.editReply("❌ تعذر الوصول للروم المحدد.");
        }

        const msg = await targetChannel.messages
            .fetch(parsed.messageId)
            .catch(() => null);

        if (!msg) {
            return interaction.editReply("❌ لم يتم العثور على هذه الرسالة في الروم.");
        }

        if (msg.author?.id !== interaction.client.user.id) {
            return interaction.editReply("❌ لا يمكن تعديل رسائل أعضاء آخرين — يمكن تعديل رسائل البوت فقط.");
        }

        const style = explicitStyle || (msg.embeds?.length > 0 ? "embed" : "normal");
        const imageUrl = imageAttachment?.url || null;
        const fileUrls = fileAttachment?.url ? [fileAttachment.url] : [];

        const payload = buildBotMessagePayload(newMessage, {
            title,
            imageUrl,
            fileUrls,
            mention,
            style
        });

        await msg.edit({
            content: payload.content ?? null,
            embeds: payload.embeds ?? [],
            ...(payload.files ? { files: payload.files } : {}),
            ...(payload.allowedMentions ? { allowedMentions: payload.allowedMentions } : {})
        });

        sendBotLog(interaction.client, {
            title: "✏️ تعديل رسالة من البوت",
            description:
                `عدّل <@${interaction.user.id}> رسالة البوت في <#${targetChannel.id}>\n` +
                `🔗 [الانتقال للرسالة](${msg.url})\n` +
                `📝 **النص الجديد:** ${newMessage.slice(0, 200)}`
        }).catch(() => null);

        return interaction.editReply(
            `✅ تم تعديل رسالة البوت بنجاح! [اضغط هنا لعرض الرسالة](${msg.url})`
        );
    }
};
