import { isLocale, type Locale } from "../../../packages/shared/src/index";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text as NativeText, View, type TextProps } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFonts } from "expo-font";
import { NotoSansKhmer_400Regular, NotoSansKhmer_700Bold } from "@expo-google-fonts/noto-sans-khmer";
import en from "./en.json";
import km from "./km.json";

export type { Locale } from "../../../packages/shared/src/index";
const storageKey = "hang-kafe-language";
const LocaleContext = createContext<{ locale: Locale; setLocale: (locale: Locale) => void; translate: (text: string) => string }>({
  locale: "en", setLocale: () => {}, translate: (text) => text,
});

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, updateLocale] = useState<Locale>("en");
  const [ready, setReady] = useState(false);
  const [fontsLoaded, fontError] = useFonts({ NotoKhmer: NotoSansKhmer_400Regular, NotoKhmerBold: NotoSansKhmer_700Bold });
  useEffect(() => {
    AsyncStorage.getItem(storageKey).then((value) => {
      if (isLocale(value)) updateLocale(value);
    }).catch(() => {}).finally(() => setReady(true));
  }, []);
  const setLocale = (value: Locale) => {
    updateLocale(value);
    void AsyncStorage.setItem(storageKey, value).catch(() => {});
  };
  const translate = (text: string) => {
    const key = text.trim() as keyof typeof en;
    const value = (locale === "km" ? km[key] : en[key]) ?? text.trim();
    return text.replace(text.trim(), value);
  };
  if (!ready || (!fontsLoaded && !fontError)) return <View style={styles.loading}><ActivityIndicator color="#482719" /></View>;
  return <LocaleContext.Provider value={{ locale, setLocale, translate }}>{children}</LocaleContext.Provider>;
}

export function useLocale() { return useContext(LocaleContext); }

export function Text({ children, style, ...props }: TextProps) {
  const { locale, translate } = useLocale();
  const weight = StyleSheet.flatten(style)?.fontWeight;
  const font = locale === "km" ? { fontFamily: weight && weight !== "normal" && weight !== "400" ? "NotoKhmerBold" : "NotoKhmer", fontWeight: "normal" as const, letterSpacing: 0 } : undefined;
  return <NativeText {...props} style={[style, font]}>{typeof children === "string" ? translate(children) : children}</NativeText>;
}

export function LanguageSelector() {
  const { locale, setLocale } = useLocale();
  return <View style={styles.selector}>
    <Text style={styles.label}>Language</Text>
    <View style={styles.options}>
      {([['en', 'English'], ['km', 'ខ្មែរ']] as const).map(([value, label]) => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: locale === value }} onPress={() => setLocale(value)} style={[styles.option, locale === value && styles.selected]}>
        <NativeText style={[styles.optionText, value === "km" && styles.khmerOption, locale === value && styles.selectedText]}>{label}</NativeText>
      </Pressable>)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F6F0E7" },
  selector: { gap: 7, alignItems: "center" }, label: { color: "#352014", fontSize: 13, fontWeight: "700" },
  options: { flexDirection: "row", gap: 8 }, option: { minHeight: 44, paddingHorizontal: 18, borderRadius: 22, borderWidth: 1, borderColor: "#B7875B", justifyContent: "center" },
  selected: { backgroundColor: "#482719", borderColor: "#482719" }, optionText: { color: "#482719", fontWeight: "700", fontSize: 14 }, khmerOption: { fontFamily: "NotoKhmerBold", fontWeight: "normal" }, selectedText: { color: "#FFFDF9" },
});
