const mongoose = require("mongoose");

const lockedVoiceChannelSchema = new mongoose.Schema(
    {
        channelId: {
            type: String,
            required: true,
            unique: true
        },
        guildId: {
            type: String,
            required: true
        },
        channelName: {
            type: String,
            default: ""
        },
        lockedBy: {
            type: String,
            required: true
        },
        // حفظ حالة صلاحية Connect السابقة لـ @everyone لاستعادتها عند الفتح
        prevEveryoneConnect: {
            type: Boolean,
            default: null
        },
        // حفظ صلاحيات Connect السابقة للرولات اللي كانت مسموح لها داخل الفويس
        prevRoleConnects: {
            type: [
                {
                    targetId: String,
                    prevConnect: Boolean
                }
            ],
            default: []
        },
        lockedAt: {
            type: Date,
            default: Date.now
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model("LockedVoiceChannel", lockedVoiceChannelSchema);
