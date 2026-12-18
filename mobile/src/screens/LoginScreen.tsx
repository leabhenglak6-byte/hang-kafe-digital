import type { ReactNode } from "react";
import { Image, KeyboardAvoidingView, Platform, SafeAreaView, ScrollView, View, useWindowDimensions } from "react-native";
import { StatusBar } from "expo-status-bar";
import { Text } from "../i18n/LocaleProvider";
import { styles } from "../styles";

type Props = { children: ReactNode };

export function LoginScreen({ children }: Props) {
  const { width } = useWindowDimensions();
  return <SafeAreaView style={styles.loginSafe}>
    <StatusBar style="dark" />
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={width >= 760 ? styles.tabletLoginScroll : styles.phoneLoginScroll} keyboardShouldPersistTaps="handled">
        {width >= 760 ? <View style={[styles.tabletLoginCard, { width: Math.min(width - 48, 1080) }]}>
          <View style={styles.tabletBrandPanel}>
            <View pointerEvents="none" style={[styles.decorRing, styles.tabletRingOne]} />
            <View pointerEvents="none" style={[styles.decorRing, styles.tabletRingTwo]} />
            <Image source={require("../../assets/hang-kafe-logo.jpeg")} resizeMode="contain" style={styles.tabletLogo} accessibilityLabel="Hang Kafe Digital logo" />
          </View>
          <View style={styles.tabletFormPanel}>{children}</View>
        </View> : <View style={styles.phoneLoginPage}>
          <View style={styles.phoneLoginHero}>
            <View pointerEvents="none" style={[styles.decorRing, styles.phoneRingOne]} />
            <View pointerEvents="none" style={[styles.decorRing, styles.phoneRingTwo]} />
            <View style={styles.phoneBrandLockup}>
              <Image source={require("../../assets/hang-kafe-logo.jpeg")} resizeMode="contain" style={styles.phoneLogo} accessibilityLabel="Hang Kafe Digital logo" />
            </View>
            <View style={styles.phoneHeroCopy}>
              <Text style={styles.phoneWelcome}>WELCOME BACK</Text>
              <Text style={styles.phoneHeroTitle}>Sign In</Text>
              <Text style={styles.phoneHeroSubtitle}>Your café is just a moment away.</Text>
            </View>
          </View>
          <View style={styles.phoneLoginFormCard}>{children}</View>
        </View>}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
