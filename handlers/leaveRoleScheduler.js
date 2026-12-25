const LeaveSession = require("../database/models/LeaveSession");
const { sendDirectMessageWithFallback } = require("../utils/messaging");
const { sendBotLog } = require("../utils/logChannel");

const LEAVE_ROLE_ID = process.env.LEAVE_ROLE_ID;
const PENDING_EXPIRE_MS = 4 * 24 * 60 * 60 * 1000; // 4 أيام

async function findMemberInGuilds(client, userId) {
    for (const g of client.guilds.cache.values()) {
        const cached = g.members.cache.get(userId);
        if (cached) return cached;
    }

    for (const g of client.guilds.cache.values()) {
        const fetched = await g.members.fetch(userId).catch(() => null);
        if (fetched) return fetched;
    }

    return null;
}

async function expireStalePendingLeaves(client) {
    const cutoff = new Date(Date.now() - PENDING_EXPIRE_MS);
    const stalePending = await LeaveSession.find({
        status: "pending",
        createdAt: { $lte: cutoff }
    }).lean();

    if (!stalePending.length) return;

    await Promise.allSettled(
        stalePending.map(async (leave) => {
            // رفض صامت بدون إرسال أي رسالة في الشات أو الـ DM
            await LeaveSession.updateOne(
                { _id: leave._id, status: "pending" },
                {
                    $set: {
                        status: "rejected",
                        rejectionReason: "انتهاء المهلة التلقائية (4 أيام بدون مراجعة)"
                    }
                }
            ).catch(() => null);

            if (leave.alertChannelId && leave.alertMessageId) {
                const ch = await client.channels
                    .fetch(leave.alertChannelId)
                    .catch(() => null);
                if (ch && ch.isTextBased()) {
                    const msg = await ch.messages
                        .fetch(leave.alertMessageId)
                        .catch(() => null);
                    if (msg) {
                        await msg.delete().catch(() => null);
                    }
                }
            }
        })
    );
}

async function syncLeaveRoles(client) {
    try {
        // 1) رفض تلقائي صامت للطلبات المعلقة اللي عدى عليها 4 أيام
        await expireStalePendingLeaves(client);

        if (!LEAVE_ROLE_ID) return;

        const now = new Date();
        const leaves = await LeaveSession.find({ status: "active" }).lean();
        if (!leaves.length) return;

        const expired = [];
        const healthy = [];

        for (const leave of leaves) {
            if (leave.expectedEndDate && new Date(leave.expectedEndDate) <= now) {
                expired.push(leave);
            } else {
                healthy.push(leave);
            }
        }

        // 2) الإجازات النشطة اللي انتهت مدتها
        await Promise.allSettled(
            expired.map(async (leave) => {
                const member = await findMemberInGuilds(client, leave.userId);
                if (member) {
                    await member.roles
                        .remove(LEAVE_ROLE_ID)
                        .catch((error) =>
                            console.error("❌ Leave Role Remove Error (auto expire):", error.message)
                        );
                }

                await LeaveSession.updateOne(
                    { _id: leave._id },
                    {
                        $set: {
                            status: "completed",
                            endTime: leave.expectedEndDate || now
                        }
                    }
                ).catch(() => null);

                const dmContent =
                    "## ✅ تم الانتهاء من مدة الإجازة\n\n" +
                    "رجاء العودة لتسجيل الحضور والبدء في العمل في أسرع وقت.\n\n" +
                    "👮 إدارة Elfaklhany Gang";

                sendDirectMessageWithFallback(client, leave.userId, dmContent).catch(() => null);

                sendBotLog(client, {
                    title: "✅ انتهاء إجازة تلقائيًا",
                    description:
                        `انتهت إجازة **${leave.username || `<@${leave.userId}>`}** تلقائيًا وتم سحب رول الإجازة وإرسال DM له.`,
                    fields: [{ name: "الموظف", value: `<@${leave.userId}>`, inline: true }]
                }).catch(() => null);
            })
        );

        // 3) الشفاء الذاتي: إعادة الرول لو اتشال بالغلط أثناء إجازة نشطة
        if (healthy.length) {
            let healed = 0;
            await Promise.allSettled(
                healthy.map(async (leave) => {
                    const member = await findMemberInGuilds(client, leave.userId);
                    if (!member || member.roles.cache.has(LEAVE_ROLE_ID)) return;

                    await member.roles
                        .add(LEAVE_ROLE_ID)
                        .catch((error) =>
                            console.error("❌ Leave Role Add Error (self heal):", error.message)
                        );
                    healed++;
                })
            );

            if (healed > 0) {
                sendBotLog(client, {
                    title: "🎖️ شفاء ذاتي — رول الإجازة",
                    description: `اتضاف رول الإجازة تاني لـ **${healed}** موظف في إجازات نشطة.`
                }).catch(() => null);
            }
        }
    } catch (error) {
        console.error("❌ Leave Role Scheduler Error:", error);
    }
}

const checkExpiredLeaves = syncLeaveRoles;

function startLeaveRoleScheduler(client) {
    const CHECK_INTERVAL_MINUTES = 5;
    console.log(`✅ Leave role & 4-day expiry scheduler started (every ${CHECK_INTERVAL_MINUTES} minutes)`);

    setTimeout(() => {
        syncLeaveRoles(client);
    }, 30 * 1000);

    setInterval(() => {
        syncLeaveRoles(client);
    }, CHECK_INTERVAL_MINUTES * 60 * 1000);
}

module.exports = {
    startLeaveRoleScheduler,
    syncLeaveRoles,
    checkExpiredLeaves
};
