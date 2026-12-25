const { Events, ChannelType, PermissionFlagsBits } = require("discord.js");
const LockedVoiceChannel = require("../database/models/LockedVoiceChannel");

module.exports = {
    name: Events.ChannelUpdate,

    async execute(oldChannel, newChannel) {
        try {
            if (
                !newChannel ||
                (newChannel.type !== ChannelType.GuildVoice &&
                    newChannel.type !== ChannelType.GuildStageVoice)
            ) {
                return;
            }

            const locked = await LockedVoiceChannel.findOne({ channelId: newChannel.id }).lean();
            if (!locked) return;

            const everyoneOverwrite = newChannel.permissionOverwrites?.cache?.get(newChannel.guild.id);
            const isStillLocked = everyoneOverwrite?.deny?.has(PermissionFlagsBits.Connect) ?? false;

            // لو اتشال قفل الـ Connect يدويًا في ديسكورد، نشيله تلقائيًا من قائمة المقفول بالبوت
            if (!isStillLocked) {
                await LockedVoiceChannel.deleteOne({ channelId: newChannel.id }).catch(() => null);
            }
        } catch (error) {
            console.error("❌ ChannelUpdate Error:", error.message);
        }
    }
};
