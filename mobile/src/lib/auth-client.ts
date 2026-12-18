import { createAuthClient } from "better-auth/react";
import { expoClient } from "@better-auth/expo/client";
import * as SecureStore from "expo-secure-store";

export const authBaseURL = process.env.EXPO_PUBLIC_AUTH_URL ?? "https://hang-kafe-auth.apihangkafedigitalcom.workers.dev";

export const authClient = createAuthClient({
  baseURL: authBaseURL,
  fetchOptions: {
    timeout: 15_000,
  },
  plugins: [
    expoClient({
      scheme: "hangkafedigital",
      storagePrefix: "hang-kafe-auth",
      storage: SecureStore,
    }),
  ],
});
