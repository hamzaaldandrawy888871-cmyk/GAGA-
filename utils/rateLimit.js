// =====================================================
// Anti-Spam / Rate Limiting للأزرار وعناصر التفاعل
// =====================================================
// الإعدادات قابلة للتعديل من ملف .env:
//   SPAM_MIN_INTERVAL_MS  أقل فترة بين ضغطتين لنفس المستخدم (مللي ثانية) — افتراضي 900
//   SPAM_WINDOW_MS        الفترة الزمنية المستخدمة للعد (مللي ثانية) — افتراضي 10000
//   SPAM_MAX_ACTIONS      أقصى عدد ضغطات مسموح داخل الفترة — افتراضي 10
//   SPAM_BLOCK_MS         مدة الحظر المؤقت عند تجاوز الحد (مللي ثانية) — افتراضي 30000
// =====================================================

function envNumber(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

const CONFIG = {
    minIntervalMs: envNumber(process.env.SPAM_MIN_INTERVAL_MS, 900),
    windowMs: envNumber(process.env.SPAM_WINDOW_MS, 10000),
    maxActions: Math.max(1, Math.floor(envNumber(process.env.SPAM_MAX_ACTIONS, 10))),
    blockMs: envNumber(process.env.SPAM_BLOCK_MS, 30000)
};

// Map<userId, { timestamps: number[], blockedUntil: number }>
const store = new Map();

function getEntry(userId) {
    let entry = store.get(userId);
    if (!entry) {
        entry = { timestamps: [], blockedUntil: 0 };
        store.set(userId, entry);
    }
    return entry;
}

function checkRateLimit(userId) {
    const now = Date.now();
    const entry = getEntry(userId);

    const activeBlockMs = entry.blockedUntil - now;
    if (activeBlockMs > 0) {
        return {
            allowed: false,
            blocked: true,
            remainingSeconds: Math.ceil(activeBlockMs / 1000)
        };
    }

    entry.timestamps = entry.timestamps.filter(t => now - t < CONFIG.windowMs);

    entry.timestamps.push(now);

    if (entry.timestamps.length > CONFIG.maxActions) {
        entry.blockedUntil = now + CONFIG.blockMs;
        entry.timestamps = [];
        return {
            allowed: false,
            blocked: true,
            remainingSeconds: Math.ceil(CONFIG.blockMs / 1000)
        };
    }

    const last = entry.timestamps[entry.timestamps.length - 2];
    if (last && now - last < CONFIG.minIntervalMs) {
        return {
            allowed: false,
            blocked: false,
            retryAfterMs: CONFIG.minIntervalMs - (now - last)
        };
    }

    return { allowed: true };
}

function resetUser(userId) {
    store.delete(userId);
}

// تنظيف دوري للذكريات القديمة حمايةً من تسرب الذاكرة
setInterval(() => {
    const now = Date.now();
    for (const [userId, entry] of store) {
        if (entry.blockedUntil <= now && entry.timestamps.length === 0) {
            store.delete(userId);
        }
    }
}, 5 * 60 * 1000).unref();

module.exports = { checkRateLimit, resetUser, CONFIG };