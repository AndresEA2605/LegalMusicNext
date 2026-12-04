import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import type { ThemeMode } from "@legalmusic/design/tokens";
import { useTheme } from "../../components/theme-provider";

const choices: { id: ThemeMode; label: string; icon: string }[] = [
  { id: "dark", label: "Oscuro", icon: "◐" },
  { id: "light", label: "Claro", icon: "☼" },
  { id: "system", label: "Sistema", icon: "◑" },
];

export default function MoreScreen() {
  const { colors, mode, setMode } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const styles = makeStyles(colors);
  return <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}><ScrollView contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]} showsVerticalScrollIndicator={false}>
    <Text style={styles.kicker}>MI ESTUDIO</Text><Text style={styles.title}>Más opciones</Text>
    <View style={styles.section}><Text style={styles.sectionTitle}>Secciones</Text>
      <Pressable accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.rowPressed]} onPress={() => router.push("/people")}><Text style={styles.rowIcon}>◉</Text><Text style={styles.rowLabel}>Personas</Text><Text style={styles.rowArrow}>›</Text></Pressable>
      <Pressable accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.rowPressed]} onPress={() => router.push("/events")}><Text style={styles.rowIcon}>▦</Text><Text style={styles.rowLabel}>Eventos</Text><Text style={styles.rowArrow}>›</Text></Pressable>
    </View>
    <View style={styles.section}><Text style={styles.sectionTitle}>Apariencia</Text><Text style={styles.helper}>Elige el tema que prefieras.</Text>
      <View style={styles.themeRow}>{choices.map((choice) => <Pressable key={choice.id} accessibilityRole="button" accessibilityState={{ selected: mode === choice.id }} onPress={() => setMode(choice.id)} style={[styles.themeButton, mode === choice.id && styles.themeButtonSelected]}><Text style={styles.themeIcon}>{choice.icon}</Text><Text style={styles.themeLabel}>{choice.label}</Text></Pressable>)}</View>
    </View>
  </ScrollView></SafeAreaView>;
}

const makeStyles = (colors: ReturnType<typeof useTheme>["colors"]) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 20, paddingTop: 24, gap: 18 },
  kicker: { color: colors.muted, fontSize: 11, fontWeight: "700", letterSpacing: 1.4 },
  title: { color: colors.text, fontSize: 29, fontWeight: "800", letterSpacing: -1, marginTop: -10 },
  section: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, padding: 16, backgroundColor: colors.surface },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: "700" },
  helper: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 6 },
  row: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, paddingHorizontal: 2 },
  rowPressed: { backgroundColor: colors.accentSurface },
  rowIcon: { color: colors.accentSoft, fontSize: 19, width: 26, textAlign: "center" },
  rowLabel: { flex: 1, color: colors.text, fontSize: 14, fontWeight: "600" },
  rowArrow: { color: colors.muted, fontSize: 20 },
  themeRow: { flexDirection: "row", gap: 8, marginTop: 14 },
  themeButton: { flex: 1, minHeight: 76, borderWidth: 1, borderColor: colors.border, borderRadius: 14, justifyContent: "center", alignItems: "center", gap: 5, backgroundColor: colors.background },
  themeButtonSelected: { borderColor: colors.accent, backgroundColor: colors.accentSurface },
  themeIcon: { color: colors.accentSoft, fontSize: 20 },
  themeLabel: { color: colors.text, fontSize: 12, fontWeight: "600" },
});
