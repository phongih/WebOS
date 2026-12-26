/* Known third-party hosts. A match on the host is an observation of the provider, not a guess. */
export interface KnownProvider {
  type: string;
  provider: string;
  purpose: string;
}
const T: [RegExp, string, string, string][] = [
  [/(^|\.)googletagmanager\.com$/, "tag_manager", "Google Tag Manager", "tag_management"],
  [/(^|\.)google-analytics\.com$/, "analytics", "Google Analytics", "website_analytics"],
  [/(^|\.)(connect\.facebook\.net|facebook\.com)$/, "marketing", "Meta", "social_and_ads"],
  [/(^|\.)(maps\.google\.com|maps\.googleapis\.com)$/, "maps", "Google Maps", "location"],
  [/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/, "video", "YouTube", "video_embed"],
  [/(^|\.)vimeo\.com$/, "video", "Vimeo", "video_embed"],
  [/(^|\.)(js\.stripe\.com|checkout\.stripe\.com)$/, "payment", "Stripe", "payment"],
  [/(^|\.)paypal\.com$/, "payment", "PayPal", "payment"],
  [/(^|\.)vnpayment\.vn$/, "payment", "VNPAY", "payment"],
  [/(^|\.)momo\.vn$/, "payment", "MoMo", "payment"],
  [/(^|\.)(hsforms\.(net|com)|hs-scripts\.com)$/, "crm", "HubSpot", "crm"],
  [/(^|\.)(list-manage\.com|chimpstatic\.com)$/, "marketing", "Mailchimp", "email_marketing"],
  [/(^|\.)(zalo\.me|sp\.zalo\.me)$/, "chat", "Zalo", "customer_chat"],
  [/(^|\.)tawk\.to$/, "chat", "tawk.to", "customer_chat"],
  [/(^|\.)hotjar\.com$/, "analytics", "Hotjar", "behaviour_analytics"],
  [/(^|\.)(fonts\.googleapis\.com|fonts\.gstatic\.com)$/, "fonts", "Google Fonts", "web_fonts"],
  [/(^|\.)recaptcha\.net$/, "security", "Google reCAPTCHA", "bot_protection"],
];
export function knownProvider(url: URL): KnownProvider | null {
  if (/(^|\.)google\.[a-z.]+$/.test(url.hostname)) {
    if (url.pathname.startsWith("/maps"))
      return { type: "maps", provider: "Google Maps", purpose: "location" };
    if (url.pathname.startsWith("/recaptcha"))
      return { type: "security", provider: "Google reCAPTCHA", purpose: "bot_protection" };
  }
  const m = T.find(([re]) => re.test(url.hostname));
  return m ? { type: m[1], provider: m[2], purpose: m[3] } : null;
}
