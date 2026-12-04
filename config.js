// Jus Daylog settings.
// LOGIN & SYNC: paste your Google Apps Script web app URL between the quotes. It must start with https://script.google.com/ and end with /exec
// (Apps Script > Deploy > Manage deployments > copy the "Web app" URL).
// While API_URL is empty the app runs in DEMO mode: no login, data stays only on this device.
window.APP_CONFIG = {
  API_URL: "https://script.google.com/macros/s/AKfycbwBiV1Xv352yu55mxtXB0eQlS7U0-gHagfSll--DHKb2SODUXFeU7R4GTseHLLs7qV1/exec",
  // Optional: "Continue with Google". Paste an OAuth Web client ID (see docs/BACKEND-SETUP.md, section Google sign-in). Leave empty to hide the button.
  GOOGLE_CLIENT_ID: "",
  // Phone notifications (see docs/PUSH-SETUP.md). Firebase web app config + Web Push key.
  FIREBASE: {
    apiKey: "AIzaSyAKICDk6PZYfA_GqZuyqu6JUn398ShAqaI",
    authDomain: "jus-daylog.firebaseapp.com",
    projectId: "jus-daylog",
    messagingSenderId: "673033166190",
    appId: "1:673033166190:web:bc45b64e0a1f4fde3e357f"
  },
  VAPID_KEY: "BCTYOW9J9tEpNW07ytDIO_94RLpU1b61doOue-oNmIp_2kfZyC1a8tlLQTAL8essC5zPrNhJuOz3dAW_ysNTaVY",
  // Optional: link to your Android APK (upload it to GitHub and paste its link). Leave empty to show how to make one.
  APK_URL: "",
  // Longest task name. The Apps Script allows 40 unless you raise it there too (see UPGRADE.md, step 5).
  TASK_NAME_MAX: 40,
  APP_NAME: "Jus Daylog",
  APP_URL: "https://juszeeshan.github.io/jus-Daylog/"
};
