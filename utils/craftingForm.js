const fs = require("fs");
const path = require("path");
const {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    AttachmentBuilder
} = require("discord.js");
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const { ensureCanvasFonts } = require("./canvasFont");
ensureCanvasFonts();

const CraftingItem = require("../database/models/CraftingItem");
const FormState = require("../database/models/FormState");
const { ensureCraftingSeeded } = require("./craftingSeed");
const { LOGO_PATH } = require("./branding");

const CRAFTING_FORM_KEY = "crafting_bench_form";
const CRAFTING_ASSETS_DIR = path.resolve(__dirname, "..", "assets", "crafting");
const CRAFTING_BANNER_PATH = path.join(CRAFTING_ASSETS_DIR, "banner.jpg");

// كاش في الذاكرة لتسريع عرض الصور فورًا بدون إعادة قراءة من القرص
const IMAGE_MEM_CACHE = new Map();
const CARD_BUFFER_CACHE = new Map();

const CATEGORY_LABELS = {
    weapons: "🔫 أسلحة وذخيرة",
    tools: "🧰 أدوات وصناديق",
    medical: "🩹 طبي"
};

const MAT_DOT_COLORS = [
    "#f472b6",
    "#94a3b8",
    "#38bdf8",
    "#d97706",
    "#84cc16",
    "#c084fc",
    "#facc15",
    "#fb7185",
    "#2dd4bf",
    "#60a5fa"
];

function getCraftingChannelId() {
    return (process.env.CRAFTING_CHANNEL_ID || "1583541134624428083").trim();
}

async function getCachedLogo() {
    if (IMAGE_MEM_CACHE.has("__logo")) return IMAGE_MEM_CACHE.get("__logo");
    if (!fs.existsSync(LOGO_PATH)) return null;
    const img = await loadImage(LOGO_PATH).catch(() => null);
    if (img) IMAGE_MEM_CACHE.set("__logo", img);
    return img;
}

async function loadItemImage(item) {
    const customUrl = item.imageUrl && typeof item.imageUrl === "string" ? item.imageUrl.trim() : "";
    const cacheKey = customUrl ? `url:${customUrl}` : `local:${item.itemId}`;
    if (IMAGE_MEM_CACHE.has(cacheKey)) {
        return IMAGE_MEM_CACHE.get(cacheKey);
    }

    let img = null;
    try {
        if (customUrl) {
            if (customUrl.startsWith("data:image/")) {
                const base64 = customUrl.split(",")[1];
                if (base64) img = await loadImage(Buffer.from(base64, "base64"));
            } else if (/^https?:\/\/\S+/i.test(customUrl)) {
                img = await loadImage(customUrl);
            }
        }
    } catch {
        img = null;
    }

    if (!img) {
        const pngPath = path.join(CRAFTING_ASSETS_DIR, `${item.itemId}.png`);
        const jpgPath = path.join(CRAFTING_ASSETS_DIR, `${item.itemId}.jpg`);
        const chosen = fs.existsSync(pngPath) ? pngPath : fs.existsSync(jpgPath) ? jpgPath : null;
        if (chosen) {
            img = await loadImage(chosen).catch(() => null);
        }
    }

    if (img) {
        IMAGE_MEM_CACHE.set(cacheKey, img);
    }
    return img;
}

