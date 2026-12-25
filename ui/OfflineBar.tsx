import { useEffect, type ReactNode } from 'react';
import { AppState, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { probeConnection } from '@/services/api';
import { OfflineStrip, useOnline } from './Feedback';
import { useTokens } from './useTokens';

/** How often the app checks whether the connection is back while it is offline. */
const PROBE_MS = 8_000;

/**
 * Wraps the whole app. While Keystone can't be reached, the same offline strip sits at the top of every page, in the status-bar area,
 * and pushes the page down rather than covering its header. Pages below it get a zero top inset so nothing is padded twice. It checks
 * the connection every few seconds and whenever the app returns to the foreground; once it is back the strip goes away and pages
 * showing the offline state reload themselves (see LoadError).
 */
export function OfflineBar({ children }: { children: ReactNode }) {
  const online = useOnline();
  const insets = useSafeAreaInsets();
  const t = useTokens();

  useEffect(() => {
    if (online) return;
    const timer = setInterval(() => { void probeConnection(); }, PROBE_MS);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void probeConnection(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [online]);

  if (online) return <>{children}</>;
  return (
    <View style={{ flex: 1 }}>
      {/* The strip is dark in light mode and light in dark mode, so the status-bar icons flip to stay readable on it. */}
      <StatusBar style={t.isDark ? 'dark' : 'light'} />
      <View style={{ paddingTop: insets.top, backgroundColor: t.ink }}>
        <OfflineStrip onRetry={() => { void probeConnection(); }} />
      </View>
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
        <View style={{ flex: 1 }}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}
