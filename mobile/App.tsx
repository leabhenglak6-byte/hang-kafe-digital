import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { authClient } from "./src/lib/auth-client";

type Screen = "login" | "register" | "profile" | "password" | "forgot";
const colors = { ink: "#352014", brown: "#482719", tan: "#B7875B", cream: "#F6F0E7", white: "#FFFDF9", muted: "#81746A", line: "#E6DCCF", orange: "#DD872C", orangeLight: "#F0A64F", error: "#A23B32", green: "#38734D" };

export default function App() {
  const [screen, setScreen] = useState<Screen>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const { width } = useWindowDimensions();
  const session = authClient.useSession();
  const signedInUser = session.data?.user;

  useEffect(() => {
    if (signedInUser) setScreen("profile");
  }, [signedInUser]);

  const clearMessage = () => setMessage("");
  const run = async (action: () => Promise<unknown>, success: string) => {
    clearMessage(); setBusy(true);
    try { await action(); setMessage(success); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Something went wrong. Please try again."); }
    finally { setBusy(false); }
  };
  const submit = () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return setMessage("Enter a valid email address.");
    if (password.length < 10) return setMessage("Use a password with at least 10 characters.");
    if (screen === "register") {
      if (name.trim().length < 2) return setMessage("Enter your full name.");
      if (password !== confirmPassword) return setMessage("Your passwords do not match.");
      return void run(() => authClient.signUp.email({ name: name.trim(), email: normalizedEmail, password }), "Account created.");
    }
    return void run(() => authClient.signIn.email({ email: normalizedEmail, password, rememberMe }), "Signed in.");
  };

  const go = (next: Screen) => { clearMessage(); setScreen(next); };
  const title = screen === "login" ? "Welcome back" : screen === "register" ? "Create your account" : screen === "password" ? "Change password" : screen === "forgot" ? "Reset password" : "Your account";
  const subtitle = screen === "login" ? "Good coffee starts with a warm welcome." : screen === "register" ? "Join Hang Kafe Digital today." : screen === "password" ? "Choose a new password for your account." : screen === "forgot" ? "We’ll help you get back into your account." : "Your digital café account is ready.";

  const field = (label: string, value: string, onChangeText: (v: string) => void, options: { email?: boolean; password?: boolean; placeholder: string }) => (
    <View style={styles.field} key={label}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.inputWrap}>
        <TextInput
          accessibilityLabel={label}
          style={styles.input}
          placeholder={options.placeholder}
          placeholderTextColor="#A99B8E"
          value={value}
          onChangeText={(value) => { onChangeText(value); clearMessage(); }}
          autoCapitalize={options.email || options.password ? "none" : "words"}
          autoCorrect={false}
          keyboardType={options.email ? "email-address" : "default"}
          textContentType={options.email ? "emailAddress" : options.password ? "password" : "name"}
          secureTextEntry={options.password && !showPassword}
          editable={!busy}
        />
        {options.password && <Pressable onPress={() => setShowPassword(!showPassword)} accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"} style={styles.showButton}><Text style={styles.showText}>{showPassword ? "Hide" : "Show"}</Text></Pressable>}
      </View>
    </View>
  );

  const button = (label: string, action: () => void, secondary = false) => (
    <Pressable accessibilityRole="button" disabled={busy} onPress={action} style={[styles.button, secondary && styles.secondaryButton, busy && styles.disabled]}>
      {busy ? <ActivityIndicator color={secondary ? colors.brown : colors.white} /> : <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{label}</Text>}
    </Pressable>
  );

  const loginForm = (tablet = false) => (
    <View>
      {tablet && <View style={styles.tabletFormHeader}>
        <Text style={styles.eyebrow}>MEMBER ACCESS</Text>
        <Pressable onPress={() => go("register")} accessibilityRole="button" hitSlop={10}>
          <Text style={styles.registerTopLink}>Register</Text>
        </Pressable>
      </View>}
      <Text style={tablet ? styles.tabletLoginTitle : styles.mobileLoginTitle}>Sign In</Text>
      <Text style={tablet ? styles.tabletLoginSubtitle : styles.mobileLoginSubtitle}>Access your barista & digital orders</Text>
      {field("Email Address", email, setEmail, { placeholder: "email@hangkafe.com", email: true })}
      {field("Password", password, setPassword, { placeholder: "Enter your password", password: true })}
      <View style={styles.loginOptions}>
        <Pressable onPress={() => setRememberMe(!rememberMe)} accessibilityRole="button" accessibilityState={{ checked: rememberMe }} accessibilityLabel="Remember session" style={styles.rememberOption}>
          <View style={[styles.checkbox, rememberMe && styles.checkboxChecked]}>{rememberMe && <Text style={styles.checkmark}>✓</Text>}</View>
          <Text style={styles.rememberText}>Remember session</Text>
        </Pressable>
        <Pressable onPress={() => go("forgot")} accessibilityRole="button" hitSlop={8}>
          <Text style={styles.loginForgotLink}>Forgot password?</Text>
        </Pressable>
      </View>
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {button("Sign In", submit)}
      {tablet ? <Text style={styles.tabletSecureNote}>Secure access to your Hang Kafe account</Text> : (
        <View style={styles.loginFooterRow}>
          <Text style={styles.footerText}>New to Hang Kafe?</Text>
          <Pressable onPress={() => go("register")} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.loginFooterLink}> Create account</Text>
          </Pressable>
        </View>
      )}
    </View>
  );

  if (screen === "login") {
    return (
      <SafeAreaView style={styles.loginSafe}>
        <StatusBar style="dark" />
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView
            contentContainerStyle={width >= 760 ? styles.tabletLoginScroll : styles.phoneLoginScroll}
            keyboardShouldPersistTaps="handled"
          >
            {width >= 760 ? (
              <View style={[styles.tabletLoginCard, { width: Math.min(width - 48, 1080) }]}>
                <View style={styles.tabletBrandPanel}>
                  <View pointerEvents="none" style={[styles.decorRing, styles.tabletRingOne]} />
                  <View pointerEvents="none" style={[styles.decorRing, styles.tabletRingTwo]} />
                  <View style={styles.brandMedallion}><Text style={styles.medallionCup}>☕</Text></View>
                  <Text style={styles.tabletBrandName}>HANG KAFE</Text>
                  <Text style={styles.tabletBrandSub}>DIGITAL</Text>
                  <View style={styles.brandDivider} />
                  <Text style={styles.tabletBrandTagline}>Your café, made simpler.</Text>
                  <Text style={styles.tabletBrandCaption}>DIGITAL COFFEE POS</Text>
                </View>
                <View style={styles.tabletFormPanel}>{loginForm(true)}</View>
              </View>
            ) : (
              <View style={styles.phoneLoginPage}>
                <View style={styles.phoneLoginHero}>
                  <View pointerEvents="none" style={[styles.decorRing, styles.phoneRingOne]} />
                  <View pointerEvents="none" style={[styles.decorRing, styles.phoneRingTwo]} />
                  <View style={styles.phoneBrandLockup}>
                    <View style={styles.phoneBrandMedallion}><Text style={styles.phoneMedallionCup}>☕</Text></View>
                    <Text style={styles.phoneBrandName}>HANG KAFE DIGITAL</Text>
                    <Text style={styles.phoneBrandCaption}>DIGITAL COFFEE POS</Text>
                  </View>
                  <View style={styles.phoneHeroCopy}>
                    <Text style={styles.phoneWelcome}>WELCOME BACK</Text>
                    <Text style={styles.phoneHeroTitle}>Sign In</Text>
                    <Text style={styles.phoneHeroSubtitle}>Your café is just a moment away.</Text>
                  </View>
                </View>
                <View style={styles.phoneLoginFormCard}>{loginForm()}</View>
              </View>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={[styles.card, width >= 700 && styles.wideCard]}>
            <View style={styles.brandRow}><View style={styles.brandMark}><Text style={styles.brandIcon}>H</Text></View><View><Text style={styles.brand}>HANG KAFE</Text><Text style={styles.brandSub}>DIGITAL</Text></View></View>
            <View style={styles.cupLine}><View style={styles.cupCircle}><Text style={styles.cup}>☕</Text></View><View style={styles.line} /></View>
            <Text style={styles.title}>{title}</Text><Text style={styles.subtitle}>{subtitle}</Text>

            {screen === "profile" && signedInUser ? <View style={styles.profilePanel}>
              <Text style={styles.profileName}>{signedInUser.name}</Text><Text style={styles.profileEmail}>{signedInUser.email}</Text>
              <View style={styles.roleTag}><Text style={styles.roleText}>{"role" in signedInUser ? String(signedInUser.role) : "user"}</Text></View>
              <View style={styles.spacer} />{button("Change password", () => go("password"), true)}{button("Log out", () => void run(() => authClient.signOut(), "Signed out."))}
            </View> : screen === "password" ? <>
              {field("Current password", password, setPassword, { placeholder: "Enter current password", password: true })}
              {field("New password", newPassword, setNewPassword, { placeholder: "At least 10 characters", password: true })}
              {message ? <Text style={styles.message}>{message}</Text> : null}
              {button("Update password", () => {
                if (newPassword.length < 10) return setMessage("Use at least 10 characters for your new password.");
                void run(() => authClient.changePassword({ currentPassword: password, newPassword }), "Password updated.");
              })}
              <Pressable onPress={() => go("profile")} style={styles.linkWrap}><Text style={styles.link}>Back to account</Text></Pressable>
            </> : screen === "forgot" ? <>
              {field("Email", email, setEmail, { placeholder: "you@example.com", email: true })}
              {message ? <Text style={styles.message}>{message}</Text> : <Text style={styles.info}>Password reset email delivery will be enabled when the email provider credentials are configured.</Text>}
              {button("Send reset link", () => setMessage("Password reset email is not configured yet. Add email provider credentials on the Worker to enable recovery."))}
              <Pressable onPress={() => go("login")} style={styles.linkWrap}><Text style={styles.link}>Back to sign in</Text></Pressable>
            </> : <>
              {screen === "register" && field("Full name", name, setName, { placeholder: "Your full name" })}
              {field("Email", email, setEmail, { placeholder: "you@example.com", email: true })}
              {field("Password", password, setPassword, { placeholder: "At least 10 characters", password: true })}
              {screen === "register" ? field("Confirm password", confirmPassword, setConfirmPassword, { placeholder: "Re-enter your password", password: true }) : null}
              {message ? <Text style={styles.message}>{message}</Text> : null}
              {button(screen === "register" ? "Create account" : "Sign in", submit)}
              <View style={styles.footerRow}><Text style={styles.footerText}>{screen === "register" ? "Already have an account?" : "New to Hang Kafe?"}</Text><Pressable onPress={() => go(screen === "register" ? "login" : "register")}><Text style={styles.link}>{screen === "register" ? " Sign in" : " Create account"}</Text></Pressable></View>
            </>}
            <Text style={styles.footerBrand}>A LITTLE WARMTH IN EVERY CUP</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 }, safe: { flex: 1, backgroundColor: colors.cream }, scroll: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 20 },
  card: { width: "100%", maxWidth: 470, backgroundColor: colors.white, borderRadius: 28, paddingHorizontal: 28, paddingTop: 30, paddingBottom: 24, shadowColor: colors.ink, shadowOpacity: 0.08, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 5 }, wideCard: { paddingHorizontal: 42, paddingTop: 38 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 12 }, brandMark: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.brown, alignItems: "center", justifyContent: "center" }, brandIcon: { color: colors.cream, fontFamily: "Georgia", fontWeight: "700", fontSize: 25 }, brand: { color: colors.ink, letterSpacing: 2.1, fontSize: 13, fontWeight: "800" }, brandSub: { color: colors.tan, letterSpacing: 3.6, fontSize: 9, marginTop: 3, fontWeight: "700" },
  cupLine: { flexDirection: "row", alignItems: "center", marginTop: 28, marginBottom: 21 }, cupCircle: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.cream, alignItems: "center", justifyContent: "center" }, cup: { fontSize: 19 }, line: { height: 1, backgroundColor: colors.line, flex: 1, marginLeft: 12 }, title: { fontFamily: "Georgia", fontSize: 27, color: colors.ink, fontWeight: "700" }, subtitle: { color: colors.muted, fontSize: 14, marginTop: 7, marginBottom: 23 },
  field: { marginBottom: 15 }, label: { fontWeight: "700", fontSize: 12, color: colors.ink, marginBottom: 7, letterSpacing: 0.3 }, inputWrap: { minHeight: 52, flexDirection: "row", alignItems: "center", borderColor: colors.line, borderWidth: 1, borderRadius: 14, backgroundColor: "#FFFEFC" }, input: { flex: 1, paddingHorizontal: 15, paddingVertical: 13, color: colors.ink, fontSize: 15 }, showButton: { paddingHorizontal: 14, paddingVertical: 12 }, showText: { color: colors.brown, fontWeight: "700", fontSize: 12 },
  rememberRow: { flexDirection: "row", alignItems: "center", marginTop: 0, marginBottom: 18 }, checkbox: { width: 18, height: 18, borderRadius: 5, borderWidth: 1, borderColor: colors.line, alignItems: "center", justifyContent: "center", marginRight: 8 }, checkboxChecked: { backgroundColor: colors.brown, borderColor: colors.brown }, checkmark: { color: colors.white, fontSize: 12, lineHeight: 15, fontWeight: "800" }, rememberText: { color: colors.muted, fontSize: 12 }, grow: { flex: 1 }, link: { color: colors.brown, fontWeight: "700", fontSize: 12 },
  button: { height: 52, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: colors.brown, marginTop: 4 }, buttonText: { color: colors.white, fontWeight: "700", fontSize: 15, letterSpacing: 0.3 }, secondaryButton: { backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.line, marginBottom: 10 }, secondaryText: { color: colors.brown }, disabled: { opacity: 0.7 }, message: { color: colors.error, fontSize: 13, marginBottom: 13, lineHeight: 18 }, info: { color: colors.muted, fontSize: 13, lineHeight: 19, marginBottom: 16 },
  footerRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 19 }, footerText: { color: colors.muted, fontSize: 13 }, linkWrap: { alignItems: "center", padding: 14 }, profilePanel: { marginTop: 4 }, profileName: { color: colors.ink, fontFamily: "Georgia", fontSize: 22, fontWeight: "700" }, profileEmail: { color: colors.muted, marginTop: 6, fontSize: 14 }, roleTag: { alignSelf: "flex-start", backgroundColor: colors.cream, paddingVertical: 6, paddingHorizontal: 11, borderRadius: 20, marginTop: 14 }, roleText: { color: colors.brown, textTransform: "capitalize", fontWeight: "700", fontSize: 12 }, spacer: { height: 27 }, footerBrand: { textAlign: "center", color: colors.tan, letterSpacing: 2.5, fontSize: 8, fontWeight: "700", marginTop: 27 },

  loginSafe: { flex: 1, backgroundColor: colors.cream }, phoneLoginScroll: { flexGrow: 1 }, phoneLoginPage: { flexGrow: 1, backgroundColor: colors.cream },
  phoneLoginHero: { minHeight: 306, backgroundColor: colors.orange, paddingTop: 25, paddingBottom: 52, paddingHorizontal: 24, justifyContent: "space-between", alignItems: "center", overflow: "hidden" },
  decorRing: { position: "absolute", borderRadius: 999, borderWidth: 1, borderColor: "rgba(255,253,249,0.42)" },
  phoneRingOne: { width: 220, height: 220, top: -135, left: -88 }, phoneRingTwo: { width: 178, height: 178, top: -105, right: -75 },
  phoneBrandLockup: { alignItems: "center", zIndex: 1 }, phoneBrandMedallion: { width: 58, height: 58, borderRadius: 29, alignItems: "center", justifyContent: "center", backgroundColor: colors.brown, borderWidth: 3, borderColor: "rgba(255,253,249,0.7)" },
  phoneMedallionCup: { fontSize: 27 }, phoneBrandName: { marginTop: 8, color: colors.white, fontSize: 12, fontWeight: "800", letterSpacing: 2.1 }, phoneBrandCaption: { marginTop: 3, color: "rgba(255,253,249,0.8)", fontSize: 8, letterSpacing: 2.4, fontWeight: "700" },
  phoneHeroCopy: { alignItems: "center", marginTop: 23, zIndex: 1 }, phoneWelcome: { fontSize: 9, fontWeight: "800", color: "rgba(255,253,249,0.78)", letterSpacing: 2.2 }, phoneHeroTitle: { marginTop: 3, color: colors.white, fontSize: 29, fontWeight: "800", letterSpacing: 0.1 }, phoneHeroSubtitle: { marginTop: 3, color: "rgba(255,253,249,0.9)", fontSize: 13 },
  phoneLoginFormCard: { width: "100%", maxWidth: 520, alignSelf: "center", flexGrow: 1, marginTop: -28, paddingHorizontal: 24, paddingTop: 27, paddingBottom: 28, backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  mobileLoginTitle: { color: colors.ink, fontSize: 22, fontWeight: "800", letterSpacing: 0.1 }, mobileLoginSubtitle: { color: colors.muted, fontSize: 13, marginTop: 4, marginBottom: 23 },
  loginOptions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 1, marginBottom: 17 }, rememberOption: { flexDirection: "row", alignItems: "center", paddingVertical: 3 }, loginForgotLink: { color: colors.tan, fontWeight: "700", fontSize: 12 }, loginFooterRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", marginTop: 21 }, loginFooterLink: { color: colors.brown, fontWeight: "800", fontSize: 13 },
  tabletLoginScroll: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 28, backgroundColor: colors.cream },
  tabletLoginCard: { minHeight: 590, maxWidth: 1080, flexDirection: "row", borderRadius: 30, backgroundColor: colors.white, overflow: "hidden", shadowColor: colors.ink, shadowOpacity: 0.1, shadowRadius: 28, shadowOffset: { width: 0, height: 15 }, elevation: 6 },
  tabletBrandPanel: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 34, backgroundColor: "#F1E5D4", overflow: "hidden" },
  tabletRingOne: { width: 330, height: 330, top: -155, left: -128, borderColor: "rgba(221,135,44,0.25)" }, tabletRingTwo: { width: 290, height: 290, bottom: -178, right: -96, borderColor: "rgba(221,135,44,0.24)" },
  brandMedallion: { width: 100, height: 100, borderRadius: 50, alignItems: "center", justifyContent: "center", backgroundColor: colors.brown, borderWidth: 5, borderColor: colors.white, shadowColor: colors.ink, shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 3 }, medallionCup: { fontSize: 45 },
  tabletBrandName: { marginTop: 22, color: colors.ink, fontWeight: "900", fontSize: 21, letterSpacing: 3.2 }, tabletBrandSub: { marginTop: 4, color: colors.tan, fontWeight: "800", fontSize: 11, letterSpacing: 5.5 }, brandDivider: { width: 52, height: 2, borderRadius: 2, backgroundColor: colors.orange, marginTop: 27, marginBottom: 20 }, tabletBrandTagline: { color: colors.ink, fontFamily: "Georgia", fontSize: 22, fontWeight: "700", textAlign: "center" }, tabletBrandCaption: { marginTop: 11, color: colors.muted, fontSize: 9, letterSpacing: 2.2, fontWeight: "700" },
  tabletFormPanel: { flex: 1, justifyContent: "center", paddingHorizontal: 50, paddingVertical: 38, backgroundColor: colors.white }, tabletFormHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 31 }, eyebrow: { color: colors.tan, fontSize: 9, fontWeight: "800", letterSpacing: 2.1 }, registerTopLink: { color: colors.brown, fontSize: 12, fontWeight: "800" },
  tabletLoginTitle: { color: colors.ink, fontSize: 28, fontWeight: "800", letterSpacing: 0.1 }, tabletLoginSubtitle: { color: colors.muted, fontSize: 13, marginTop: 5, marginBottom: 26 }, tabletSecureNote: { color: colors.muted, fontSize: 11, textAlign: "center", marginTop: 20 },
});
