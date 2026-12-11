// 初始化 Firebase（SDK 13.5.0 已打包在 js/vendor，GitHub Pages 與離線開發都能載入）
import { CONFIG } from '../../config.js';

let sdkPromise = null;
let appPromise = null;

export function loadSdk() {
  if (!sdkPromise) sdkPromise = import('../../vendor/firebase-13.5.0.js');
  return sdkPromise;
}

export function getFirebase() {
  if (!appPromise) {
    appPromise = (async () => {
      const sdk = await loadSdk();
      const app = sdk.initializeApp(CONFIG.FIREBASE_CONFIG);
      if (CONFIG.APP_CHECK_SITE_KEY) {
        sdk.initializeAppCheck(app, {
          provider: new sdk.ReCaptchaEnterpriseProvider(CONFIG.APP_CHECK_SITE_KEY),
          isTokenAutoRefreshEnabled: true,
        });
      }
      const auth = sdk.getAuth(app);
      const fs = sdk.getFirestore(app);
      return { sdk, app, auth, fs };
    })();
  }
  return appPromise;
}
