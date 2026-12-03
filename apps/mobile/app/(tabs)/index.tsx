import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "../../components/theme-provider";

export default function HomeScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = makeStyles(colors);

  return <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <View>
          <Text style={styles.eyebrow}>MI ESTUDIO</Text>
          <Text style={styles.title}>Tu estudio<Text style={styles.accent}>.</Text></Text>
          <Text style={styles.muted}>Vista móvil</Text>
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
          style={styles.quickAction}
        >
          <Text style={styles.quickIcon}>{action.icon}</Text>
          <Text style={styles.quickLabel}>{action.label}</Text>
        </Pressable>)}
      </View>

      <View style={styles.notice}>
        <Text style={styles.sectionTitle}>Datos del estudio</Text>
        <Text style={styles.muted}>
          El acceso, la selección de estudio y la sincronización con Supabase aún no están disponibles en la app móvil.
          No mostramos cifras de ejemplo para evitar confundirlas con tus datos reales.
        </Text>
      </View>
    </ScrollView>
  </SafeAreaView>;
}

const makeStyles = (colors: ReturnType<typeof useTheme>["colors"]) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 30, gap: 18 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  eyebrow: { color: colors.muted, fontSize: 9, fontWeight: "700", letterSpacing: 1.5 },
  title: { color: colors.text, fontSize: 29, fontWeight: "800", letterSpacing: -1.5, marginTop: 5 },
  accent: { color: colors.accentSoft },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 5 },
  avatar: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.borderStrong, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceRaised },
  avatarText: { color: colors.accentSoft, fontSize: 11, fontWeight: "700" },
  quickActions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  quickAction: { minWidth: 60, alignItems: "center", gap: 6 },
  quickIcon: { width: 42, height: 42, overflow: "hidden", borderRadius: 21, backgroundColor: colors.accentSurface, color: colors.accentSoft, textAlign: "center", textAlignVertical: "center", fontSize: 18 },
  quickLabel: { color: colors.muted, fontSize: 10 },
  notice: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 16, backgroundColor: colors.surface },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: "700" },
});
