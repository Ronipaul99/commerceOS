import { workspaceColors, workspaceSpacing, workspaceTypography } from "@businessos/design-tokens";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function HomeScreen() {
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>
          BusinessOS
        </Text>
        <Text style={styles.description}>Business workspace</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: "center",
    padding: workspaceSpacing.screenInset,
    backgroundColor: workspaceColors.background,
  },
  card: {
    backgroundColor: workspaceColors.surface,
    borderColor: workspaceColors.border,
    borderWidth: 1,
    borderRadius: workspaceSpacing.panelRadius,
    padding: workspaceSpacing.panelInset,
  },
  title: {
    color: workspaceColors.text,
    fontSize: workspaceTypography.titleSize,
    lineHeight: workspaceTypography.titleLineHeight,
    fontWeight: "600",
  },
  description: {
    marginTop: workspaceSpacing.captionGap,
    color: workspaceColors.subtleText,
    fontSize: workspaceTypography.bodySize,
    lineHeight: workspaceTypography.bodyLineHeight,
  },
});
