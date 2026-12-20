import { StyleSheet } from 'react-native';

const colors = {
  ink: "#352014", brown: "#482719", tan: "#B7875B", cream: "#F6F0E7",
  white: "#FFFDF9", muted: "#81746A", line: "#E6DCCF", orange: "#DD872C",
  orangeLight: "#F0A64F", error: "#A23B32", green: "#38734D",
  peach: "#F5C28A", peachDeep: "#D9A468", lilac: "#9B8AFB",
  indigo: "#352A5C", indigoDeep: "#2A2049", creamSoft: "#FFF4E3",
};

const styles = StyleSheet.create({
  welcomeWide: { width: "100%", maxWidth: 760, alignSelf: "center" },
  dashboardCard: { maxWidth: 900 }, dashboardGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 }, dashboardTile: { flexGrow: 1, flexBasis: "45%", padding: 16, borderRadius: 16, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.line }, dashboardTileTitle: { color: colors.ink, fontSize: 16, fontWeight: "700" }, dashboardTileNote: { color: colors.muted, fontSize: 12, marginTop: 5 },
  khmerInput: { fontFamily: "NotoKhmer", fontWeight: "normal" },
  offlineNotice: { padding: 12, backgroundColor: "#F4D9BC" }, offlineTitle: { color: "#352014", fontWeight: "700" }, offlineText: { color: "#482719" },
  flex: { flex: 1 }, safe: { flex: 1, backgroundColor: colors.cream }, scroll: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 20 },
  card: { width: "100%", maxWidth: 470, backgroundColor: colors.white, borderRadius: 28, paddingHorizontal: 28, paddingTop: 30, paddingBottom: 24, shadowColor: colors.ink, shadowOpacity: 0.08, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 5 }, wideCard: { paddingHorizontal: 42, paddingTop: 38 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 12 }, brandMark: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.brown, alignItems: "center", justifyContent: "center" }, brandIcon: { color: colors.cream, fontFamily: "Georgia", fontWeight: "700", fontSize: 25 }, brand: { color: colors.ink, letterSpacing: 2.1, fontSize: 13, fontWeight: "800" }, brandSub: { color: colors.tan, letterSpacing: 3.6, fontSize: 9, marginTop: 3, fontWeight: "700" },
  cupLine: { flexDirection: "row", alignItems: "center", marginTop: 28, marginBottom: 21 }, cupCircle: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.cream, alignItems: "center", justifyContent: "center" }, cup: { fontSize: 19 }, line: { height: 1, backgroundColor: colors.line, flex: 1, marginLeft: 12 }, title: { fontFamily: "Georgia", fontSize: 27, color: colors.ink, fontWeight: "700" }, subtitle: { color: colors.muted, fontSize: 14, marginTop: 7, marginBottom: 23 },
  field: { marginBottom: 15 }, label: { fontWeight: "700", fontSize: 12, color: colors.ink, marginBottom: 7, letterSpacing: 0.3 }, inputWrap: { minHeight: 52, flexDirection: "row", alignItems: "center", borderColor: colors.line, borderWidth: 1, borderRadius: 14, backgroundColor: "#FFFEFC" }, fieldIcon: { width: 36, alignItems: "flex-end", marginRight: 5 }, input: { flex: 1, paddingHorizontal: 10, paddingVertical: 13, color: colors.ink, fontSize: 15 }, showButton: { paddingHorizontal: 14, paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 4 }, showText: { color: colors.brown, fontWeight: "700", fontSize: 12 },
  rememberRow: { flexDirection: "row", alignItems: "center", marginTop: 0, marginBottom: 18 }, checkbox: { width: 18, height: 18, borderRadius: 5, borderWidth: 1, borderColor: colors.line, alignItems: "center", justifyContent: "center", marginRight: 8 }, checkboxChecked: { backgroundColor: colors.brown, borderColor: colors.brown }, checkmark: { color: colors.white, fontSize: 12, lineHeight: 15, fontWeight: "800" }, rememberText: { color: colors.muted, fontSize: 12 }, grow: { flex: 1 }, link: { color: colors.brown, fontWeight: "700", fontSize: 12 },
  button: { height: 52, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: colors.brown, marginTop: 4 }, buttonText: { color: colors.white, fontWeight: "700", fontSize: 15, letterSpacing: 0.3 }, secondaryButton: { backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.line, marginBottom: 10 }, secondaryText: { color: colors.brown }, disabled: { opacity: 0.7 }, message: { color: colors.error, fontSize: 13, marginBottom: 13, lineHeight: 18 }, info: { color: colors.muted, fontSize: 13, lineHeight: 19, marginBottom: 16 },
  footerRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 19 }, footerText: { color: colors.muted, fontSize: 13 }, linkWrap: { alignItems: "center", padding: 14 }, profilePanel: { marginTop: 4 }, profileName: { color: colors.ink, fontFamily: "Georgia", fontSize: 22, fontWeight: "700" }, profileEmail: { color: colors.muted, marginTop: 6, fontSize: 14 }, roleTag: { alignSelf: "flex-start", backgroundColor: colors.cream, paddingVertical: 6, paddingHorizontal: 11, borderRadius: 20, marginTop: 14 }, roleText: { color: colors.brown, textTransform: "capitalize", fontWeight: "700", fontSize: 12 }, spacer: { height: 27 }, footerBrand: { textAlign: "center", color: colors.tan, letterSpacing: 2.5, fontSize: 8, fontWeight: "700", marginTop: 27 },

  welcomeSafe: { flex: 1, backgroundColor: colors.cream },
  welcomePage: { flex: 1, backgroundColor: colors.cream },
  welcomeBrandArea: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  welcomeLogo: { width: "100%", maxWidth: 390, height: "100%", maxHeight: 430 },
  welcomeRingTop: { width: 210, height: 210, top: -135, left: -90, borderColor: "rgba(221,135,44,0.3)" },
  welcomeRingBottom: { width: 210, height: 210, bottom: -135, right: -90, borderColor: "rgba(221,135,44,0.3)" },
  welcomeBottom: { backgroundColor: colors.orange, paddingHorizontal: 24, paddingTop: 24, paddingBottom: 28, borderTopLeftRadius: 26, borderTopRightRadius: 26 },
  welcomeActions: { flexDirection: "row", gap: 12, marginTop: 20 },

  loginSafe: { flex: 1, backgroundColor: colors.cream }, phoneLoginScroll: { flexGrow: 1 }, phoneLoginPage: { flexGrow: 1, backgroundColor: colors.cream },
  phoneLoginHero: { minHeight: 306, backgroundColor: colors.orange, paddingTop: 25, paddingBottom: 52, paddingHorizontal: 24, justifyContent: "space-between", alignItems: "center", overflow: "hidden" },
  decorRing: { position: "absolute", borderRadius: 999, borderWidth: 1, borderColor: "rgba(255,253,249,0.42)" },
  phoneRingOne: { width: 220, height: 220, top: -135, left: -88 }, phoneRingTwo: { width: 178, height: 178, top: -105, right: -75 },
  phoneBrandLockup: { alignItems: "center", zIndex: 1 }, phoneLogo: { width: 105, height: 105, borderRadius: 52, borderWidth: 3, borderColor: colors.white, backgroundColor: colors.cream }, phoneBrandMedallion: { width: 58, height: 58, borderRadius: 29, alignItems: "center", justifyContent: "center", backgroundColor: colors.brown, borderWidth: 3, borderColor: "rgba(255,253,249,0.7)" },
  phoneMedallionCup: { fontSize: 27 }, phoneBrandName: { marginTop: 8, color: colors.white, fontSize: 12, fontWeight: "800", letterSpacing: 2.1 }, phoneBrandCaption: { marginTop: 3, color: "rgba(255,253,249,0.8)", fontSize: 8, letterSpacing: 2.4, fontWeight: "700" },
  phoneHeroCopy: { alignItems: "center", marginTop: 23, zIndex: 1 }, phoneWelcome: { fontSize: 9, fontWeight: "800", color: "rgba(255,253,249,0.78)", letterSpacing: 2.2 }, phoneHeroTitle: { marginTop: 3, color: colors.white, fontSize: 29, fontWeight: "800", letterSpacing: 0.1 }, phoneHeroSubtitle: { marginTop: 3, color: "rgba(255,253,249,0.9)", fontSize: 13 },
  phoneLoginFormCard: { width: "100%", maxWidth: 520, alignSelf: "center", flexGrow: 1, marginTop: -28, paddingHorizontal: 24, paddingTop: 27, paddingBottom: 28, backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  mobileLoginTitle: { color: colors.ink, fontSize: 22, fontWeight: "800", letterSpacing: 0.1 }, mobileLoginSubtitle: { color: colors.muted, fontSize: 13, marginTop: 4, marginBottom: 23 },
  loginOptions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 1, marginBottom: 17 }, rememberOption: { flexDirection: "row", alignItems: "center", paddingVertical: 3 }, loginForgotLink: { color: colors.tan, fontWeight: "700", fontSize: 12 }, loginFooterRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", marginTop: 21 }, loginFooterLink: { color: colors.brown, fontWeight: "800", fontSize: 13 },
  tabletLoginScroll: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 28, backgroundColor: colors.cream },
  tabletLoginCard: { minHeight: 590, maxWidth: 1080, flexDirection: "row", borderRadius: 30, backgroundColor: colors.white, overflow: "hidden", shadowColor: colors.ink, shadowOpacity: 0.1, shadowRadius: 28, shadowOffset: { width: 0, height: 15 }, elevation: 6 },
  tabletBrandPanel: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 34, backgroundColor: "#F1E5D4", overflow: "hidden" }, tabletLogo: { width: "100%", height: 420, maxWidth: 430, zIndex: 1 },
  tabletRingOne: { width: 330, height: 330, top: -155, left: -128, borderColor: "rgba(221,135,44,0.25)" }, tabletRingTwo: { width: 290, height: 290, bottom: -178, right: -96, borderColor: "rgba(221,135,44,0.24)" },
  brandMedallion: { width: 100, height: 100, borderRadius: 50, alignItems: "center", justifyContent: "center", backgroundColor: colors.brown, borderWidth: 5, borderColor: colors.white, shadowColor: colors.ink, shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 3 }, medallionCup: { fontSize: 45 },
  tabletBrandName: { marginTop: 22, color: colors.ink, fontWeight: "900", fontSize: 21, letterSpacing: 3.2 }, tabletBrandSub: { marginTop: 4, color: colors.tan, fontWeight: "800", fontSize: 11, letterSpacing: 5.5 }, brandDivider: { width: 52, height: 2, borderRadius: 2, backgroundColor: colors.orange, marginTop: 27, marginBottom: 20 }, tabletBrandTagline: { color: colors.ink, fontFamily: "Georgia", fontSize: 22, fontWeight: "700", textAlign: "center" }, tabletBrandCaption: { marginTop: 11, color: colors.muted, fontSize: 9, letterSpacing: 2.2, fontWeight: "700" },
  tabletFormPanel: { flex: 1, justifyContent: "center", paddingHorizontal: 50, paddingVertical: 38, backgroundColor: colors.white }, tabletFormHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 31 }, eyebrow: { color: colors.tan, fontSize: 9, fontWeight: "800", letterSpacing: 2.1 }, registerTopLink: { color: colors.brown, fontSize: 12, fontWeight: "800" },
  referenceSignInButton: { height: 50, borderRadius: 26, borderWidth: 2, borderColor: colors.orange, alignItems: "center", justifyContent: "center", flexDirection: "row", backgroundColor: colors.brown, marginTop: 3 }, referenceButtonCup: { marginRight: 7 }, referenceSignInText: { color: colors.white, fontSize: 14, fontWeight: "800" },
  tabletLoginTitle: { color: colors.ink, fontSize: 28, fontWeight: "800", letterSpacing: 0.1 }, tabletLoginSubtitle: { color: colors.muted, fontSize: 13, marginTop: 5, marginBottom: 26 }, tabletSecureNote: { color: colors.muted, fontSize: 11, textAlign: "center", marginTop: 20 },

  // ─── WELCOME ───
  welcomeTopBar: {
    minHeight: 68, paddingHorizontal: 22, paddingTop: 6,
    flexDirection: "row", alignItems: "center", justifyContent: "flex-end",
  },
  welcomeLanguagePill: {
    flexDirection: "row", padding: 4, borderRadius: 999,
    backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line,
    shadowColor: colors.ink, shadowOpacity: 0.08, shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 }, elevation: 3,
  },
  welcomeLanguageOption: {
    minWidth: 48, height: 34, paddingHorizontal: 12,
    borderRadius: 999, alignItems: "center", justifyContent: "center",
  },
  welcomeLanguageSelected: { backgroundColor: colors.brown },
  welcomeLanguageText: { color: colors.brown, fontSize: 11, fontWeight: "800" },
  welcomeLanguageSelectedText: { color: colors.white },

  welcomeBody: { flex: 1, paddingHorizontal: 18, paddingBottom: 22, gap: 16 },
  welcomeBodyWide: {
    flexDirection: "row", alignItems: "stretch", gap: 22,
    paddingHorizontal: 28, paddingBottom: 28,
    maxWidth: 980, width: "100%", alignSelf: "center",
  },

  welcomeHero: {
    minHeight: 320, borderRadius: 30, backgroundColor: colors.creamSoft,
    alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: "rgba(217,164,104,0.35)",
    overflow: "hidden", paddingVertical: 36, paddingHorizontal: 22,
  },
  welcomeHeroWide: { flex: 1, minHeight: 0 },
  welcomeHeroGlow: {
    position: "absolute", width: 260, height: 260, borderRadius: 130,
    backgroundColor: "rgba(255,255,255,0.65)", top: "12%",
  },
  welcomeLogoOuterRing: {
    padding: 8, borderRadius: 42,
    backgroundColor: "rgba(255,253,249,0.85)",
    borderWidth: 1, borderColor: colors.peach,
    shadowColor: colors.brown, shadowOpacity: 0.14, shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 }, elevation: 5,
  },
  welcomeHeroLogoWrap: {
    width: 112, height: 112, borderRadius: 32,
    backgroundColor: colors.white, alignItems: "center", justifyContent: "center",
    overflow: "hidden",
  },
  welcomeHeroLogo: { width: "100%", height: "100%" },
  welcomeHeroBrand: {
    color: colors.ink, fontSize: 22, fontWeight: "900",
    letterSpacing: 3, marginTop: 20,
  },
  welcomeHeroSubPill: {
    marginTop: 8, paddingHorizontal: 14, paddingVertical: 5,
    borderRadius: 999, backgroundColor: colors.white,
    borderWidth: 1, borderColor: colors.line,
  },
  welcomeHeroBrandSub: {
    color: colors.tan, fontSize: 10, fontWeight: "800", letterSpacing: 3.5,
  },
  welcomeHeroTaglinePill: {
    marginTop: 22, paddingHorizontal: 16, paddingVertical: 8,
    borderRadius: 999, backgroundColor: colors.peach,
  },
  welcomeHeroTagline: {
    color: colors.ink, fontSize: 9, fontWeight: "900",
    letterSpacing: 1.8, textAlign: "center",
  },

  welcomeCard: {
    backgroundColor: colors.peach, borderRadius: 30,
    paddingHorizontal: 24, paddingTop: 12, paddingBottom: 20,
    shadowColor: colors.ink, shadowOpacity: 0.18, shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 }, elevation: 8,
  },
  welcomeCardWide: { flex: 1, justifyContent: "center" },
  welcomeCardHandle: {
    width: 42, height: 5, borderRadius: 3,
    backgroundColor: colors.peachDeep, alignSelf: "center", marginBottom: 12,
  },
  welcomePerforation: {
    height: 1, marginBottom: 16,
    borderBottomWidth: 1, borderBottomColor: colors.peachDeep, borderStyle: "dashed",
  },
  welcomeHeading: {
    color: colors.ink, fontFamily: "Georgia", fontSize: 25,
    fontWeight: "700", textAlign: "center",
  },
  welcomeDescription: {
    color: "#5A4A82", fontSize: 14, lineHeight: 21,
    marginTop: 10, marginBottom: 20, textAlign: "center",
    alignSelf: "center", maxWidth: 390,
  },
  welcomePrimary: {
    minHeight: 54, borderRadius: 999, backgroundColor: colors.brown,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9,
    shadowColor: colors.brown, shadowOpacity: 0.24, shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 }, elevation: 4,
  },
  welcomePrimaryText: { color: colors.white, fontSize: 15, fontWeight: "800" },
  welcomeArrow: { color: colors.peach, fontSize: 21, lineHeight: 23, fontWeight: "700" },
  welcomeSecondary: {
    minHeight: 52, borderRadius: 999, marginTop: 12,
    borderWidth: 1, borderColor: colors.peachDeep,
    backgroundColor: colors.creamSoft, alignItems: "center", justifyContent: "center",
  },
  welcomeSecondaryText: { color: colors.brown, fontSize: 14, fontWeight: "800" },
  welcomeFooterPill: {
    alignSelf: "center", marginTop: 20,
    backgroundColor: colors.indigoDeep, borderRadius: 999,
    paddingHorizontal: 16, paddingVertical: 8,
  },
  welcomeFooter: {
    color: colors.peach, textAlign: "center",
    letterSpacing: 1.8, fontSize: 9, fontWeight: "800",
  },
});

export { colors, styles };