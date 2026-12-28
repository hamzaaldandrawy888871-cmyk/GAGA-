const fs = require("fs");
const path = require("path");
const {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    AttachmentBuilder
} = require("discord.js");
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const { ensureCanvasFonts } = require("./canvasFont");
ensureCanvasFonts();

const LaundryConfig = require("../database/models/LaundryConfig");
const FormState = require("../database/models/FormState");
const { LOGO_PATH } = require("./branding");

const LAUNDRY_FORM_KEY = "laundry_panel_form";
const LAUNDRY_BANNER_PATH = path.resolve(__dirname, "..", "assets", "laundry", "banner.jpg");

const DEFAULT_LAUNDRY_TIERS = [
    {
        tierId: "tier_vip_90",
        label: "نسبة VIP (7,500 ← 6,500)",
        redPerUnit: 7500,
        greenPerUnit: 6500,
        pct: 87,
        unitAmount: 7500,
        materials: [
            { name: "ورق طباعة", qty: 2, mode: "per_washes", everyWashes: 1 },
            { name: "حبر طباعة", qty: 1, mode: "per_order", everyWashes: 1 }
        ]
    },
    {
        tierId: "tier_std_76",
        label: "نسبة أقل (7,500 ← 5,500)",
        redPerUnit: 7500,
        greenPerUnit: 5500,
        pct: 73,
        unitAmount: 7500,
        materials: [
            { name: "ورق طباعة", qty: 1, mode: "per_washes", everyWashes: 1 }
        ]
    }
];

let cachedLogo = null;
async function getLogoImg() {
    if (cachedLogo) return cachedLogo;
    if (!fs.existsSync(LOGO_PATH)) return null;
    cachedLogo = await loadImage(LOGO_PATH).catch(() => null);
    return cachedLogo;
}

async function getLaundryConfig() {
    let doc = await LaundryConfig.findOne({ key: "main" }).lean();
    if (!doc || !Array.isArray(doc.tiers) || !doc.tiers.length) {
        doc = await LaundryConfig.findOneAndUpdate(
            { key: "main" },
            {
                $setOnInsert: {
                    key: "main",
                    isOpen: true,
                    statusNote: "متاح لاستلام طلبات الغسيل الآن",
                    tiers: DEFAULT_LAUNDRY_TIERS
                }
            },
            { upsert: true, new: true }
        ).lean();
    }
    return doc;
}

function calculateLaundryBreakdown(dirtyAmount, tier) {
    const safeDirty = Math.max(1, Math.floor(Number(dirtyAmount) || 0));
    const redPerUnit = Math.max(1, Number(tier?.redPerUnit) || Number(tier?.unitAmount) || 7500);
    const greenPerUnit = Math.max(
        1,
        Number(tier?.greenPerUnit) || Math.floor(redPerUnit * ((Number(tier?.pct) || 87) / 100))
    );
    const pct = Math.round((greenPerUnit / redPerUnit) * 1000) / 10;
    const washCount = Math.max(1, Math.ceil(safeDirty / redPerUnit));
    const cleanAmount = Math.floor(safeDirty * (greenPerUnit / redPerUnit));

    const mats = (Array.isArray(tier?.materials) ? tier.materials : []).map((m) => {
        const isFixed = m.mode === "per_order" || m.mode === "per_wash";
        const everyWashes = Math.max(1, Number(m.everyWashes) || 1);
        const times = isFixed ? 1 : Math.max(1, Math.ceil(washCount / everyWashes));
        const totalQty = Math.max(1, Number(m.qty) || 1) * times;
        const ruleLabel = isFixed
            ? "ثابت للطلب كله"
            : everyWashes === 1
              ? "كل غسلة"
              : `كل ${everyWashes} غسلات`;
        return { name: m.name, qty: totalQty, ruleLabel, unitQty: Number(m.qty) || 1, times };
    });

    const materialsSummary = mats.length
        ? mats.map((m) => `${m.name} ×${m.qty}`).join("، ")
        : "بدون موارد";

    return {
        dirtyAmount: safeDirty,
        redPerUnit,
        greenPerUnit,
        pct,
        unitAmount: redPerUnit,
        washCount,
        cleanAmount,
        materials: mats,
        materialsSummary
    };
}

