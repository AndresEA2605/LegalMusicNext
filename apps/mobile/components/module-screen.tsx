import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "./theme-provider";

export function ModuleScreen({ title, description, icon }: { title: string; description: string; icon: string }) {
  const { colors } = useTheme();
  return <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}><View style={[styles.iconWrap, { backgroundColor: colors.accentSurface }]}><Text style={{ color: colors.accentSoft, fontSize: 22 }}>{icon}</Text></View><Text style={[styles.title, { color: colors.text }]}>{title}</Text><Text style={[styles.description, { color: colors.muted }]}>{description}</Text><Text style={[styles.caption, { color: colors.muted }]}>Tu información aparecerá aquí.</Text></SafeAreaView>;
}

const styles = StyleSheet.create({ screen: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28 }, iconWrap: { width: 54, height: 54, borderRadius: 18, alignItems: "center", justifyContent: "center", marginBottom: 17 }, title: { fontSize: 20, fontWeight: "700" }, description: { marginTop: 7, textAlign: "center", fontSize: 12 }, caption: { marginTop: 25, fontSize: 11 } });
