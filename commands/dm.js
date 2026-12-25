const {
    SlashCommandBuilder
} = require("discord.js");

const { isWhitelisted } = require("../utils/permissions");
const { sendDirectMessageWithFallback } = require("../utils/messaging");

// global: true = بيتسجل كأمر عام (Global) مش بس جوه السيرفر
// فبيشتغل في DM البوت كمان. ولما تستخدمه جوه السيرفر،
// قائمة اختيار الشخص بتعرض كل أعضاء السيرفر اللي بيتحدثوا
// تلقائيًا كل ما حد يدخل العصابة.
module.exports = {
    global: true,

    data: new SlashCommandBuilder()
        .setName("dm")
        .setDescription("إرسال رسالة خاصة (DM) لأي موظف")
        .setDMPermission(true)
        .addUserOption(option =>
            option
                .setName("user")
                .setDescription("الشخص اللي هيستلم الرسالة")
                .setRequired(true)
        )
        .addStringOption(option =>
            option
                .setName("message")
                .setDescription("نص الرسالة اللي هتتبعت")
                .setRequired(true)
                .setMaxLength(2000)
        ),

    async execute(interaction) {

        if (!isWhitelisted(interaction)) {
            return interaction.reply({
                content:
                    "❌ ليس لديك صلاحية استخدام هذا الأمر.",
                ephemeral: true
            });
        }

        const targetUser =
            interaction.options.getUser("user");

        const message =
            interaction.options.getString("message");

        await interaction.deferReply({
            ephemeral: true
        });

        const result =
            await sendDirectMessageWithFallback(
                interaction.client,
                targetUser.id,
                message
            );

        if (!result.delivered) {
            return interaction.editReply(
                `❌ مش عارف أبعتها لـ **${targetUser.username}** — الرسائل الخاصة مقفولة عنده.\n` +
                "حط `DM_FALLBACK_CHANNEL_ID` (ID روم احتياطي) في `.env` عشان الرسالة تُبعت جواه لو الـ DM مقفول."
            );
        }

        return interaction.editReply(
            `✅ اتسلمت الرسالة لـ **${targetUser.username}** (دي إم)${result.viaFallback ? " — عن طريق الروم الاحتياطي" : ""}:\n\n` +
            `📨 ${message}`
        );
    }
};