import { Tabs } from "expo-router";
import { Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../components/theme-provider";

const items = [
  { name: "index", label: "Inicio", icon: "⌂" },
  { name: "contracts", label: "Contratos", icon: "▤" },
  { name: "works", label: "Obras", icon: "♫" },
  { name: "more", label: "Más", icon: "◉" },
] as const;

export default function TabsLayout() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return <Tabs screenOptions={{
    headerShown: false,
    tabBarActiveTintColor: colors.accentSoft,
    tabBarInactiveTintColor: colors.muted,
    tabBarHideOnKeyboard: true,
    tabBarStyle: { height: 58 + insets.bottom, paddingTop: 6, paddingBottom: Math.max(8, insets.bottom), borderTopColor: colors.border, backgroundColor: colors.glass },
    tabBarItemStyle: { minHeight: 48 },
    tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
  }}>
    {items.map((item) => <Tabs.Screen key={item.name} name={item.name} options={{
      title: item.label,
      tabBarIcon: ({ color }) => <Text style={{ color, fontSize: 20, lineHeight: 24 }}>{item.icon}</Text>,
    }} />)}
  </Tabs>;
}
