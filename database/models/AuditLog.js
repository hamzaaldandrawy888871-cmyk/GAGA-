const mongoose = require("mongoose");

const auditLogSchema = new mongoose.Schema(
    {
        // الأدمن اللي نفذ العملية
        adminId: {
            type: String,
            required: true
        },

        adminUsername: {
            type: String,
            required: true
        },

        // نوع العملية
        // مثال: time_add, time_remove, money_add, money_remove,
        // reset_employee, reset_date
        action: {
            type: String,
            required: true
        },

        // الموظف اللي اتنفذت عليه العملية (لو موجود)
        targetUserId: {
            type: String,
            default: null
        },

        targetUsername: {
            type: String,
            default: null
        },

        // تفاصيل نصية مختصرة عن العملية
        // مثال: "+60 دقيقة على شيفت بتاريخ 2026-09-10"
        details: {
            type: String,
            default: ""
        }
    },
    {
        timestamps: true
    }
);

auditLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model(
    "AuditLog",
    auditLogSchema
);
