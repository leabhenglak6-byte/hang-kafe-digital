import { Pressable, SafeAreaView, ScrollView, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { LineIcon } from "../components/LineIcon";
import { Text } from "../i18n/LocaleProvider";
import { styles } from "../styles";

type Props = { userName?: string; wide: boolean; canManageCatalog: boolean; onCatalog: () => void; onProfile: () => void; onSettings: () => void };

export function DashboardScreen({ userName, wide, canManageCatalog, onCatalog, onProfile, onSettings }: Props) {
  return <SafeAreaView style={styles.safe}>
    <StatusBar style="dark" />
    <ScrollView contentContainerStyle={styles.scroll}>
      <View style={[styles.card, wide && styles.wideCard, styles.dashboardCard]}>
        <View style={styles.cupCircle}><LineIcon name="coffee" size={20} /></View>
        <Text style={styles.title}>Dashboard</Text>
        <Text style={styles.subtitle}>Café overview</Text>
        {userName ? <Text style={styles.profileName}>{userName}</Text> : null}
        <View style={styles.spacer} />
        <View style={styles.dashboardGrid}>
          {["Coffee menu", "Orders", "Barista queue", "Inventory"].map((label) => <View key={label} style={styles.dashboardTile}>
            <Text style={styles.dashboardTileTitle}>{label}</Text>
            <Text style={styles.dashboardTileNote}>Coming later</Text>
          </View>)}
        </View>
        <View style={styles.spacer} />
        {canManageCatalog ? <Pressable accessibilityRole="button" onPress={onCatalog} style={styles.button}><Text style={styles.buttonText}>Manage catalog</Text></Pressable> : null}
        <Pressable accessibilityRole="button" onPress={onProfile} style={[styles.button, styles.secondaryButton]}><Text style={[styles.buttonText, styles.secondaryText]}>Profile</Text></Pressable>
        <Pressable accessibilityRole="button" onPress={onSettings} style={[styles.button, styles.secondaryButton]}><Text style={[styles.buttonText, styles.secondaryText]}>Settings</Text></Pressable>
      </View>
    </ScrollView>
  </SafeAreaView>;
}
