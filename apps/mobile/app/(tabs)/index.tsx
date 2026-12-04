import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../components/theme-provider";

export default function HomeScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const styles = makeStyles(colors);

  return <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 28 + insets.bottom }]} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <View>
          <Text style={styles.eyebrow}>LEGALMUSIC</Text>
          <Text style={styles.title}>Tu estudio<Text style={styles.accent}>.</Text></Text>
          <Text style={styles.muted}>Accesos rápidos a tu espacio.</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Abrir opciones"
          style={styles.avatar}
          onPress={() => router.push("/(tabs)/more")}
        >
          <Text style={styles.avatarText}>U</Text>
        </Pressable>
      </View>

      <View style={styles.quickActions} accessibilityRole="group" accessibilityLabel="Accesos rápidos">
        {[
          { icon: "▤", label: "Contratos", route: "/(tabs)/contracts" as const },
          { icon: "▦", label: "Eventos", route: "/events" as const },
          { icon: "♫", label: "Obras", route: "/(tabs)/works" as const },
          { icon: "◉", label: "Personas", route: "/people" as const },
        ].map((action) => <Pressable
          key={action.label}
          accessibilityRole="button"
          accessibilityLabel={`Abrir ${action.label.toLowerCase()}`}
          onPress={() => router.push(action.route)}
          style={({ pressed }) => [styles.quickAction, pressed && styles.quickActionPressed]}
        >
          <Text style={styles.quickIcon}>{action.icon}</Text>
          <Text style={styles.quickLabel}>{action.label}</Text>
        </Pressable>)}
      </View>

      <View style={styles.notice}>
        <View style={styles.noticeHeading}><View style={styles.noticeDot} /><Text style={styles.sectionTitle}>Sincronización pendiente</Text></View>
        <Text style={styles.muted}>
          La app móvil todavía no permite iniciar sesión ni sincronizar el estudio. Tus cifras reales aparecerán aquí cuando esa conexión esté disponible.
        </Text>
      </View>
    </ScrollView>
  </SafeAreaView>;
}

const makeStyles = (colors: ReturnType<typeof useTheme>["colors"]) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 30, gap: 20 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  eyebrow: { color: colors.muted, fontSize: 11, fontWeight: "700", letterSpacing: 1.5 },
  title: { color: colors.text, fontSize: 32, fontWeight: "800", letterSpacing: -1.5, marginTop: 5 },
  accent: { color: colors.accentSoft },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 6 },
  avatar: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.borderStrong, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceRaised },
  avatarText: { color: colors.accentSoft, fontSize: 13, fontWeight: "700" },
  quickActions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 },
  quickAction: { width: "48%", minHeight: 96, padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 18, alignItems: "flex-start", justifyContent: "space-between", backgroundColor: colors.surface, gap: 12 },
  quickActionPressed: { borderColor: colors.accent, backgroundColor: colors.accentSurface },
  quickIcon: { width: 38, height: 38, overflow: "hidden", borderRadius: 13, backgroundColor: colors.accentSurface, color: colors.accentSoft, textAlign: "center", textAlignVertical: "center", fontSize: 20 },
  quickLabel: { color: colors.text, fontSize: 14, fontWeight: "700" },
  notice: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, padding: 18, backgroundColor: colors.surface, gap: 6 },
  noticeHeading: { flexDirection: "row", alignItems: "center", gap: 9 },
  noticeDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.warning },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: "700" },
});
