const mongoose = require("mongoose");

const botConfigSchema = new mongoose.Schema(
    {
        key: {
            type: String,
            required: true,
            unique: true,
            default: "main"
        },
        // رولات مسئول الورنات / المشرف العام
        warnManagerRoles: {
            type: [String],
            default: []
        },
        // رولات مسئول الإجازات
        leaveManagerRoles: {
            type: [String],
            default: []
        },
        // رولات مسئول استلام الفلوس
        moneyCollectorRoles: {
            type: [String],
            default: []
        },
        // أشخاص ممنوعين من إعطاء أو إزالة رولات لأنفسهم
        noSelfRoleUserIds: {
            type: [String],
            default: []
        },
        // رتب يدوية مخصصة لأشخاص محددين بالـ User ID
        userRanks: {
            type: [
                {
                    userId: { type: String, required: true },
                    rank: {
                        type: String,
                        enum: ["owner", "co_owner", "leave_manager", "supervisor", "laundry_manager", "writer"],
                        required: true
                    }
                }
            ],
            default: []
        },
        // رولات مسموح لها برؤية الفويسات (ViewChannel) عند فتحها/إدارتها من البوت
        voiceViewRoleIds: {
            type: [String],
            default: []
        },
        // أشخاص محددين تصلهم رسالة خاص عند طلب غسيل أموال جديد
        laundryNotifyUserIds: {
            type: [String],
            default: []
        },
        // حالة البوت في ديسكورد (Online / Idle / DND / Invisible)
        botPresenceStatus: {
            type: String,
            enum: ["online", "idle", "dnd", "invisible"],
            default: "online"
        },
        // ألوان الواجهة والرسائل (مشتركة بين البوت ولوحة الويب)
        themeColors: {
            primary: { type: String, default: "#7b2cbf" },
            accent: { type: String, default: "#9d4edd" },
            bg: { type: String, default: "#0b0614" },
            panel: { type: String, default: "#140c24" },
            warn: { type: String, default: "#ff6b6b" },
            alert: { type: String, default: "#fff176" },
            success: { type: String, default: "#2ecc71" }
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model("BotConfig", botConfigSchema);
