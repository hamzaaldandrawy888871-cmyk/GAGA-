const {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    AttachmentBuilder,
    MessageFlags
} = require("discord.js");

const LaundryRequest = require("../../database/models/LaundryRequest");
const { getBotConfig } = require("../../utils/permissions");
const {
    getLaundryConfig,
    calculateLaundryBreakdown,
    renderLaundryPreviewCardBuffer
} = require("../../utils/laundryForm");
const { sendDirectMessageWithFallback } = require("../../utils/messaging");
const { logWebFormUsage } = require("../../utils/webAuditLog");

async function handleLaundryInteraction(interaction) {
    const id = interaction.customId || "";

    if (interaction.isButton() && id.startsWith("laundry_open_")) {
        const tierId = id.slice("laundry_open_".length);
        const config = await getLaundryConfig();
        if (config.isOpen === false) {
            await interaction.reply({
                content: `🔴 **طلبات غسيل الأموال مغلقة حاليًا.**\n${config.statusNote || ""}`.trim(),
                flags: MessageFlags.Ephemeral
            });
            return true;
        }
        const tier = (config.tiers || []).find((t) => t.tierId === tierId);
        if (!tier) {
            await interaction.reply({
                content: "❌ هذه النسبة غير متاحة حاليًا.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const redUnit = Number(tier.redPerUnit) || Number(tier.unitAmount) || 7500;
        const greenUnit = Number(tier.greenPerUnit) || Math.floor(redUnit * ((Number(tier.pct) || 87) / 100));

        const modal = new ModalBuilder()
            .setCustomId(`laundry_calc_${tierId}`)
            .setTitle(`🧼 ${tier.label}`.slice(0, 45));

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("laundry_dirty_amount")
                    .setLabel(`أدخل المبلغ الأحمر (كل ${redUnit.toLocaleString()} = ${greenUnit.toLocaleString()} أخضر)`)
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder(`مثال: ${redUnit}`)
                    .setRequired(true)
            )
        );

        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id.startsWith("laundry_calc_")) {
        const tierId = id.slice("laundry_calc_".length);
        const raw = interaction.fields.getTextInputValue("laundry_dirty_amount").replace(/,/g, "").trim();
        const dirtyAmount = Number(raw);
        if (!Number.isFinite(dirtyAmount) || dirtyAmount < 100) {
            await interaction.reply({
                content: "❌ أدخل مبلغًا صحيحًا لا يقل عن 100.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const config = await getLaundryConfig();
        const tier = (config.tiers || []).find((t) => t.tierId === tierId);
        if (!tier) {
            await interaction.editReply({ content: "❌ هذه النسبة غير متاحة حاليًا." });
            return true;
        }

        const calc = calculateLaundryBreakdown(dirtyAmount, tier);
        const minAmt = Math.max(0, Number(tier.minAmount) || 0);
        const maxAmt = Math.max(0, Number(tier.maxAmount) || 0);
        if (minAmt > 0 && calc.dirtyAmount < minAmt) {
            await interaction.editReply({
                content: `❌ الحد الأدنى للغسيل في هذا المستوى هو **$${minAmt.toLocaleString()}**.`
            });
            return true;
        }
        if (maxAmt > 0 && calc.dirtyAmount > maxAmt) {
            await interaction.editReply({
                content: `❌ الحد الأقصى للغسيل في هذا المستوى هو **$${maxAmt.toLocaleString()}**.`
            });
            return true;
        }

        const memberName = interaction.member?.displayName || interaction.user.username;
        const cardBuf = await renderLaundryPreviewCardBuffer(calc, tier, memberName);
        const attachment = new AttachmentBuilder(cardBuf, { name: `laundry_preview_${tierId}.png` });

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`laundry_send_${tierId}_${calc.dirtyAmount}`)
                .setLabel("📤 إرسال الطلب للإدارة للاستلام")
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId(`laundry_open_${tierId}`)
                .setLabel("🔄 تعديل المبلغ")
                .setStyle(ButtonStyle.Secondary)
        );

        await interaction.editReply({
            files: [attachment],
            components: [row]
        });
        logWebFormUsage(
            interaction,
            "laundry_form_use",
            `استخدم فورم الغسيل (${tier.label}) — مبلغ: $${calc.dirtyAmount.toLocaleString()} (صافي: $${calc.cleanAmount.toLocaleString()})`
        );
        return true;
    }

    if (interaction.isButton() && id.startsWith("laundry_send_")) {
        const rest = id.slice("laundry_send_".length);
        const lastIdx = rest.lastIndexOf("_");
        const tierId = rest.slice(0, lastIdx);
        const dirtyAmount = Number(rest.slice(lastIdx + 1));

        await interaction.deferUpdate();

        const [config, botConfig] = await Promise.all([getLaundryConfig(), getBotConfig()]);
        if (config.isOpen === false) {
            await interaction.editReply({
                content: `🔴 **طلبات غسيل الأموال مغلقة حاليًا.**\n${config.statusNote || ""}`.trim(),
                files: [],
                attachments: [],
                components: []
            });
            return true;
        }

        const tier = (config.tiers || []).find((t) => t.tierId === tierId);
        if (!tier) {
            await interaction.editReply({ content: "❌ هذه النسبة غير متاحة حاليًا.", files: [], attachments: [], components: [] });
            return true;
        }

        const calc = calculateLaundryBreakdown(dirtyAmount, tier);
        const displayName = interaction.member?.displayName || interaction.user.username;

        await LaundryRequest.create({
            userId: interaction.user.id,
            username: displayName,
            dirtyAmount: calc.dirtyAmount,
            tierId: tier.tierId,
            tierLabel: tier.label,
            pct: calc.pct,
            cleanAmount: calc.cleanAmount,
            unitAmount: calc.unitAmount,
            washCount: calc.washCount,
            materials: calc.materials.map(({ name, qty }) => ({ name, qty })),
            materialsSummary: calc.materialsSummary,
            status: "pending"
        });

        const notifyIds = Array.isArray(botConfig?.laundryNotifyUserIds)
            ? botConfig.laundryNotifyUserIds.filter(Boolean)
            : [];

        const dmText =
            `## 🧼 طلب غسيل أموال جديد\n\n` +
            `👤 **العضو:** ${displayName} (<@${interaction.user.id}>)\n` +
            `🔴 **المبلغ غير المغسول:** $${calc.dirtyAmount.toLocaleString()}\n` +
            `🟢 **الصافي الأخضر:** $${calc.cleanAmount.toLocaleString()} (${calc.pct}%)\n` +
            `🔢 **عدد الغسلات:** ${calc.washCount} غسلة\n` +
            `📦 **الموارد المطلوبة:** ${calc.materialsSummary}\n\n` +
            `🌐 افتح **لوحة الويب ← 🧼 غسيل الأموال** للموافقة واستلام المبلغ.`;

        for (const uid of notifyIds) {
            await sendDirectMessageWithFallback(interaction.client, uid, dmText).catch(() => null);
        }

        await interaction.editReply({
            content:
                `✅ **تم إرسال طلب غسيل الأموال للإدارة بنجاح!**\n` +
                `🔴 المبلغ الأحمر: **$${calc.dirtyAmount.toLocaleString()}** ← 🟢 الصافي الأخضر: **$${calc.cleanAmount.toLocaleString()}** (${calc.washCount} غسلة)\n` +
                `📦 الموارد المطلوبة: **${calc.materialsSummary}**`,
            files: [],
            attachments: [],
            components: []
        });
        return true;
    }

    return false;
}

module.exports = {
    handleLaundryInteraction
};
