const { Events, MessageFlags } = require("discord.js");
const { isNetworkError } = require("../utils/network");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// =====================================================
// حارس "مرة واحدة فقط": لو نفس الـ interaction وصل لنا
// مرتين (اتصال gateway مكرر / معالجة مكررة) بنتجاهل
// التاني — عشان الرسالة/الرد متبعتش مرتين.
// =====================================================

const INTERACTION_TTL_MS = 5 * 60 * 1000;
const seenInteractions = new Map();

function isDuplicateInteraction(interactionId) {
    const now = Date.now();

    // تنظيف دوري للذاكرة
    if (seenInteractions.size > 500) {
        for (const [id, ts] of seenInteractions) {
            if (now - ts > INTERACTION_TTL_MS) {
                seenInteractions.delete(id);
            }
        }
    }

    if (seenInteractions.has(interactionId)) {
        return true;
    }

    seenInteractions.set(interactionId, now);
    return false;
}

// كل طريقة رد على التفاعل: لو فشلت بسبب انقطاع مؤقت للاتصال
// بنعيد المحاولة تلقائيًا (3 محاولات) بدل ما ننهار
const RESPONSE_METHODS = [
    "reply",
    "update",
    "editReply",
    "followUp",
    "deferReply",
    "deferUpdate",
    "showModal"
];

const EPHEMERAL_AUTO_DELETE_MS = 80 * 1000;
const ephemeralTimers = new Map();

function scheduleEphemeralDelete(key, deleteFn) {
    if (!key) return;
    const prev = ephemeralTimers.get(key);
    if (prev) clearTimeout(prev);

    const timer = setTimeout(() => {
        ephemeralTimers.delete(key);
        Promise.resolve(deleteFn()).catch(() => null);
    }, EPHEMERAL_AUTO_DELETE_MS);
    timer.unref();
    ephemeralTimers.set(key, timer);
}

function attachRetryToResponses(interaction) {
    for (const method of RESPONSE_METHODS) {
        const fn = interaction[method];
        if (typeof fn !== "function") continue;
        const original = fn.bind(interaction);

        interaction[method] = async (...args) => {
            let lastError;
            for (let attempt = 1; attempt <= 3; attempt++) {
                try {
                    const result = await original(...args);
                    const payload = args[0];
                    const isEphemeralArg =
                        payload &&
                        typeof payload === "object" &&
                        (payload.ephemeral === true ||
                            (payload.flags && (Number(payload.flags) & MessageFlags.Ephemeral) !== 0));

                    if (method === "reply" || method === "deferReply") {
                        if (isEphemeralArg) {
                            // نجلب معرف الرسالة المخفية الحقيقي عشان أي update لاحق يجدد نفس التايمر
                            interaction
                                .fetchReply()
                                .then((msg) => {
                                    if (msg?.id) {
                                        scheduleEphemeralDelete(msg.id, () =>
                                            interaction.deleteReply()
                                        );
                                    }
                                })
                                .catch(() => null);
                        }
                    } else if (method === "editReply" && interaction.ephemeral) {
                        const targetKey = interaction.message?.id;
                        if (targetKey) {
                            scheduleEphemeralDelete(targetKey, () =>
                                interaction.deleteReply()
                            );
                        } else {
                            interaction
                                .fetchReply()
                                .then((msg) => {
                                    if (msg?.id) {
                                        scheduleEphemeralDelete(msg.id, () =>
                                            interaction.deleteReply()
                                        );
                                    }
                                })
                                .catch(() => null);
                        }
                    } else if (
                        method === "update" &&
                        interaction.message?.flags?.has(MessageFlags.Ephemeral)
                    ) {
                        scheduleEphemeralDelete(interaction.message.id, () =>
                            interaction.deleteReply()
                        );
                    } else if (method === "followUp" && isEphemeralArg && result?.id) {
                        scheduleEphemeralDelete(result.id, () =>
                            interaction.webhook.deleteMessage(result.id)
                        );
                    }

                    return result;
                } catch (error) {
                    lastError = error;
                    if (isNetworkError(error) && attempt < 3) {
                        await sleep(3000 * attempt);
                        continue;
                    }
                    throw error;
                }
            }
            throw lastError;
        };
    }
    return interaction;
}

// لمنع كومة أخطاء الشبكة في الترمينال: بطبع سطر واحد كل 30 ثانية
let lastNetworkLogAt = 0;

function logNetworkIssue() {
    const now = Date.now();
    if (now - lastNetworkLogAt < 30000) return;
    lastNetworkLogAt = now;
    console.error("⚠️ مشكلة اتصال مؤقتة بسيرفرات ديسكورد — جاري المحاولة تلقائيًا...");
}

module.exports = {
    name: Events.InteractionCreate,

    async execute(interaction) {
        // 🔒 ضمان: كل interaction بيتعالج مرة واحدة فقط —
        // لو اتكرر (اتصال مكرر) نتجاهل النسخة التانية فورًا
        if (isDuplicateInteraction(interaction.id)) {
            return;
        }

        const handler = require("../handlers/interactionHandler");

        // تثبيت إعادة المحاولة على كل طرق الرد قبل ما نبدأ المعالجة
        attachRetryToResponses(interaction);

        try {
            await handler(interaction);
        } catch (error) {
            // مشكلة شبكة: متنبعتش رسالة خطأ (الرد هيفشل بردو)
            // وميطبعش غير سطر واحد كل فترة
            if (isNetworkError(error)) {
                logNetworkIssue();
                return;
            }

            // التفاعل انتهت صلاحيته (ضغط مكرر أو تأخر طبيعي) — مش خطأ حقيقي
            if (error?.code === 10062) {
                return;
            }

            console.error("❌ interactionHandler Error:", error);

            // لو التفاعل لسه مش متجاوب، نبعت رسالة خطأ سريعة
            // عشان مستخدم يتوهش في "The application did not respond"
            try {
                if (interaction.replied || interaction.deferred) {
                    await interaction.editReply({
                        content: "⚠️ حصل خطأ أثناء المعالجة. حاول مرة أخرى.",
                        components: []
                    }).catch(() => null);
                } else {
                    await interaction.reply({
                        content: "⚠️ حصل خطأ أثناء المعالجة. حاول مرة أخرى.",
                        flags: MessageFlags.Ephemeral
                    }).catch(() => null);
                }
            } catch (replyError) {
                console.error("❌ فشل إرسال رسالة الخطأ:", replyError.message);
            }
        }
    }
};