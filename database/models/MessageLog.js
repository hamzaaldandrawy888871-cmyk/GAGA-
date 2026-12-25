const mongoose = require("mongoose");

const messageLogSchema = new mongoose.Schema(
    {
        // الأدمن اللي بعت الرسالة
        senderId: {
            type: String,
            required: true
        },

        senderUsername: {
            type: String,
            required: true
        },

        // نوع الوجهة: خاص (dm) أو روم (channel)
        targetType: {
            type: String,
            enum: ["dm", "channel"],
            required: true
        },

        // آي دي الشخص أو الروم اللي اتبعتله الرسالة
        targetId: {
            type: String,
            required: true
        },

        // اسم الشخص أو الروم (للعرض في اللوج)
        targetLabel: {
            type: String,
            default: ""
        },

        // نص الرسالة اللي اتبعتت
        content: {
            type: String,
            required: true
        }
    },
    {
        timestamps: true
    }
);

messageLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model(
    "MessageLog",
    messageLogSchema
);
