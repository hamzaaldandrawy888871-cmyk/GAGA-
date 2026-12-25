const { Events } = require("discord.js");
const TaskMember = require("../database/models/TaskMember");
const TaskSelection = require("../database/models/TaskSelection");
const { refreshTaskForm } = require("../utils/taskForm");

module.exports = {
    name: Events.GuildMemberRemove,

    async execute(member) {
        try {
            if (member.id) {
                member.guild?.members.cache.delete(member.id);

                // لو العضو مسجل في فورم التاسكات والورنات نشيله فورًا ونحدث الفورم
                const removed = await TaskMember.findOneAndDelete({ userId: member.id });
                if (removed) {
                    await TaskSelection.updateOne(
                        { key: "active_selection" },
                        { $pull: { userIds: member.id } }
                    ).catch(() => null);
                    await refreshTaskForm(member.client);
                }
            }

            console.log(
                `🚪 عضو خرج من السيرفر: ${member.user?.username || member.id} (${member.id})`
            );
        } catch (error) {
            console.error("❌ GuildMemberRemove Error:", error);
        }
    }
};
