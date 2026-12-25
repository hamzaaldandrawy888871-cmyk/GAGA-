// =====================================================
// أسماء العرض — نعرض الاسم الظاهر (nickname / globalName)
// بدل اليوزر نيم في كل قوائم لوحة الأدمن
// =====================================================

function getMemberDisplayName(member) {
    if (!member) {
        return "غير معروف";
    }

    if (member.nickname) {
        return member.nickname;
    }

    if (member.user?.globalName) {
        return member.user.globalName;
    }

    return member.user?.username || "غير معروف";
}

function getDisplayLabel(user) {
    if (!user) {
        return "غير معروف";
    }

    return user.globalName || user.username || "غير معروف";
}

// دالة مرنة: لو العضو موجود في السيرفر اعرض اسمه الظاهر،
// ولو مش موجود ارجع الاسم المخزن (من الداتابيز)
function resolveDisplayName(storedName, guild, userId) {
    const member = guild?.members?.cache?.get(userId);

    if (member) {
        return getMemberDisplayName(member);
    }

    return storedName || `<@${userId}>`;
}

function compareDisplayNames(a, b) {
    return getMemberDisplayName(a).localeCompare(
        getMemberDisplayName(b),
        "ar"
    );
}

module.exports = {
    getMemberDisplayName,
    getDisplayLabel,
    resolveDisplayName,
    compareDisplayNames
};