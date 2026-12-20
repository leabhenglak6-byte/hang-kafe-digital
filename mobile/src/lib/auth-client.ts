import { createAuthClient } from "better-auth/react";
import { expoClient } from "@better-auth/expo/client";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

export const authBaseURL = process.env.EXPO_PUBLIC_AUTH_URL ?? "https://hang-kafe-auth.apihangkafedigitalcom.workers.dev";
const bearerTokenKey = "hang-kafe-auth_bearer_token";
const webAuthStorage = {
  getItem: (key: string) => globalThis.localStorage?.getItem(key) ?? null,
  getItemAsync: (key: string) => AsyncStorage.getItem(key),
  setItem: (key: string, value: string) => globalThis.localStorage?.setItem(key, value),
  setItemAsync: (key: string, value: string) => AsyncStorage.setItem(key, value),
};

export async function getAuthToken() {
  if (Platform.OS === "web") {
    try {
      const browserToken = globalThis.localStorage?.getItem(bearerTokenKey);
      if (browserToken) return browserToken;
    } catch {}
    return (await AsyncStorage.getItem(bearerTokenKey)) ?? undefined;
  }
  return (await SecureStore.getItemAsync(bearerTokenKey)) ?? undefined;
}

export async function storeAuthToken(token: string | null) {
  if (Platform.OS === "web") {
    try {
      if (token) globalThis.localStorage?.setItem(bearerTokenKey, token);
      else globalThis.localStorage?.removeItem(bearerTokenKey);
    } catch {}
    if (token) await AsyncStorage.setItem(bearerTokenKey, token);
    else await AsyncStorage.removeItem(bearerTokenKey);
  } else if (token) await SecureStore.setItemAsync(bearerTokenKey, token);
  else await SecureStore.deleteItemAsync(bearerTokenKey);
}

export const authClient = createAuthClient({
  baseURL: authBaseURL,
  fetchOptions: {
    timeout: 15_000,
    credentials: "include",
    onRequest: async (request) => {
      const path = new URL(request.url).pathname;
      if (path.endsWith("/sign-in/email") || path.endsWith("/sign-up/email")) return;
      const token = await getAuthToken();
      if (token) request.headers.set("Authorization", `Bearer ${token}`);
      return request;
    },
    onSuccess: async ({ request, response }) => {
      const token = response.headers.get("set-auth-token");
      if (token) await storeAuthToken(token);
      if (String(request.url).endsWith("/sign-out")) await storeAuthToken(null);
    },
  },
  plugins: [
    expoClient({
      scheme: "hangkafedigital",
      storagePrefix: "hang-kafe-auth",
      storage: Platform.OS === "web" ? webAuthStorage : SecureStore,
    }),
  ],
});
