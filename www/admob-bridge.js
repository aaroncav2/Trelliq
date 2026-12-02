/* Trelliq — Non-Intrusive AdMob & Native Android Export Bridge
   Follows the LedgerPulse Capacitor 6 Play Store Playbook:
   - Bottom Adaptive Banner docked cleanly with 56px reserved backdrop (native Android only)
   - Interstitial ad with strict 5-minute cooldown, shown ONLY after completed Export JSON or Print/PDF
   - Never shown on startup, panning/zooming, object editing, OCR, or line coding
   - Native Android file export via @capacitor/filesystem + @capacitor/share (fixes WebView blob download)
*/
(() => {
  'use strict';

  // =========================================================================
  // REPLACE THESE TWO IDs WITH YOUR NEW TRELLIQ AD UNIT IDs FROM ADMOB
  // (Publisher ID: pub-3803404376404349 — create a new Android app "Trelliq"
  //  in AdMob, then paste the Banner and Interstitial Ad Unit IDs below.)
  // =========================================================================
  const TRELLIQ_BANNER_AD_UNIT_ID = 'ca-app-pub-3803404376404349/REPLACE_WITH_TRELLIQ_BANNER_ID';
  const TRELLIQ_INTERSTITIAL_AD_UNIT_ID = 'ca-app-pub-3803404376404349/REPLACE_WITH_TRELLIQ_INTERSTITIAL_ID';

  // Google official Android test IDs (used automatically if placeholders are not yet replaced)
  const TEST_BANNER_ID = 'ca-app-pub-3940256099942544/6300978111';
  const TEST_INTERSTITIAL_ID = 'ca-app-pub-3940256099942544/1033173712';

  const INTERSTITIAL_COOLDOWN_MS = 5 * 60 * 1000; // Strict 5-minute cooldown
  const LAST_INTERSTITIAL_KEY = 'trelliq.ads.lastInterstitialAt';

  const isPlaceholder = id => !id || id.includes('REPLACE_WITH_');
  const getCap = () => window.Capacitor || null;
  const isNativeAndroid = () => {
    const cap = getCap();
    return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform() && cap.getPlatform?.() === 'android');
  };
  const getPlugin = name => getCap()?.Plugins?.[name] || null;

  let initialized = false;
  let interstitialReady = false;
  let interstitialLoading = false;

  async function initAds() {
    if (initialized || !isNativeAndroid()) return;
    const AdMob = getPlugin('AdMob');
    if (!AdMob) return;
    initialized = true;

    const useTestMode = isPlaceholder(TRELLIQ_BANNER_AD_UNIT_ID) || isPlaceholder(TRELLIQ_INTERSTITIAL_AD_UNIT_ID);
    const bannerId = useTestMode ? TEST_BANNER_ID : TRELLIQ_BANNER_AD_UNIT_ID;

    try {
      await AdMob.initialize({
        initializeForTesting: useTestMode
      });

      // Show bottom adaptive banner and reserve 56px space in the app shell
      await AdMob.showBanner({
        adId: bannerId,
        adSize: 'ADAPTIVE_BANNER',
        position: 'BOTTOM_CENTER',
        margin: 0,
        isTesting: useTestMode
      });
      document.body.classList.add('admob-banner-active');

      // Preload first interstitial silently in the background
      preloadInterstitial(useTestMode);
    } catch (err) {
      console.warn('Trelliq AdMob init skipped:', err);
    }
  }

  async function preloadInterstitial(forceTest = null) {
    if (!isNativeAndroid() || interstitialReady || interstitialLoading) return;
    const AdMob = getPlugin('AdMob');
    if (!AdMob) return;
    interstitialLoading = true;
    const useTestMode = forceTest !== null ? forceTest : isPlaceholder(TRELLIQ_INTERSTITIAL_AD_UNIT_ID);
    const adId = useTestMode ? TEST_INTERSTITIAL_ID : TRELLIQ_INTERSTITIAL_AD_UNIT_ID;
    try {
      await AdMob.prepareInterstitial({
        adId,
        isTesting: useTestMode
      });
      interstitialReady = true;
    } catch (err) {
      interstitialReady = false;
      console.warn('Trelliq interstitial preload failed:', err);
    } finally {
      interstitialLoading = false;
    }
  }

  async function maybeShowInterstitial(reason = 'export') {
    if (!isNativeAndroid()) return false;
    const AdMob = getPlugin('AdMob');
    if (!AdMob) return false;

    const now = Date.now();
    let lastAt = 0;
    try { lastAt = Number(localStorage.getItem(LAST_INTERSTITIAL_KEY) || 0); } catch (_) {}
    if (now - lastAt < INTERSTITIAL_COOLDOWN_MS) return false;

    if (!interstitialReady) {
      preloadInterstitial();
      return false;
    }

    try {
      interstitialReady = false;
      try { localStorage.setItem(LAST_INTERSTITIAL_KEY, String(now)); } catch (_) {}
      await AdMob.showInterstitial();
      // Silently prepare the next one after a short delay
      setTimeout(() => preloadInterstitial(), 2500);
      return true;
    } catch (err) {
      console.warn(`Trelliq interstitial (${reason}) skipped:`, err);
      return false;
    }
  }

  // Native Android file export via Capacitor Filesystem + Share
  async function saveAndShareFile(filename, contentText, mimeType = 'application/json') {
    if (!isNativeAndroid()) return false;
    const Filesystem = getPlugin('Filesystem');
    const Share = getPlugin('Share');
    if (!Filesystem) return false;

    const safeName = String(filename || 'trelliq-backup.json').replace(/[^a-zA-Z0-9._-]+/g, '_');

    // 1. Best-effort persistent copy in Documents/Trelliq/
    try {
      await Filesystem.writeFile({
        path: `Trelliq/${safeName}`,
        data: contentText,
        directory: 'DOCUMENTS',
        encoding: 'utf8',
        recursive: true
      });
    } catch (_) {
      // Ignore scoped-storage restrictions on Documents; Cache + Share always succeeds
    }

    // 2. Write to CACHE and open Android Share sheet so user can save to Drive, Files, or Email
    try {
      const res = await Filesystem.writeFile({
        path: safeName,
        data: contentText,
        directory: 'CACHE',
        encoding: 'utf8',
        recursive: true
      });
      if (Share && res?.uri) {
        await Share.share({
          title: safeName,
          text: `Trelliq export: ${safeName}`,
          url: res.uri,
          dialogTitle: 'Save or share Trelliq backup'
        });
      }
      return true;
    } catch (err) {
      console.warn('TrelliqNative.saveAndShareFile failed:', err);
      return false;
    }
  }

  window.TrelliqAds = { initAds, maybeShowInterstitial, isNativeAndroid };
  window.TrelliqNative = { isNativeAndroid, saveAndShareFile };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(initAds, 900));
  } else {
    setTimeout(initAds, 900);
  }
})();
