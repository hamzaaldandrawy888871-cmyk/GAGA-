const {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    MessageFlags
} = require("discord.js");

const CraftingItem = require("../../database/models/CraftingItem");
const { buildCraftingCardAttachment } = require("../../utils/craftingForm");
const { logWebFormUsage } = require("../../utils/webAuditLog");

function buildQuantityButtons(itemId, qty) {
    const decQty = Math.max(1, qty - 1);
    const incQty = Math.min(100, qty + 1);
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`crafting_qty_${itemId}_${decQty}`)
            .setLabel("➖ تقليل")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(qty <= 1),
        new ButtonBuilder()
            .setCustomId(`crafting_qty_${itemId}_${incQty}`)
            .setLabel("➕ زيادة")
            .setStyle(ButtonStyle.Primary)
            .setDisabled(qty >= 100),
        new ButtonBuilder()
            .setCustomId(`crafting_modal_${itemId}`)
            .setLabel("🔢 تحديد كمية")
            .setStyle(ButtonStyle.Success)
    );
}

async function renderItemReplyPayload(item, qty) {
    const attachment = await buildCraftingCardAttachment(item, qty);
    return {
        files: [attachment],
        components: [buildQuantityButtons(item.itemId, qty)]
    };
}

async function handleCraftingInteraction(interaction) {
    const id = interaction.customId || "";

    if (interaction.isStringSelectMenu() && id === "crafting_select_item") {
        const itemId = interaction.values?.[0];
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const item = await CraftingItem.findOne({ itemId }).lean();
        if (!item) {
            await interaction.editReply({
                content: "❌ هذا الصنف غير موجود حاليًا."
            });
            return true;
        }

        const payload = await renderItemReplyPayload(item, 1);
        await interaction.editReply(payload);
        logWebFormUsage(interaction, "crafting_form_use", `اختار من فورم التصنيع: ${item.name} (الكمية: 1)`);
        return true;
    }

    if (interaction.isButton() && id.startsWith("crafting_cat_")) {
        const cat = id.slice("crafting_cat_".length);
        const catTitles = {
            weapons: "🔫 أسلحة وذخيرة",
            tools: "🧰 أدوات وصناديق",
            medical: "🩹 طبي"
        };
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const list = await CraftingItem.find({ category: cat }).sort({ sortOrder: 1, name: 1 }).lean();
        if (!list.length) {
            await interaction.editReply({ content: "❌ لا توجد أصناف في هذا القسم حاليًا." });
            return true;
        }

        const menu = new StringSelectMenuBuilder()
            .setCustomId("crafting_select_item")
            .setPlaceholder(`اختر من قسم ${catTitles[cat] || cat}...`)
            .addOptions(
                list.slice(0, 25).map((it) =>
                    new StringSelectMenuOptionBuilder()
                        .setLabel(it.name.slice(0, 100))
                        .setValue(it.itemId)
                )
            );

        await interaction.editReply({
            content: `📂 **قسم ${catTitles[cat] || cat}** (${list.length} صنف):`,
            components: [new ActionRowBuilder().addComponents(menu)]
        });
        return true;
    }

    if (interaction.isButton() && id.startsWith("crafting_qty_")) {
        const rest = id.slice("crafting_qty_".length);
        const lastIdx = rest.lastIndexOf("_");
        const itemId = rest.slice(0, lastIdx);
        const qty = Math.max(1, Math.min(100, Number(rest.slice(lastIdx + 1)) || 1));

        await interaction.deferUpdate();
        const item = await CraftingItem.findOne({ itemId }).lean();
        if (!item) {
            await interaction.followUp({
                content: "❌ هذا الصنف غير موجود حاليًا.",
                flags: MessageFlags.Ephemeral
            }).catch(() => null);
            return true;
        }

        const payload = await renderItemReplyPayload(item, qty);
        await interaction.editReply(payload);
        logWebFormUsage(interaction, "crafting_form_use", `بحث/حسب في فورم التصنيع: ${item.name} (الكمية: ${qty})`);
        return true;
    }

    if (interaction.isButton() && id.startsWith("crafting_modal_")) {
        const itemId = id.slice("crafting_modal_".length);
        const modal = new ModalBuilder()
            .setCustomId(`crafting_qty_submit_${itemId}`)
            .setTitle("🔢 تحديد الكمية المطلوبة");

        modal.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("crafting_qty_input")
                    .setLabel("أدخل الكمية (من 1 إلى 100)")
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder("مثال: 5")
                    .setRequired(true)
            )
        );

        await interaction.showModal(modal);
        return true;
    }

    if (interaction.isModalSubmit() && id.startsWith("crafting_qty_submit_")) {
        const itemId = id.slice("crafting_qty_submit_".length);
        const raw = interaction.fields.getTextInputValue("crafting_qty_input").trim();
        const qty = Number(raw);
        if (!Number.isInteger(qty) || qty < 1 || qty > 100) {
            await interaction.reply({
                content: "❌ أدخل رقمًا صحيحًا من 1 إلى 100.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        const item = await CraftingItem.findOne({ itemId }).lean();
        if (!item) {
            await interaction.reply({
                content: "❌ هذا الصنف غير موجود حاليًا.",
                flags: MessageFlags.Ephemeral
            });
            return true;
        }

        await interaction.deferUpdate();
        const payload = await renderItemReplyPayload(item, qty);
        await interaction.editReply(payload);
        logWebFormUsage(interaction, "crafting_form_use", `بحث/حسب في فورم التصنيع: ${item.name} (الكمية: ${qty})`);
        return true;
    }

    return false;
}

module.exports = {
    handleCraftingInteraction
};