async function renderCraftingItemCardBuffer(item, qty = 1) {
    const safeQty = Math.max(1, Math.min(100, Number(qty) || 1));
    const noteText = item.note && typeof item.note === "string" ? item.note.trim() : "";
    const versionKey = `${item.itemId}_${safeQty}_${item.updatedAt ? new Date(item.updatedAt).getTime() : 0}_${item.imageUrl ? item.imageUrl.length : 0}_${noteText.length}`;
    if (CARD_BUFFER_CACHE.has(versionKey)) {
        return CARD_BUFFER_CACHE.get(versionKey);
    }

    const materials = Array.isArray(item.materials) ? item.materials : [];
    const rowsCount = Math.max(1, materials.length);
    const rowH = rowsCount > 7 ? 38 : 42;
    const tblY = 196;
    const tblH = 44 + rowsCount * rowH;
    const noteBoxH = noteText ? 68 : 0;
    const W = 1040;
    const H = Math.max(500, tblY + tblH + (noteText ? noteBoxH + 16 : 0) + 58);

    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#130726");
    grad.addColorStop(0.5, "#1f0c3d");
    grad.addColorStop(1, "#0d041a");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = "rgba(157, 78, 221, 0.65)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(12, 12, W - 24, H - 24, 18);
    ctx.stroke();

    // شعار العصابة الدائري
    const logoImg = await getCachedLogo();
    ctx.save();
    ctx.beginPath();
    ctx.arc(W - 72, 74, 38, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    if (logoImg) {
        ctx.drawImage(logoImg, W - 110, 36, 76, 76);
    } else {
        ctx.fillStyle = "#7b2cbf";
        ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = "#c084fc";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(W - 72, 74, 38, 0, Math.PI * 2);
    ctx.stroke();

    // اسم الصنف + الشارة الذهبية للكمية
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 34px Cairo, Arial, sans-serif";
    ctx.fillText(item.name, W - 126, 68);

    ctx.fillStyle = "#c084fc";
    ctx.font = "bold 16px Cairo, Arial, sans-serif";
    ctx.fillText("ELFAKHANY GANG  •  طاولة التصنيع  •", W - 126, 100);

    const badgeX = W - 510;
    const badgeY = 80;
    ctx.fillStyle = "#eab308";
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, 100, 28, 14);
    ctx.fill();
    ctx.fillStyle = "#140c24";
    ctx.font = "bold 15px Cairo, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`الكمية: ${safeQty}`, badgeX + 50, badgeY + 19);

    // بوكس صورة الصنف الكبير على اليسار (جودة عالية)
    ctx.fillStyle = "rgba(255,255,255,0.05)";
    ctx.beginPath();
    ctx.roundRect(32, 24, 300, 155, 16);
    ctx.fill();
    ctx.strokeStyle = "rgba(192, 132, 252, 0.75)";
    ctx.lineWidth = 2;
    ctx.stroke();

    const itemImg = await loadItemImage(item);
    if (itemImg) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(34, 26, 296, 151, 14);
        ctx.clip();
        ctx.drawImage(itemImg, 34, 26, 296, 151);
        ctx.restore();
    }

    // جدول المواد
    const tblX = 32;
    const tblW = W - 64;
    ctx.fillStyle = "rgba(19, 9, 36, 0.88)";
    ctx.beginPath();
    ctx.roundRect(tblX, tblY, tblW, tblH, 14);
    ctx.fill();
    ctx.strokeStyle = "rgba(157, 78, 221, 0.35)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = "rgba(123, 44, 191, 0.45)";
    ctx.beginPath();
    ctx.roundRect(tblX, tblY, tblW, 44, [14, 14, 0, 0]);
    ctx.fill();

    ctx.fillStyle = "#f3e8ff";
    ctx.font = "bold 17px Cairo, Arial, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText("المادة", W - 56, tblY + 28);
    ctx.textAlign = "center";
    ctx.fillText("الأساسي", 550, tblY + 28);
    ctx.fillText("المضاف (+)", 350, tblY + 28);
    ctx.fillText("المجموع النهائي", 140, tblY + 28);

    if (!materials.length) {
        ctx.fillStyle = "#94a3b8";
        ctx.font = "16px Cairo, Arial, sans-serif";
        ctx.fillText("لا توجد مواد مسجلة لهذا الصنف", W / 2, tblY + 72);
    } else {
        materials.forEach((m, idx) => {
            const y = tblY + 44 + idx * rowH;
            if (idx > 0) {
                ctx.strokeStyle = "rgba(255,255,255,0.07)";
                ctx.beginPath();
                ctx.moveTo(tblX + 12, y);
                ctx.lineTo(tblX + tblW - 12, y);
                ctx.stroke();
            }

            const base = (Number(m.qty) || 0) * safeQty;
            const added = (Number(m.added) || 0) * safeQty;
            const total = base + added;

            ctx.fillStyle = MAT_DOT_COLORS[idx % MAT_DOT_COLORS.length];
            ctx.beginPath();
            ctx.arc(W - 56, y + rowH / 2, 5.5, 0, Math.PI * 2);
            ctx.fill();

            ctx.textAlign = "right";
            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 17px Cairo, Arial, sans-serif";
            ctx.fillText(m.name, W - 74, y + rowH / 2 + 6);

            ctx.textAlign = "center";
            ctx.fillStyle = "#e2e8f0";
            ctx.font = "17px Cairo, Arial, sans-serif";
            ctx.fillText(String(base), 550, y + rowH / 2 + 6);

            ctx.fillStyle = "#fb923c";
            ctx.font = "bold 17px Cairo, Arial, sans-serif";
            ctx.fillText(`${added}+`, 350, y + rowH / 2 + 6);

            ctx.fillStyle = "rgba(20, 48, 54, 0.95)";
            ctx.beginPath();
            ctx.roundRect(96, y + (rowH - 28) / 2, 88, 28, 8);
            ctx.fill();
            ctx.fillStyle = "#34d399";
            ctx.font = "bold 18px Cairo, Arial, sans-serif";
            ctx.fillText(String(total), 140, y + rowH / 2 + 6);
        });
    }

    if (noteText) {
        const noteY = tblY + tblH + 14;
        ctx.fillStyle = "rgba(123, 44, 191, 0.18)";
        ctx.beginPath();
        ctx.roundRect(tblX, noteY, tblW, 56, 12);
        ctx.fill();
        ctx.strokeStyle = "rgba(192, 132, 252, 0.5)";
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.textAlign = "right";
        ctx.fillStyle = "#facc15";
        ctx.font = "bold 15px Cairo, Arial, sans-serif";
        ctx.fillText("📝 ملاحظات / معدات إضافية:", W - 50, noteY + 23);

        ctx.fillStyle = "#f3e8ff";
        ctx.font = "15px Cairo, Arial, sans-serif";
        ctx.fillText(noteText.slice(0, 95), W - 50, noteY + 45);
    }

    ctx.textAlign = "center";
    ctx.fillStyle = "#94a3b8";
    ctx.font = "14px Cairo, Arial, sans-serif";
    ctx.fillText("يتم تحديث هذه الصورة تلقائيًا عند تعديل المواد أو العدد المضاف من لوحة الإدارة", W / 2, H - 22);

    const buf = canvas.toBuffer("image/png");
    if (CARD_BUFFER_CACHE.size > 60) CARD_BUFFER_CACHE.clear();
    CARD_BUFFER_CACHE.set(versionKey, buf);
    return buf;
}

