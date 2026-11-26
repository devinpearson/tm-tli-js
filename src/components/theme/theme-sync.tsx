"use client";

import { useEffect } from "react";

import { watchTheme } from "@/components/theme/theme";

/** Follows system theme changes and other tabs' choices on every page, toggle or not. */
export function ThemeSync() {
  useEffect(() => watchTheme(), []);
  return null;
}
