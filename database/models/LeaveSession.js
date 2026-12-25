const mongoose = require("mongoose");

const leaveSessionSchema = new mongoose.Schema(
    {
        userId: {
            type: String,
            required: true
        },

        username: {
            type: String,
            required: true
        },

        // سبب الإجازة (اختياري)
        reason: {
            type: String,
            default: ""
        },

        // وقت بدء الإجازة (بيتحدد لما الأدمن يوافق على الطلب)
        startTime: {
            type: Date,
            default: null
        },

        // عدد أيام الإجازة اللي حددها الموظف
        durationDays: {
            type: Number,
            default: 0
        },

        // تاريخ الرجوع المتوقع (محسوب من startTime + durationDays)
        expectedEndDate: {
            type: Date,
            default: null
        },

        // وقت إنهاء الإجازة الفعلي (لما يضغط "إنهاء الإجازة")
        endTime: {
            type: Date,
            default: null
        },

        // مدة الإجازة بالدقائق
        duration: {
            type: Number,
            default: 0
        },

        // حالة الإجازة
        // pending = طلب في انتظار موافقة الأدمن
        // active = الإجازة شغالة فعليًا (بعد الموافقة)
        // rejected = الأدمن رفض الطلب
        // completed = الموظف رجع من الإجازة
        status: {
            type: String,
            enum: ["pending", "active", "rejected", "completed"],
            default: "pending"
        },

        // آي دي الروم والرسالة اللي اتبعت فيها إشعار طلب الإجازة للإدارة
        requestChannelId: {
            type: String,
            default: null
        },

        alertChannelId: {
            type: String,
            default: null
        },

        alertMessageId: {
            type: String,
            default: null
        },

        // آي دي الأدمن اللي وافق على الطلب (لو اتوافق عليه)
        approvedBy: {
            type: String,
            default: null
        },

        // آي دي الأدمن اللي رفض الطلب (لو اترفض)
        rejectedBy: {
            type: String,
            default: null
        },

        // سبب رفض الأدمن للطلب
        rejectionReason: {
            type: String,
            default: ""
        }
    },
    {
        timestamps: true
    }
);

leaveSessionSchema.index({ status: 1 });
leaveSessionSchema.index({ userId: 1, status: 1 });
// فحص الإجازات المنتهية في السكرولر (كل 5 دقايق) —
// من غيره كان بيعمل مسح للكولكشن كامل
leaveSessionSchema.index({ status: 1, expectedEndDate: 1 });
// جلب أحدث إجازة لموظف (زر "حالة الإجازة")
leaveSessionSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model(
    "LeaveSession",
    leaveSessionSchema
);
