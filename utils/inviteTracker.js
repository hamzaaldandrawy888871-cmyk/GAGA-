// =====================================================
// متتبع الدعوات (Invite Tracker) — لمعرفة مين دخّل العضو السيرفر
// =====================================================

// Map<guildId, Map<inviteCode, { uses: number, inviterId: string | null, inviterTag: string | null }>>
const guildInvitesCache = new Map();

async function cacheGuildInvites(guild) {
    if (!guild?.invites) return;
    try {
        const invites = await guild.invites.fetch();
        const codeMap = new Map();
        for (const inv of invites.values()) {
            codeMap.set(inv.code, {
                uses: inv.uses || 0,
                inviterId: inv.inviter?.id || null,
                inviterTag: inv.inviter?.username || null
            });
        }
        guildInvitesCache.set(guild.id, codeMap);
    } catch {
        // لو البوت معهوش صلاحية ManageGuild في السيرفر
    }
}

async function resolveInviterForMember(guild) {
    if (!guild?.invites) return null;
    try {
        const oldInvites = guildInvitesCache.get(guild.id) || new Map();
        const newInvites = await guild.invites.fetch();

        let usedInvite = null;
        for (const inv of newInvites.values()) {
            const prev = oldInvites.get(inv.code);
            if (prev && (inv.uses || 0) > prev.uses) {
                usedInvite = inv;
                break;
            }
            if (!prev && (inv.uses || 0) > 0) {
                usedInvite = inv;
                break;
            }
        }

        // تحديث الكاش بالوضع الجديد
        const updatedMap = new Map();
        for (const inv of newInvites.values()) {
            updatedMap.set(inv.code, {
                uses: inv.uses || 0,
                inviterId: inv.inviter?.id || null,
                inviterTag: inv.inviter?.username || null
            });
        }
        guildInvitesCache.set(guild.id, updatedMap);

        if (!usedInvite) return null;

        return {
            code: usedInvite.code,
            uses: usedInvite.uses || 0,
            inviterId: usedInvite.inviter?.id || null,
            inviterTag: usedInvite.inviter?.username || null
        };
    } catch {
        return null;
    }
}

module.exports = {
    cacheGuildInvites,
    resolveInviterForMember
};
