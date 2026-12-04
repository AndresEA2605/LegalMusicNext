import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "./theme-provider";

export function ModuleScreen({ title, description, icon }: { title: string; description: string; icon: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  return <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]} edges={["top", "left", "right"]}>
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={[styles.iconWrap, { backgroundColor: colors.accentSurface, borderColor: colors.border }]}><Text style={{ color: colors.accentSoft, fontSize: 27 }}>{icon}</Text></View>
      <Text style={[styles.kicker, { color: colors.muted }]}>LEGALMUSIC · MÓVIL</Text>
      <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
      <Text style={[styles.description, { color: colors.muted }]}>{description}</Text>
      <View style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.noticeTitle, { color: colors.text }]}>Sección aún no disponible</Text>
        <Text style={[styles.caption, { color: colors.muted }]}>
          La app móvil todavía no conecta esta sección con los datos del estudio. No mostraremos información de ejemplo.
        </Text>
      </View>
      <Pressable accessibilityRole="button" onPress={() => router.push("/(tabs)/index")} style={({ pressed }) => [styles.homeButton, { backgroundColor: colors.accent }, pressed && styles.pressed]}>
        <Text style={[styles.homeButtonText, { color: colors.accentText }]}>Volver al inicio</Text>
      </Pressable>
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center", alignItems: "stretch", paddingHorizontal: 22, paddingVertical: 36 },
  iconWrap: { width: 64, height: 64, borderWidth: 1, borderRadius: 21, alignItems: "center", justifyContent: "center", marginBottom: 20 },
  kicker: { fontSize: 11, fontWeight: "700", letterSpacing: 1.2 },
  title: { marginTop: 7, fontSize: 31, fontWeight: "800", letterSpacing: -1 },
  description: { marginTop: 8, fontSize: 15, lineHeight: 22 },
  notice: { marginTop: 28, padding: 18, borderWidth: 1, borderRadius: 18 },
  noticeTitle: { fontSize: 16, fontWeight: "700" },
  caption: { marginTop: 7, fontSize: 14, lineHeight: 21 },
  homeButton: { minHeight: 50, marginTop: 16, paddingHorizontal: 18, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  homeButtonText: { fontSize: 15, fontWeight: "700" },
  pressed: { opacity: 0.82 },
});
