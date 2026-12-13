export { default as Icon, type IconName } from './components/Icon.vue';
export { default as UiButton, type UiButtonVariant, type UiButtonSize } from './components/UiButton.vue';
export { default as UiCard } from './components/UiCard.vue';
export { default as UiBadge, type UiBadgeTone } from './components/UiBadge.vue';
export { default as UiSwitch } from './components/UiSwitch.vue';
export { default as RangeField } from './components/RangeField.vue';
export { default as SegmentedControl } from './components/SegmentedControl.vue';
export { default as SectionHeading } from './components/SectionHeading.vue';
export { default as AvatarStage } from './components/AvatarStage.vue';
export { default as ActionBar, DEFAULT_ACTION_ITEMS, type ActionBarItem, type DefaultAvatarAction } from './components/ActionBar.vue';
export { default as ThemeToggle } from './components/ThemeToggle.vue';
export { default as LangSwitch } from './components/LangSwitch.vue';
export { default as CopyButton } from './components/CopyButton.vue';
export { default as CodePill } from './components/CodePill.vue';
export { default as CodeBlock } from './components/CodeBlock.vue';

export {
  useTheme,
  setTheme,
  toggleTheme,
  DEFAULT_THEME_STORAGE_KEY,
  type Theme,
  type UseThemeOptions,
  type ThemeController,
} from './composables/theme';
export { useCopy, useCodeCopy } from './composables/copy';
export { copy } from './lib/clipboard';
export { highlightMarkup } from './lib/highlight';
