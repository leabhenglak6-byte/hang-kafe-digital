import { Image, Pressable, SafeAreaView, View, useWindowDimensions } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useLocale, Text } from "../i18n/LocaleProvider";
import { styles, colors } from "../styles";

type Props = { onNavigate: (screen: "login" | "register") => void };

export function WelcomeScreen({ onNavigate }: Props) {
  const { width } = useWindowDimensions();
  const { locale, setLocale } = useLocale();
  const isWide = width >= 760;

  return (
    <SafeAreaView style={styles.welcomeSafe}>
      <StatusBar style="dark" />
      <View style={styles.welcomePage}>

        {/* Top bar: language switcher */}
        <View style={styles.welcomeTopBar}>
          <View style={styles.welcomeLanguagePill} accessibilityLabel="Choose language">
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: locale === "en" }}
              onPress={() => setLocale("en")}
              style={[styles.welcomeLanguageOption, locale === "en" && styles.welcomeLanguageSelected]}
            >
              <Text style={[styles.welcomeLanguageText, locale === "en" && styles.welcomeLanguageSelectedText]}>EN</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: locale === "km" }}
              onPress={() => setLocale("km")}
              style={[styles.welcomeLanguageOption, locale === "km" && styles.welcomeLanguageSelected]}
            >
              <Text style={[styles.welcomeLanguageText, locale === "km" && styles.welcomeLanguageSelectedText]}>ខ្មែរ</Text>
            </Pressable>
          </View>
        </View>

        {/* Main content */}
        <View style={[styles.welcomeBody, isWide && styles.welcomeBodyWide]}>

          {/* Left hero panel — refined brand lockup */}
          <View style={[styles.welcomeHero, isWide && styles.welcomeHeroWide]}>
            {/* Centered soft halo behind the logo */}
            <View pointerEvents="none" style={styles.welcomeHeroGlow} />

            {/* Elevated logo medallion */}
            <View style={styles.welcomeLogoOuterRing}>
              <View style={styles.welcomeHeroLogoWrap}>
                <Image
                  source={require("../../assets/hang-kafe-logo.jpeg")}
                  resizeMode="cover"
                  style={styles.welcomeHeroLogo}
                  accessibilityLabel="Hang Kafe Digital logo"
                />
              </View>
            </View>

            {/* Brand typography */}
            <Text style={styles.welcomeHeroBrand}>HANG KAFE</Text>
            <View style={styles.welcomeHeroSubPill}>
              <Text style={styles.welcomeHeroBrandSub}>DIGITAL</Text>
            </View>

            {/* Tagline badge */}
            <View style={styles.welcomeHeroTaglinePill}>
              <Text style={styles.welcomeHeroTagline}>A LITTLE WARMTH IN EVERY CUP</Text>
            </View>
          </View>

          {/* Right card panel */}
          <View style={[styles.welcomeCard, isWide && styles.welcomeCardWide]}>
            <View style={styles.welcomeCardHandle} />
            <View style={styles.welcomePerforation} />

            <Text style={styles.welcomeHeading}>Welcome to Hang Kafe</Text>
            <Text style={styles.welcomeDescription}>
              Order your favorites, keep the barista flow moving, and make every cup count.
            </Text>

            <Pressable
              accessibilityRole="button"
              onPress={() => onNavigate("login")}
              style={styles.welcomePrimary}
            >
              <Text style={styles.welcomePrimaryText}>Sign In</Text>
              <Text style={styles.welcomeArrow}>→</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => onNavigate("register")}
              style={styles.welcomeSecondary}
            >
              <Text style={styles.welcomeSecondaryText}>Create an account</Text>
            </Pressable>

            <View style={styles.welcomeFooterPill}>
              <Text style={styles.welcomeFooter}>HANG KAFE DIGITAL</Text>
            </View>
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}