// =====================================================
// أخطاء الشبكة المؤقتة المشتركة (لإعادة المحاولة بدون انهيار)
// =====================================================

const NETWORK_ERROR_CODES = new Set([
    "UND_ERR_CONNECT_TIMEOUT",
    "UND_ERR_SOCKET",
    "UND_ERR_HEADERS_TIMEOUT",
    "UND_ERR_BODY_TIMEOUT",
    "ECONNRESET",
    "ECONNREFUSED",
    "ENOTFOUND",
    "ETIMEDOUT",
    "EAI_AGAIN",
    "ENETUNREACH",
    "EHOSTUNREACH",
    "EPIPE"
]);

function isNetworkError(error) {
    if (!error) return false;
    if (NETWORK_ERROR_CODES.has(error.code)) return true;
    const name = error.name || "";
    return name === "FetchError" || name === "AbortError";
}

module.exports = {
    NETWORK_ERROR_CODES,
    isNetworkError
};
