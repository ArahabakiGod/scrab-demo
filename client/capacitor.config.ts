import type { CapacitorConfig } from "@capacitor/cli";

const trial = process.env.SCRAB_TRIAL === "1";

const config: CapacitorConfig = {
  appId: "com.scrab.game",
  appName: "Scrab",
  webDir: "dist",
  android: {
    backgroundColor: "#F3E3C3",
  },
  plugins: {
    SystemBars: { insetsHandling: "disable" },
  },
  ...(trial ? { server: { androidScheme: "http", cleartext: true } } : {}),
};

export default config;
