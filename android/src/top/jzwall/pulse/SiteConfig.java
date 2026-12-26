package top.jzwall.pulse;

import java.util.Locale;

final class SiteConfig {
    static final String BASE_URL = "https://jz-wall.top";
    static final String HOST = "jz-wall.top";
    static final String WWW_HOST = "www.jz-wall.top";
    static final String EVENTS_URL = BASE_URL + "/api/v1/events";

    // 聚合登录（QQ/微信）涉及的第三方域名，这些导航必须留在 WebView 内完成。
    private static final String[] OAUTH_HOSTS = {
            "az0.cn",
            "mapay.cn",
            "qq.com",
            "weixin.qq.com",
            "wx.qq.com",
            "weixinbridge.com",
            "weixin.com",
    };

    static boolean isSiteHost(String host) {
        return HOST.equalsIgnoreCase(host) || WWW_HOST.equalsIgnoreCase(host);
    }

    static boolean isOAuthHost(String host) {
        if (host == null) return false;
        String h = host.trim().toLowerCase(Locale.ROOT);
        if (h.endsWith(".")) h = h.substring(0, h.length() - 1);
        if (h.isEmpty()) return false;
        for (String domain : OAUTH_HOSTS) {
            if (h.equals(domain) || h.endsWith("." + domain)) return true;
        }
        return false;
    }

    static String postUrl(long postId) {
        return BASE_URL + "/post/" + postId;
    }

    private SiteConfig() {
    }
}
