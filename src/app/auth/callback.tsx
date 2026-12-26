import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { toast } from '../../components/misc';
import { AuthLoadingScreen } from '../../components/auth-loading';
import { buildAppCallbackUrlFromWebUrl, handleAuthUrl, isMobileBrowserUserAgent } from '../../lib/auth';
import { syncUserDataFromCloud } from '../../lib/sync';
import { useAuth } from '../../store/useAuth';
import { usePulse } from '../../store/useStore';

/**
 * Handles deep links that come back from Supabase emails (signup confirmation,
 * password recovery) and OAuth.
 *
 * Two entry points are covered:
 *  - cold start: the app is closed and the email link launches it
 *  - warm start: the app is in the background and the email link foregrounds it
 *    (expo-router routes here, and the `url` event carries the tokens)
 *
 * Both use the same handler so the user is verified and lands inside the app
 * instead of being sent to the website.
 */
export default function AuthCallbackScreen() {
  const router = useRouter();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const processedUrlRef = useRef<string | null>(null);
  const [mobileAppUrl] = useState<string | null>(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
    if (!isMobileBrowserUserAgent()) return null;
    return buildAppCallbackUrlFromWebUrl(window.location.href);
  });

  const openInApp = () => {
    if (!mobileAppUrl || typeof window === 'undefined') return;
    try {
      window.location.href = mobileAppUrl;
    } catch {
      // Browser blocked the custom scheme; web login fallback still runs.
    }
  };

  useEffect(() => {
    let mounted = true;
    let handoffTimer: ReturnType<typeof setTimeout> | null = null;

    async function processUrl(targetUrl: string | null) {
      if (!targetUrl || processedUrlRef.current === targetUrl) return;
      processedUrlRef.current = targetUrl;

      useAuth.setState({ isVerifyingUser: true });
      try {
        // Password recovery links must land on the reset-password screen.
        if (targetUrl.includes('type=recovery') || targetUrl.includes('reset-password')) {
          await handleAuthUrl(targetUrl).catch(() => null);
          useAuth.setState({ isVerifyingUser: false });
          router.replace('/auth/reset-password' as never);
          return;
        }

        const session = await handleAuthUrl(targetUrl);

        if (session?.user) {
          toast('Signed in successfully');
          await syncUserDataFromCloud(session.user.id).catch(() => {});
          useAuth.setState({ isVerifyingUser: false });
          const isUserOnboarded = usePulse.getState().onboarded;
          router.replace(isUserOnboarded ? '/(tabs)/home' : '/onboarding');
          return;
        }

        // The link opened but produced no session (already used, expired, or
        // opened on a device without the stored PKCE verifier). Explain and
        // send the user to sign-in rather than leaving them on a spinner.
        toast('Email confirmed. Please sign in.');
        useAuth.setState({ isVerifyingUser: false });
        router.replace('/auth/login' as never);
      } catch (err: unknown) {
        useAuth.setState({ isVerifyingUser: false });
        const msg = (err as { message?: string }).message ?? 'Authentication callback failed.';
        if (mounted) setErrorMsg(msg);
        toast(msg);
        setTimeout(() => {
          router.replace('/auth/login' as never);
        }, 2000);
      }
    }

    const webUrl =
      Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.href
        ? window.location.href
        : null;

    if (mobileAppUrl) {
      // Confirmation link landed on the website in a mobile browser: try to
      // hand the preserved tokens back to the installed app first.
      openInApp();
      handoffTimer = setTimeout(() => {
        if (!mounted) return;
        const hidden =
          typeof document !== 'undefined' && document.visibilityState === 'hidden';
        if (hidden) return;
        processUrl(webUrl);
      }, 1200);
    } else {
      (async () => {
        const nativeUrl =
          Platform.OS === 'web' ? null : await Linking.getInitialURL().catch(() => null);
        const initialTarget = webUrl || nativeUrl;

        if (initialTarget) {
          await processUrl(initialTarget);
          return;
        }

        // No URL parameters: the user reached this screen directly or is already
        // signed in. Send them to the right place.
        useAuth.setState({ isVerifyingUser: false });
        const isUserOnboarded = usePulse.getState().onboarded;
        router.replace(isUserOnboarded ? '/(tabs)/home' : '/onboarding');
      })();
    }

    // Warm start: the email link is tapped while the app is in the background.
    const subscription = Linking.addEventListener('url', ({ url }) => {
      if (mobileAppUrl && Platform.OS === 'web') return;
      processUrl(url);
    });

    return () => {
      mounted = false;
      if (handoffTimer) clearTimeout(handoffTimer);
      subscription.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router, mobileAppUrl]);

  return (
    <AuthLoadingScreen
      title={mobileAppUrl ? 'Open NextRep app' : 'Completing sign in...'}
      subtitle={
        errorMsg
          ? errorMsg
          : mobileAppUrl
          ? 'Tap below to finish signing in on the app, or continue on web automatically.'
          : 'Setting up your profile & workouts'
      }
      actionLabel={mobileAppUrl ? 'Open NextRep app' : undefined}
      onAction={mobileAppUrl ? openInApp : undefined}
    />
  );
}
