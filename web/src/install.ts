/** Odie in a phone's browser, not the home-screen app: full screen, notifications and links work better from the icon. */
export function isStandalone(): boolean {
  return typeof window !== "undefined" && (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);
}

export function isPhone(ua: string = typeof navigator !== "undefined" ? navigator.userAgent : ""): boolean {
  return /iPhone|iPod|Android.*Mobile/i.test(ua);
}

/** Whether the chat's top bar must sit lower: Odie opened from an iPhone's or iPad's Home Screen. Recent iOS draws
 *  its own blur over the top of a Home Screen app, reaching about 23px below the status bar, and no page style can
 *  remove it (WebKit bug 301994, still open in December 2026): the face and name in the bar looked "behind glass".
 *    from the Home Screen on an iPhone -> true (the bar moves below the blur)
 *    in Safari on the same iPhone      -> false (Safari draws no such blur)
 *    from the Home Screen on Android   -> false */
export function sitsUnderSystemBlur({ standalone, ua }: { standalone: boolean; ua: string }): boolean {
  const apple = /iPhone|iPod|iPad/i.test(ua);
  return standalone && apple;
}

/** Marks the page when sitsUnderSystemBlur, for styles.css to move the chat's top bar down. */
export function markHomeScreen(): void {
  if (typeof document === "undefined") return;
  if (sitsUnderSystemBlur({ standalone: isStandalone(), ua: navigator.userAgent })) {
    document.documentElement.dataset.homeScreen = "ios";
  }
}

export function shouldNudge({ standalone, phone, dismissed }: { standalone: boolean; phone: boolean; dismissed: boolean }): boolean {
  return phone && !standalone && !dismissed;
}

const KEY = "odie.installNudge.dismissed";

export function nudgeDismissed(): boolean {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

export function dismissNudge(): void {
  try { localStorage.setItem(KEY, "1"); } catch { /* private mode: it shows again next time */ }
}
