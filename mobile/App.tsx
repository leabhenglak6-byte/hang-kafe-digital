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
const colors = { ink: "#2D1D15", brown: "#553727", tan: "#B7875B", cream: "#F6F0E7", white: "#FFFDF9", muted: "#81746A", line: "#E6DCCF", error: "#A23B32", green: "#38734D" };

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
          autoCapitalize={options.email ? "none" : "words"}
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
              {screen === "login" && <Pressable onPress={() => setRememberMe(!rememberMe)} style={styles.rememberRow}><View style={[styles.checkbox, rememberMe && styles.checkboxChecked]}>{rememberMe && <Text style={styles.checkmark}>✓</Text>}</View><Text style={styles.rememberText}>Remember this device</Text><View style={styles.grow} /><Pressable onPress={() => go("forgot")}><Text style={styles.link}>Forgot password?</Text></Pressable></Pressable>}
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
});
