import { Tabs } from "expo-router";
import { Text } from "react-native";
import { useTheme } from "../../components/theme-provider";

const items = [
  { name: "index", label: "Inicio", icon: "⌂" },
  { name: "contracts", label: "Contratos", icon: "▤" },
  { name: "works", label: "Obras", icon: "♫" },
  { name: "more", label: "Más", icon: "◉" },
] as const;

export default function TabsLayout() {
  const { colors } = useTheme();
  return <Tabs screenOptions={{
    headerShown: false,
    tabBarActiveTintColor: colors.accentSoft,
    tabBarInactiveTintColor: colors.muted,
    tabBarStyle: { height: 68, paddingTop: 8, paddingBottom: 9, borderTopColor: colors.border, backgroundColor: colors.glass },
    tabBarLabelStyle: { fontSize: 9, fontWeight: "600" },
  }}>
    {items.map((item) => <Tabs.Screen key={item.name} name={item.name} options={{
      title: item.label,
      tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 17, lineHeight: 21 }}>{item.icon}</Text>,
    }} />)}
  </Tabs>;
}
