const mongoose = require("mongoose");

const taskMemberSchema = new mongoose.Schema(
    {
        userId: {
            type: String,
            required: true,
            unique: true
        },
        username: {
            type: String,
            required: true
        },
        warnLevel: {
            type: Number,
            default: 0,
            min: 0,
            max: 3
        },
        addedBy: {
            type: String,
            default: null
        },
        lastWarnReason: {
            type: String,
            default: ""
        },
        lastWarnAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

taskMemberSchema.index({ warnLevel: -1, username: 1 });

module.exports = mongoose.model("TaskMember", taskMemberSchema);