async function renderLaundryPreviewCardBuffer(calc, tier, memberName = "عضو العصابة") {
    const mats = Array.isArray(calc.materials) ? calc.materials : [];
    const rowsCount = Math.max(1, mats.length);
    const rowH = 38;
    const tblY = 250;
    const tblH = 42 + rowsCount * rowH;
    const W = 980;
    const H = Math.max(460, tblY + tblH + 54);

    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#120624");
    grad.addColorStop(0.5, "#1f0c3d");
    grad.addColorStop(1, "#0b0416");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = "rgba(157, 78, 221, 0.65)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(12, 12, W - 24, H - 24, 18);
    ctx.stroke();

    // شعار العصابة
    const logoImg = await getLogoImg();
    ctx.save();
    ctx.beginPath();
    ctx.arc(W - 66, 62, 32, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    if (logoImg) ctx.drawImage(logoImg, W - 98, 30, 64, 64);
    else { ctx.fillStyle = "#7b2cbf"; ctx.fill(); }
    ctx.restore();
    ctx.strokeStyle = "#c084fc";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(W - 66, 62, 32, 0, Math.PI * 2);
    ctx.stroke();

    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 28px Cairo, Arial, sans-serif";
    ctx.fillText(`معاينة طلب غسيل الأموال — ${tier.label}`, W - 114, 58);

    ctx.fillStyle = "#c084fc";
    ctx.font = "bold 15px Cairo, Arial, sans-serif";
    ctx.fillText(`العضو: ${memberName}  •  كل $${calc.redPerUnit.toLocaleString()} أحمر = $${calc.greenPerUnit.toLocaleString()} أخضر`, W - 114, 86);

    // 4 كروت إحصائيات واضحة
    const stats = [
        { label: "🔴 الفلوس الحمراء", val: `$${calc.dirtyAmount.toLocaleString()}`, color: "#fb7185" },
        { label: "🟢 الصافي الأخضر", val: `$${calc.cleanAmount.toLocaleString()}`, color: "#34d399" },
        { label: "🔢 عدد الغسلات", val: `${calc.washCount} غسلة`, color: "#facc15" },
        { label: "📈 نسبة الصافي", val: `${calc.pct}%`, color: "#c084fc" }
    ];
    const boxGap = 14;
    const boxW = (W - 64 - boxGap * 3) / 4;
    const boxY = 122;
    const boxH = 98;

    stats.forEach((st, i) => {
        const bx = W - 32 - (i + 1) * boxW - i * boxGap;
        ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
        ctx.beginPath();
        ctx.roundRect(bx, boxY, boxW, boxH, 14);
        ctx.fill();
        ctx.strokeStyle = "rgba(157, 78, 221, 0.4)";
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.textAlign = "center";
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "bold 14px Cairo, Arial, sans-serif";
        ctx.fillText(st.label, bx + boxW / 2, boxY + 34);

        ctx.fillStyle = st.color;
        ctx.font = "bold 24px Cairo, Arial, sans-serif";
        ctx.fillText(st.val, bx + boxW / 2, boxY + 74);
    });

    // جدول الموارد المطلوبة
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
    ctx.roundRect(tblX, tblY, tblW, 42, [14, 14, 0, 0]);
    ctx.fill();

    ctx.fillStyle = "#f3e8ff";
    ctx.font = "bold 15px Cairo, Arial, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText("المورد المطلوب", W - 56, tblY + 27);
    ctx.textAlign = "center";
    ctx.fillText("القاعدة", 460, tblY + 27);
    ctx.fillText("الكمية المطلوبة", 145, tblY + 27);

    if (!mats.length) {
        ctx.fillStyle = "#94a3b8";
        ctx.font = "15px Cairo, Arial, sans-serif";
        ctx.fillText("لا توجد موارد مطلوبة لهذه النسبة", W / 2, tblY + 72);
    } else {
        mats.forEach((m, idx) => {
            const y = tblY + 42 + idx * rowH;
            if (idx > 0) {
                ctx.strokeStyle = "rgba(255,255,255,0.06)";
                ctx.beginPath();
                ctx.moveTo(tblX + 12, y);
                ctx.lineTo(tblX + tblW - 12, y);
                ctx.stroke();
            }

            ctx.textAlign = "right";
            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 15px Cairo, Arial, sans-serif";
            ctx.fillText(`📦 ${m.name}`, W - 56, y + 25);

            ctx.textAlign = "center";
            ctx.fillStyle = "#cbd5e1";
            ctx.font = "14px Cairo, Arial, sans-serif";
            ctx.fillText(`${m.unitQty} • ${m.ruleLabel}`, 460, y + 25);

            ctx.fillStyle = "rgba(20, 48, 54, 0.95)";
            ctx.beginPath();
            ctx.roundRect(102, y + 6, 86, 26, 7);
            ctx.fill();
            ctx.fillStyle = "#34d399";
            ctx.font = "bold 16px Cairo, Arial, sans-serif";
            ctx.fillText(`×${m.qty}`, 145, y + 25);
        });
    }

    ctx.textAlign = "center";
    ctx.fillStyle = "#94a3b8";
    ctx.font = "13px Cairo, Arial, sans-serif";
    ctx.fillText("اضغط (📤 إرسال الطلب للإدارة) ليصل إشعار فوري للمسئول باستلام الفلوس وتسليمك الصافي", W / 2, H - 20);

    return canvas.toBuffer("image/png");
}

function buildLaundryFormPayload(config, includeBanner = true) {
    const tiers = Array.isArray(config?.tiers) && config.tiers.length ? config.tiers : DEFAULT_LAUNDRY_TIERS;
    const isOpen = config?.isOpen !== false;
    const statusNote = String(config?.statusNote || "").trim();

    const statusLine = isOpen
        ? `🟢 **حالة الغسيل:** متاح ومفتوح الآن${statusNote ? ` — ${statusNote}` : ""}`
        : `🔴 **حالة الغسيل:** مغلق حاليًا${statusNote ? ` — ${statusNote}` : ""}`;

    const styleMap = {
        primary: ButtonStyle.Primary,
        secondary: ButtonStyle.Secondary,
        success: ButtonStyle.Success,
        danger: ButtonStyle.Danger
    };

    const row = new ActionRowBuilder().addComponents(
        tiers.slice(0, 5).map((t, idx) =>
            new ButtonBuilder()
                .setCustomId(`laundry_open_${t.tierId}`)
                .setLabel(`🧼 ${t.label}`.slice(0, 80))
                .setStyle(isOpen ? (styleMap[t.buttonStyle] || (idx === 0 ? ButtonStyle.Primary : ButtonStyle.Secondary)) : ButtonStyle.Danger)
                .setDisabled(!isOpen)
        )
    );

    const payload = {
        content: statusLine,
        embeds: [],
        components: [row]
    };

    if (includeBanner && fs.existsSync(LAUNDRY_BANNER_PATH)) {
        payload.files = [new AttachmentBuilder(LAUNDRY_BANNER_PATH, { name: "laundry_banner.jpg" })];
    }

    return payload;
}

async function ensureLaundryFormExists(client, channelIdOverride = null) {
    const channelId = (channelIdOverride || process.env.LAUNDRY_CHANNEL_ID || "1583541134624428083").trim();
    if (!client || !channelId) return null;

    const [config, existing] = await Promise.all([
        getLaundryConfig(),
        FormState.findOne({ key: LAUNDRY_FORM_KEY }).lean()
    ]);

    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return null;

    if (existing?.channelId === channelId && existing?.messageId) {
        const msg = await channel.messages.fetch(existing.messageId).catch(() => null);
        if (msg) {
            const hasBanner = msg.attachments?.some((a) => a.name === "laundry_banner.jpg");
            const payload = buildLaundryFormPayload(config, !hasBanner);
            await msg.edit(hasBanner ? payload : { ...payload, attachments: [] }).catch(() => null);
            return msg.id;
        }
    }

    const sent = await channel.send(buildLaundryFormPayload(config, true));
    await FormState.findOneAndUpdate(
        { key: LAUNDRY_FORM_KEY },
        { key: LAUNDRY_FORM_KEY, channelId, messageId: sent.id, guildId: channel.guildId || null },
        { upsert: true }
    );
    return sent.id;
}

module.exports = {
    LAUNDRY_FORM_KEY,
    DEFAULT_LAUNDRY_TIERS,
    getLaundryConfig,
    calculateLaundryBreakdown,
    renderLaundryPreviewCardBuffer,
    buildLaundryFormPayload,
    ensureLaundryFormExists
};
