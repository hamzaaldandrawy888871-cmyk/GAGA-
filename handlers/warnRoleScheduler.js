const {
    getActiveTaskSelection,
    refreshTaskForm,
    syncAllFakhanyAndWarnMembers
} = require("../utils/taskForm");
const { sendBotLog } = require("../utils/logChannel");

async function syncAllWarnRoles(client) {
    try {
        let shouldRefreshForm = false;

        // 1) فحص انتهاء مهلة الـ 12 ساعة للتحديد المشترك على الفورم
        const selectionCheck = await getActiveTaskSelection();
        if (selectionCheck.expired) {
            shouldRefreshForm = true;
            await sendBotLog(client, {
                title: "⏳ انتهاء مهلة التحديد على الفورم",
                description: "تم مسح الأعضاء المحددين في فورم التاسكات تلقائيًا بعد مرور 12 ساعة من آخر تعديل."
            }).catch(() => null);
        }

        // 2) مزامنة رولات الفكهاني + رولات الورنات في ديسكورد مع الداتابيز
        const rolesChanged = await syncAllFakhanyAndWarnMembers(client);
        if (rolesChanged) {
            shouldRefreshForm = true;
        }

        if (shouldRefreshForm) {
            await refreshTaskForm(client);
        }
    } catch (error) {
        console.error("❌ Warn Role Scheduler Error:", error);
    }
}

function startWarnRoleScheduler(client) {
    const CHECK_INTERVAL_MINUTES = 1;
    console.log(`✅ Warn, Fakhany & selection scheduler started (checking every ${CHECK_INTERVAL_MINUTES} minute)`);

    setTimeout(() => {
        syncAllWarnRoles(client);
    }, 5 * 1000);

    setInterval(() => {
        syncAllWarnRoles(client);
    }, CHECK_INTERVAL_MINUTES * 60 * 1000);
}

module.exports = {
    startWarnRoleScheduler,
    syncAllWarnRoles
};
