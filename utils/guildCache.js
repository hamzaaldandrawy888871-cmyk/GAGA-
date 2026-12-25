// =====================================================
// تحميل أعضاء السيرفر في الخلفية من غير ما نستنى
// - بيشتغل من غير ما يعلق الرد على التفاعل
// - لو الطلب فشل بسبب مشكلة اتصال، ميبوظش أي حاجة
// =====================================================

const pendingFetches = new Set();

function fetchGuildMembers(guild) {
    if (!guild) {
        return;
    }

    if (pendingFetches.has(guild.id)) {
        return;
    }

    pendingFetches.add(guild.id);

    guild.members
        .fetch()
        .then(() => pendingFetches.delete(guild.id))
        .catch(() => pendingFetches.delete(guild.id));
}

function getCachedMembers(guild) {
    return guild
        ? [...guild.members.cache.values()]
        : [];
}

module.exports = {
    fetchGuildMembers,
    getCachedMembers
};