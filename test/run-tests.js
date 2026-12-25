const assert = require("assert");
const { isNetworkError } = require("../utils/network");
const { checkRateLimit, resetUser } = require("../utils/rateLimit");
const { getCairoDateString, getCairoDayRange } = require("../utils/time");
const { buildTaskFormPayload, buildSelectionFormPayload } = require("../utils/taskForm");
const { buildLeavePanel } = require("../utils/forms");
const { createAdminDashboard } = require("../utils/adminPanel");
const { buildRadioInfoPayload } = require("../utils/radioPanel");
const { buildBotMessagePayload, formatLargeDmContent } = require("../utils/messaging");

// 1. Network error helper
assert.strictEqual(isNetworkError({ code: "ECONNRESET" }), true);
assert.strictEqual(isNetworkError({ name: "FetchError" }), true);
assert.strictEqual(isNetworkError({ code: "OTHER" }), false);

// 2. Rate limiter
resetUser("test-user");
assert.strictEqual(checkRateLimit("test-user").allowed, true);
resetUser("test-user");

// 3. Cairo time utils
const dateStr = getCairoDateString(new Date("2026-06-15T12:00:00Z"));
assert.match(dateStr, /^\d{4}-\d{2}-\d{2}$/);
const range = getCairoDayRange(dateStr);
assert.ok(range.start instanceof Date && range.end instanceof Date);
assert.ok(range.end.getTime() > range.start.getTime());

// 4. Task & Leave & Admin UI builders (2 forms, 3 warns)
const taskPayload = buildTaskFormPayload([
    { userId: "111", username: "a", warnLevel: 0 },
    { userId: "222", username: "b", warnLevel: 3 }
]);
assert.strictEqual(taskPayload.embeds.length, 1);
assert.strictEqual(taskPayload.components.length, 1);
assert.strictEqual(taskPayload.components[0].components.length, 3);
const statusFields = taskPayload.embeds[0].data.fields;
assert.ok(statusFields.some((f) => f.value.includes("~~<@222>~~") && f.value.includes("تحت التحقيق") && f.value.includes("3/3")));

const selPayload = buildSelectionFormPayload(
    { userIds: ["111"], lastUpdatedBy: "999", lastUpdatedAt: new Date() },
    new Map([["111", { userId: "111", warnLevel: 1 }]])
);
assert.strictEqual(selPayload.embeds.length, 1);
assert.strictEqual(selPayload.components.length, 1);
assert.strictEqual(selPayload.components[0].components.length, 5);
assert.ok(selPayload.embeds[0].data.fields[0].value.includes("<@111>"));

const leavePanel = buildLeavePanel();
assert.ok(leavePanel.components.length === 1);
assert.ok((leavePanel.files && leavePanel.files.length >= 1) || (leavePanel.embeds && leavePanel.embeds.length === 1));

const adminPanel = createAdminDashboard({
    isWhitelisted: true,
    canManageLeaves: true,
    canDeleteOrReset: true,
    canManageWarns: true,
    canManageMemberRoles: true,
    canSendMessages: true
});
assert.ok(adminPanel.components.length >= 2);

// 5. Messaging payload (normal FayeZ-style + embed optional + large DM font)
const normalPayload = buildBotMessagePayload("سيتم توقيف البوت للإصلاحات", {
    title: "⚠️ خبر مهم",
    mention: "@everyone",
    imageUrl: "https://example.com/banner.png"
});
assert.ok(normalPayload.content.includes("## ⚠️ خبر مهم"));
assert.ok(normalPayload.content.includes("@everyone"));
assert.deepStrictEqual(normalPayload.files, ["https://example.com/banner.png"]);
assert.strictEqual(normalPayload.embeds, undefined);

const embedPayload = buildBotMessagePayload("تنويه مهم @everyone", {
    title: "⚠️ تنويه هام",
    imageUrl: "https://example.com/banner.png",
    style: "embed"
});
assert.strictEqual(embedPayload.content, "@everyone");
assert.strictEqual(embedPayload.embeds[0].data.title, "⚠️ تنويه هام");
assert.strictEqual(embedPayload.embeds[0].data.image.url, "https://example.com/banner.png");

const dmText = formatLargeDmContent("تفاصيل الرسالة", { title: "تنبيه" });
assert.ok(dmText.startsWith("## تنبيه"));

// 6. Dynamic Radio Info image rendering
(async () => {
    const radioPayload = await buildRadioInfoPayload({
        radioNumber: "300",
        password: "707",
        userId: "123",
        creatorName: "Reko"
    });
    assert.strictEqual(radioPayload.content, "@everyone");
    assert.ok(Array.isArray(radioPayload.files) && radioPayload.files.length === 1);
    console.log("✅ All unit tests passed!");
})();
