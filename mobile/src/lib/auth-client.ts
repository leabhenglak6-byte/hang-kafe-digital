import { createAuthClient } from "better-auth/react";
import { expoClient } from "@better-auth/expo/client";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

export const authBaseURL = process.env.EXPO_PUBLIC_AUTH_URL ?? "https://hang-kafe-auth.apihangkafedigitalcom.workers.dev";
const webAuthStorage = {
  getItemAsync: (key: string) => AsyncStorage.getItem(key),
  setItemAsync: (key: string, value: string) => AsyncStorage.setItem(key, value),
  deleteItemAsync: (key: string) => AsyncStorage.removeItem(key),
};

export const authClient = createAuthClient({
  baseURL: authBaseURL,
  fetchOptions: {
    timeout: 15_000,
  },
  plugins: [
    expoClient({
      scheme: "hangkafedigital",
      storagePrefix: "hang-kafe-auth",
      storage: Platform.OS === "web" ? webAuthStorage : SecureStore,
    }),
  ],
});
