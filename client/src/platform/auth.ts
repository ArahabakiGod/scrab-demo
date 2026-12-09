import { registerPlugin } from "@capacitor/core";
import { isNative } from "./app";

export type GoogleSignInKind = "native" | "dev" | "none";

export interface NativeGoogleProvider {
  signIn(): Promise<string>;
}

interface PlayGamesPlugin {
  signIn(options: { serverClientId: string }): Promise<{ code: string }>;
}
const PlayGames = registerPlugin<PlayGamesPlugin>("PlayGames");

export class SignInCancelled extends Error {
  constructor() {
    super("Sign-in cancelled");
  }
}

function nativeProvider(): NativeGoogleProvider | null {
  const serverClientId = (import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined)?.trim();
  if (!serverClientId) return null;
  return {
    async signIn() {
      try {
        const { code } = await PlayGames.signIn({ serverClientId });
        return `pgs:${code}`;
      } catch (e) {
        if ((e as { code?: string } | null)?.code === "cancelled") throw new SignInCancelled();
        throw e;
      }
    },
  };
}

const devEnabled = import.meta.env.DEV && import.meta.env.VITE_SCRAB_DEV_AUTH === "1";

export const googleSignInKind: GoogleSignInKind = isNative ? (nativeProvider() ? "native" : "none") : devEnabled ? "dev" : "none";

export async function signInWithGoogle(devName?: string): Promise<string> {
  const native = nativeProvider();
  if (googleSignInKind === "native" && native) return native.signIn();
  if (devEnabled && googleSignInKind === "dev") {
    const name = devName?.trim();
    if (!name) throw new SignInCancelled();
    return `dev:${name}`;
  }
  throw new Error("Google sign-in is not available on this platform");
}
