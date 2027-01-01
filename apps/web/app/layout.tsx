import type { ReactNode } from "react";
import "./styles.css";
import "./controls.css";
import { CashierThemeProvider } from "./cashier-theme";

export const metadata = {
  title: "Hang Kafe POS",
  description: "Cross-platform multi-tenant point of sale workspace",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const configuredColor = process.env.CASHIER_THEME_COLOR ?? "";
  const color = /^#[0-9a-fA-F]{6}$/.test(configuredColor) ? configuredColor : "#68459f";
  return (
    <html lang="en">
      <body><CashierThemeProvider color={color}>{children}</CashierThemeProvider></body>
    </html>
  );
}
