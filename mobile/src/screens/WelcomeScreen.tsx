import { Image, Pressable, SafeAreaView, View, useWindowDimensions } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useLocale, Text } from "../i18n/LocaleProvider";
import { LineIcon } from "../components/LineIcon";
import { styles } from "../styles";

type Props = { onNavigate: (screen: "login" | "register") => void };

export function WelcomeScreen({ onNavigate }: Props) {
  const { width } = useWindowDimensions();
  const { locale, setLocale } = useLocale();

  return <SafeAreaView style={styles.welcomeSafe}>
    <StatusBar style="dark" />
    <View style={[styles.welcomePage, width >= 760 && styles.welcomeWide]}>
      <View style={styles.welcomeTopBar}>
        <View style={styles.welcomeBrandLockup}>
          <Image source={require("../../assets/hang-kafe-logo.jpeg")} resizeMode="cover" style={styles.welcomeSmallLogo} accessibilityLabel="Hang Kafe Digital logo" />
          <View>
            <Text style={styles.welcomeBrand}>HANG KAFE</Text>
            <Text style={styles.welcomeBrandSub}>DIGITAL</Text>
          </View>
        </View>
        <View style={styles.welcomeLanguagePill} accessibilityLabel="Choose language">
          <Pressable accessibilityRole="button" accessibilityState={{ selected: locale === "en" }} onPress={() => setLocale("en")} style={[styles.welcomeLanguageOption, locale === "en" && styles.welcomeLanguageSelected]}>
            <Text style={[styles.welcomeLanguageText, locale === "en" && styles.welcomeLanguageSelectedText]}>EN</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: locale === "km" }} onPress={() => setLocale("km")} style={[styles.welcomeLanguageOption, locale === "km" && styles.welcomeLanguageSelected]}>
            <Text style={[styles.welcomeLanguageText, locale === "km" && styles.welcomeLanguageSelectedText]}>ខ្មែរ</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.welcomeHero}>
        <View pointerEvents="none" style={styles.welcomeHeroGlow} />
        <View style={styles.welcomeCupHalo}>
          <View style={styles.welcomeCupBadge}><LineIcon name="coffee" size={48} color="#FFFDF9" /></View>
          <View style={styles.welcomeSteamOne} />
          <View style={styles.welcomeSteamTwo} />
        </View>
        <Text style={styles.welcomeEyebrow}>YOUR DAILY CAFÉ COMPANION</Text>
      </View>

      <View style={styles.welcomeCard}>
        <View style={styles.welcomeCardHandle} />
        <Text style={styles.welcomeHeading}>Welcome to Hang Kafe</Text>
        <Text style={styles.welcomeDescription}>Order your favorites, keep the barista flow moving, and make every cup count.</Text>
        <Pressable accessibilityRole="button" onPress={() => onNavigate("login")} style={styles.welcomePrimary}>
          <Text style={styles.welcomePrimaryText}>Sign In</Text>
          <Text style={styles.welcomeArrow}>→</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => onNavigate("register")} style={styles.welcomeSecondary}>
          <Text style={styles.welcomeSecondaryText}>Create an account</Text>
        </Pressable>
        <Text style={styles.welcomeFooter}>A LITTLE WARMTH IN EVERY CUP</Text>
      </View>
    </View>
  </SafeAreaView>;
}