// كتالوج مرئي عالي الجودة يعرض كل سلاح بصورته وموارده بدون الحاجة للضغط
async function renderCraftingCatalogBuffer(items = []) {
    const cols = 3;
    const list = items.slice(0, 18);
    const rows = Math.max(1, Math.ceil(list.length / cols));
    const W = 1260;
    const padX = 24;
    const gap = 16;
    const cardW = (W - padX * 2 - gap * (cols - 1)) / cols;
    const cardH = 265;
    const headerH = 88;
    const H = headerH + rows * (cardH + gap) + 34;

    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#110522");
    grad.addColorStop(0.5, "#1d0b3a");
    grad.addColorStop(1, "#0a0314");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = "rgba(157, 78, 221, 0.55)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(10, 10, W - 20, H - 20, 18);
    ctx.stroke();

    const logoImg = await getCachedLogo();
    ctx.save();
    ctx.beginPath();
    ctx.arc(W - 56, 48, 26, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    if (logoImg) ctx.drawImage(logoImg, W - 82, 22, 52, 52);
    else { ctx.fillStyle = "#7b2cbf"; ctx.fill(); }
    ctx.restore();

    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 26px Cairo, Arial, sans-serif";
    ctx.fillText("كتالوج التصنيع الشامل — ELFAKHANY GANG", W - 96, 46);
    ctx.fillStyle = "#c084fc";
    ctx.font = "bold 14px Cairo, Arial, sans-serif";
    ctx.fillText("صورة كل صنف مع إجمالي المواد المطلوبة (الأساسي + المضاف) للكمية 1", W - 96, 70);

    for (let i = 0; i < list.length; i++) {
        const it = list[i];
        const col = cols - 1 - (i % cols);
        const row = Math.floor(i / cols);
        const x = padX + col * (cardW + gap);
        const y = headerH + row * (cardH + gap);

        ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
        ctx.beginPath();
        ctx.roundRect(x, y, cardW, cardH, 14);
        ctx.fill();
        ctx.strokeStyle = "rgba(157, 78, 221, 0.4)";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const thumb = await loadItemImage(it);
        if (thumb) {
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(x + 10, y + 10, cardW - 20, 118, 10);
            ctx.clip();
            ctx.drawImage(thumb, x + 10, y + 10, cardW - 20, 118);
            ctx.restore();
        }

        ctx.textAlign = "right";
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 17px Cairo, Arial, sans-serif";
        ctx.fillText(it.name, x + cardW - 14, y + 150);

        const mats = Array.isArray(it.materials) ? it.materials : [];
        const lines = [];
        for (let mIdx = 0; mIdx < Math.min(6, mats.length); mIdx += 2) {
            const m1 = mats[mIdx];
            const t1 = (Number(m1.qty) || 0) + (Number(m1.added) || 0);
            let txt = `• ${m1.name}: ${t1}`;
            if (mats[mIdx + 1]) {
                const m2 = mats[mIdx + 1];
                const t2 = (Number(m2.qty) || 0) + (Number(m2.added) || 0);
                txt += `   |   • ${m2.name}: ${t2}`;
            }
            lines.push(txt);
        }
        if (mats.length > 6) {
            lines.push(`+ ${mats.length - 6} مواد أخرى (اختر من القائمة للتفاصيل)`);
        }

        ctx.fillStyle = "#cbd5e1";
        ctx.font = "13px Cairo, Arial, sans-serif";
        lines.forEach((ln, li) => {
            ctx.fillText(ln, x + cardW - 14, y + 174 + li * 21);
        });
    }

    ctx.textAlign = "center";
    ctx.fillStyle = "#94a3b8";
    ctx.font = "13px Cairo, Arial, sans-serif";
    ctx.fillText("اختر أي صنف من القائمة بالأسفل لحساب كميات أكبر (2x / 5x / 10x...)", W / 2, H - 14);

    return canvas.toBuffer("image/png");
}

async function preloadCraftingAssets() {
    await getCachedLogo().catch(() => null);
    const items = await CraftingItem.find({}).lean().catch(() => []);
    await Promise.all(items.map((it) => loadItemImage(it).catch(() => null)));
}

async function buildCraftingFormPayload(items = []) {
    const files = [];
    if (fs.existsSync(CRAFTING_BANNER_PATH)) {
        files.push(new AttachmentBuilder(CRAFTING_BANNER_PATH, { name: "crafting_banner.jpg" }));
    }

    const menu = new StringSelectMenuBuilder()
        .setCustomId("crafting_select_item")
        .setPlaceholder("🔫 اختر السلاح أو الأداة لحساب الكمية والتفاصيل...")
        .addOptions(
            items.slice(0, 25).map((it) =>
                new StringSelectMenuOptionBuilder()
                    .setLabel(it.name.slice(0, 100))
                    .setValue(it.itemId)
                    .setDescription(CATEGORY_LABELS[it.category] || it.category)
            )
        );

    const catRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("crafting_cat_weapons")
            .setLabel("🔫 أسلحة وذخيرة")
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId("crafting_cat_tools")
            .setLabel("🧰 أدوات وصناديق")
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId("crafting_cat_medical")
            .setLabel("🩹 طبي")
            .setStyle(ButtonStyle.Success)
    );

    return {
        embeds: [],
        content: "",
        files,
        components: [new ActionRowBuilder().addComponents(menu), catRow]
    };
}

