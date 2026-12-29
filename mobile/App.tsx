import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { colors, styles } from "./src/styles";
import { authClient, storeAuthToken } from "./src/lib/auth-client";
import { LineIcon } from "./src/components/LineIcon";
import { LanguageSelector, LocaleProvider, Text, useLocale } from "./src/i18n/LocaleProvider";
import { useNetworkState } from "expo-network";
import { WelcomeScreen } from "./src/screens/WelcomeScreen";
import { LoginScreen } from "./src/screens/LoginScreen";
import { DashboardScreen } from "./src/screens/DashboardScreen";
import { CatalogScreen } from "./src/screens/CatalogScreen";

type Screen = "welcome" | "login" | "register" | "dashboard" | "catalog" | "profile" | "settings" | "password" | "forgot";


export default function App() {
  return <LocaleProvider><ConnectionFrame><AppContent /></ConnectionFrame></LocaleProvider>;
}

function ConnectionFrame({ children }: { children: React.ReactNode }) {
  const network = useNetworkState();
  return <View style={styles.flex}>
    {children}
    {network.isConnected === false && <View accessibilityRole="alert" style={styles.offlineNotice}><Text style={styles.offlineTitle}>You are offline</Text><Text style={styles.offlineText}>Check your connection and try again.</Text></View>}
  </View>;
}

function AppContent() {
  const { locale, translate } = useLocale();
  const [screen, setScreen] = useState<Screen>("welcome");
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
    if (signedInUser) setScreen("dashboard");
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
      return void run(async () => {
        const result = await authClient.signUp.email({ name: name.trim(), email: normalizedEmail, password });
        if (result.error) {
          const failure = result.error as { message?: string; code?: string; status?: number; statusText?: string };
          const details = [failure.message, failure.code, failure.statusText, failure.status ? `HTTP ${failure.status}` : ""].filter(Boolean);
          throw new Error(details.join(" · ") || "Account creation failed without an error message.");
        }
        if (result.data?.token) await storeAuthToken(result.data.token);
        setScreen("login");
      }, "Account created. Please sign in.");
    }
    return void run(async () => {
      const result = await authClient.signIn.email({ email: normalizedEmail, password, rememberMe });
      if (result.error) {
        const failure = result.error as { message?: string; code?: string; status?: number; statusText?: string };
        const details = [failure.message, failure.code, failure.statusText, failure.status ? `HTTP ${failure.status}` : ""].filter(Boolean);
        throw new Error(details.join(" · ") || "Sign-in request failed without an error message.");
      }
      if (!result.data?.token) throw new Error("The Worker did not return an API session token. Deploy the latest Worker, then sign in again.");
      await storeAuthToken(result.data.token);
      setScreen("dashboard");
    }, "Signed in.");
  };

  const go = (next: Screen) => { clearMessage(); setScreen(next); };
  const title = screen === "login" ? "Welcome back" : screen === "register" ? "Create your account" : screen === "password" ? "Change password" : screen === "forgot" ? "Reset password" : "Your account";
  const subtitle = screen === "login" ? "Good coffee starts with a warm welcome." : screen === "register" ? "Join Hang Kafe Digital today." : screen === "password" ? "Choose a new password for your account." : screen === "forgot" ? "We’ll help you get back into your account." : "Your digital café account is ready.";

  const field = (label: string, value: string, onChangeText: (v: string) => void, options: { email?: boolean; password?: boolean; placeholder: string }) => (
    <View style={styles.field} key={label}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.inputWrap}>
          {(options.email || options.password) && <View style={styles.fieldIcon}><LineIcon name={options.email ? "mail" : "lock"} size={18} /></View>}
          <TextInput
          accessibilityLabel={translate(label)}
          style={[styles.input, locale === "km" && styles.khmerInput]}
          placeholder={translate(options.placeholder)}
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
        {options.password && <Pressable onPress={() => setShowPassword(!showPassword)} accessibilityRole="button" accessibilityLabel={translate(showPassword ? "Hide password" : "Show password")} style={styles.showButton}><LineIcon name={showPassword ? "eye-off" : "eye"} size={17} /><Text style={styles.showText}>{showPassword ? "Hide" : "Show"}</Text></Pressable>}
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
      <Pressable accessibilityRole="button" disabled={busy} onPress={submit} style={[styles.referenceSignInButton, busy && styles.disabled]}>
        {busy ? <ActivityIndicator color={colors.white} /> : <><View style={styles.referenceButtonCup}><LineIcon name="coffee" size={19} color={colors.orangeLight} /></View><Text style={styles.referenceSignInText}>Sign In</Text></>}
      </Pressable>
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

  if (screen === "welcome") return <WelcomeScreen onNavigate={go} />;

  if (screen === "login") return <LoginScreen>{loginForm()}</LoginScreen>;

  if (screen === "dashboard") return <DashboardScreen userName={signedInUser?.name} wide={width >= 700} onCatalog={() => go("catalog")} onProfile={() => go("profile")} onSettings={() => go("settings")} />;

  if (screen === "catalog") return <CatalogScreen onBack={() => go("dashboard")} />;

  if (screen === "settings") return <SafeAreaView style={styles.safe}><StatusBar style="dark" /><ScrollView contentContainerStyle={styles.scroll}><View style={[styles.card, width >= 700 && styles.wideCard]}><Text style={styles.title}>Settings</Text><Text style={styles.subtitle}>Choose your language</Text><LanguageSelector /><Pressable accessibilityRole="button" onPress={() => go("dashboard")} style={styles.linkWrap}><Text style={styles.link}>Back</Text></Pressable></View></ScrollView></SafeAreaView>;

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={[styles.card, width >= 700 && styles.wideCard]}>
            <View style={styles.brandRow}><View style={styles.brandMark}><Text style={styles.brandIcon}>H</Text></View><View><Text style={styles.brand}>HANG KAFE</Text><Text style={styles.brandSub}>DIGITAL</Text></View></View>
            <View style={styles.cupLine}><View style={styles.cupCircle}><LineIcon name="coffee" size={20} /></View><View style={styles.line} /></View>
            <Text style={styles.title}>{title}</Text><Text style={styles.subtitle}>{subtitle}</Text>

            {screen === "profile" && signedInUser ? <View style={styles.profilePanel}>
              <Text style={styles.profileName}>{signedInUser.name}</Text><Text style={styles.profileEmail}>{signedInUser.email}</Text>
              <View style={styles.roleTag}><Text style={styles.roleText}>{"role" in signedInUser ? String(signedInUser.role) : "user"}</Text></View>
              <View style={styles.spacer} />{button("Change password", () => go("password"), true)}{button("Log out", () => void run(() => authClient.signOut(), "Signed out."))}
              <Pressable accessibilityRole="button" onPress={() => go("dashboard")} style={styles.linkWrap}><Text style={styles.link}>Back</Text></Pressable>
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

