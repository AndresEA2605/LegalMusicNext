import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ThemeProvider, useTheme } from "../components/theme-provider";

function NavigationRoot() {
  const { colors, resolved } = useTheme();
  return <><StatusBar style={resolved === "dark" ? "light" : "dark"} /><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} /></>;
}

export default function RootLayout() { return <ThemeProvider><SafeAreaProvider><NavigationRoot /></SafeAreaProvider></ThemeProvider>; }