async function ensureCraftingFormExists(client) {
    const channelId = getCraftingChannelId();
    if (!client || !channelId) return null;

    await ensureCraftingSeeded();
    const [items, existing] = await Promise.all([
        CraftingItem.find({}).sort({ sortOrder: 1, name: 1 }).lean(),
        FormState.findOne({ key: CRAFTING_FORM_KEY }).lean()
    ]);

    if (!items.length) return null;

    // تسخين الكاش في الخلفية لتسريع العرض عند الضغط
    preloadCraftingAssets().catch(() => null);

    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return null;

    const payload = await buildCraftingFormPayload(items);

    if (existing?.channelId === channelId && existing?.messageId) {
        const msg = await channel.messages.fetch(existing.messageId).catch(() => null);
        if (msg) {
            const hasBanner = msg.attachments?.some((a) => a.name === "crafting_banner.jpg");
            if (hasBanner) {
                await msg.edit({ content: payload.content, embeds: payload.embeds, components: payload.components }).catch(() => null);
            } else {
                await msg.edit({ ...payload, attachments: [] }).catch(() => null);
            }
            return msg.id;
        }
    }

    const sent = await channel.send(payload);
    await FormState.findOneAndUpdate(
        { key: CRAFTING_FORM_KEY },
        { key: CRAFTING_FORM_KEY, channelId, messageId: sent.id, guildId: channel.guildId || null },
        { upsert: true }
    );
    return sent.id;
}

async function buildCraftingCardAttachment(item, qty = 1) {
    const buf = await renderCraftingItemCardBuffer(item, qty);
    return new AttachmentBuilder(buf, { name: `crafting_${item.itemId}.png` });
}

module.exports = {
    CRAFTING_FORM_KEY,
    getCraftingChannelId,
    renderCraftingCatalogBuffer,
    renderCraftingItemCardBuffer,
    buildCraftingCardAttachment,
    buildCraftingFormPayload,
    ensureCraftingFormExists,
    preloadCraftingAssets
};
