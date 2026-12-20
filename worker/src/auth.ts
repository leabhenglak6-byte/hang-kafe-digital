import { betterAuth } from "better-auth";
import { bearer } from "better-auth/plugins";
import { expo } from "@better-auth/expo";
import type { Env } from "./types";

export function createAuth(env: Env) {
  return betterAuth({
    appName: "Hang Kafe Digital",
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    trustedOrigins: [
      "hangkafedigital://",
      "exp://",
      "exp://**",
      "http://localhost:8081",
      "http://localhost:8082",
      "http://localhost:19006",
    ],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      // Configure sendResetPassword once an email provider credential is available.
    },
    user: {
      additionalFields: {
        role: {
          type: ["owner", "manager", "cashier", "user"],
          required: false,
          defaultValue: "user",
          input: false,
        },
      },
    },
    plugins: [expo(), bearer()],
    advanced: {
      // The browser client runs on a separate origin from the Worker, so its
      // session cookie must be sent with credentialed cross-origin requests.
      defaultCookieAttributes: { sameSite: "none", secure: true },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
  });
}
