import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated, Easing, KeyboardAvoidingView, Modal, PanResponder, Pressable, StyleSheet, Text, View, useWindowDimensions,
  type LayoutChangeEvent, type StyleProp, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { keyboardBehavior } from './keyboard';
import { reduceMotion } from './motion';
import {
  SHEET_CLOSE_MS, SHEET_OPEN_MS, SHEET_RETURN_SPRING, SWIPE_OVERPULL_PX, SWIPE_RETURN_MS, claimsSwipe, createDismissGate, dragOffset,
  dragScrim, offscreenDistance, releaseDecision, swipeCloseMs,
} from './sheetMotion';
import { type } from './tokens';
import { useTokens } from './useTokens';

/**
 * Closes the sheet: it slides away and the dimming fades, and only then `after` runs (e.g. hands over the picked value) and the owner's
 * `onClosed`. Only the first call counts, so a second tap while the sheet is leaving delivers nothing; returns whether this call did.
 */
export type SheetDismiss = (after?: () => void) => boolean;

type BottomSheetProps = {
  /** Called once the sheet has slid away (right after any value handed over through `dismiss`): take the sheet off screen here. */
  onClosed: () => void;
  /** What the dimmed backdrop says to a screen reader, e.g. "Close the calendar". */
  closeLabel: string;
  /** Shown small and centred under the grabber, in the sheet's top that can be swiped down. */
  title?: string;
  /**
   * The sheet's own heading row, if it has one (e.g. a name with a Done button): shown under the title, inside the top of the sheet that
   * can be swiped down to close it, so the whole top can be taken hold of. Taps on buttons in it still work. Nothing that scrolls.
   */
  header?: ReactNode;
  /** Runs once the sheet has finished sliding in: the moment to focus a search box (Android ignores focus asked for while it moves). */
  onOpened?: () => void;
  /**
   * For a sheet with a text field: keeps the sheet above the on-screen keyboard, which a Modal (its own window on Android) does not do by
   * itself. The keyboard padding moves the sheet's dock; the slide moves the sheet inside it, so the two never fight.
   */
  avoidKeyboard?: boolean;
  /** Extra style for the sheet itself, e.g. a share of the window's height. */
  style?: StyleProp<ViewStyle>;
  /** The content. A function of `dismiss` when a choice made inside closes the sheet. */
  children: ReactNode | ((dismiss: SheetDismiss) => ReactNode);
};

/**
 * A sheet that comes up from the bottom of the screen over the page, which dims in place behind it. Mount it to open it; it slides in by
 * itself. Every way out (tapping the dimmed page, the back button, the screen reader's escape gesture, swiping the sheet down by its top,
 * or a choice made inside through `dismiss`) slides it away first and only then calls `onClosed`, where the owner unmounts it.
 *
 * The top of the sheet (the grabber, the title and any `header`) can be swiped down, as in Maps or the iOS sheets: the sheet follows the
 * finger and the page behind lightens with it; let go far enough down, or with a flick, and the sheet carries on away (handing nothing
 * over, like tapping the page), otherwise it springs back. Only the top takes the swipe, so the content keeps its taps and scrolling.
 *
 * Only the backdrop's opacity and the sheet's position are animated, both on the native driver, so the motion stays smooth while the
 * JavaScript thread is busy; a swipe sets them straight from the finger. With Reduce motion on, it simply appears and disappears, and a
 * swipe still follows the finger but closes or snaps back at once.
 */
export function BottomSheet({ onClosed, closeLabel, title, header, onOpened, avoidKeyboard, style, children }: BottomSheetProps) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  // Read once per showing, so a sheet never opens with motion and closes without it (or the other way round).
  const [still] = useState(() => reduceMotion());
  // Both start where nothing shows: the backdrop clear, and the sheet a whole window below the screen until its height is known.
  const fade = useRef(new Animated.Value(still ? 1 : 0)).current;
  const translateY = useRef(new Animated.Value(still ? 0 : offscreenDistance(null, windowHeight))).current;
  const [gate] = useState(createDismissGate);
  const [closing, setClosing] = useState(false);
  const sheetHeight = useRef<number | null>(null);
  const opened = useRef(false);
  // In place and free to be swiped: from the end of the slide in until a swipe takes hold, and again once a swipe let go has sprung back.
  const resting = useRef(false);
  const alive = useRef(true);
  const latest = useRef({ onClosed, onOpened, windowHeight });
  useEffect(() => { latest.current = { onClosed, onOpened, windowHeight }; });
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; fade.stopAnimation(); translateY.stopAnimation(); };
  }, [fade, translateY]);

  // Opens on the first layout, when the sheet's height is known, so the slide covers exactly the distance it can be seen moving.
  const onSheetLayout = (event: LayoutChangeEvent) => {
    const measured = event.nativeEvent.layout.height;
    if (measured > 0) sheetHeight.current = measured;
    if (opened.current || gate.closing) return;
    opened.current = true;
    if (still) { resting.current = true; latest.current.onOpened?.(); return; }
    translateY.setValue(offscreenDistance(sheetHeight.current, windowHeight));
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: SHEET_OPEN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(translateY, { toValue: 0, duration: SHEET_OPEN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (!finished || !alive.current || gate.closing) return;
      resting.current = true;
      latest.current.onOpened?.();
    });
  };

  /**
   * Every way out ends here, and only the first call counts. The sheet slides away from wherever it is and the dimming fades from however
   * dim it is; then `after` runs and the owner's `onClosed`. `swipe` is how a swipe let go of the sheet: it carries on from the finger at
   * about the finger's speed, slowing off screen, with the dimming clearing in step. Any other close eases in (a quick tap on the backdrop
   * reverses the opening smoothly).
   */
  const leave = (after?: () => void, swipe?: { dy: number; vy: number }) => {
    if (!gate.request(after)) return false;
    setClosing(true);
    resting.current = false;
    // Nothing is delivered to a screen that has gone (the owner unmounted the sheet mid-slide).
    const done = () => { if (alive.current) gate.finish(latest.current.onClosed); };
    if (still) { done(); return true; }
    const away = offscreenDistance(sheetHeight.current, latest.current.windowHeight);
    const duration = swipe ? swipeCloseMs({ ...swipe, height: away }) : SHEET_CLOSE_MS;
    Animated.parallel([
      Animated.timing(fade, { toValue: 0, duration, easing: swipe ? Easing.out(Easing.quad) : Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(translateY, { toValue: away, duration, easing: swipe ? Easing.out(Easing.quad) : Easing.in(Easing.cubic), useNativeDriver: true }),
    ]).start(done);
    return true;
  };
  const dismiss: SheetDismiss = after => leave(after);
  /** Tapping the dimmed page, the back button, the screen reader's escape gesture: close without handing anything over. */
  const close = () => { dismiss(); };

  /**
   * A swipe let go of the sheet (or the system took the touch away, which counts as letting go where it was). Far enough down, or flung,
   * the sheet closes through the same gate as every other way out, handing nothing over; otherwise it springs back and the page dims again.
   */
  const letGo = (dy: number, vy: number) => {
    // Already leaving another way (the back button mid-swipe): that close has the sheet now.
    if (gate.closing) return;
    if (releaseDecision({ dy, vy, height: sheetHeight.current }) === 'close') { leave(undefined, { dy, vy }); return; }
    if (still) { translateY.setValue(0); fade.setValue(1); resting.current = true; return; }
    Animated.parallel([
      Animated.spring(translateY, { ...SHEET_RETURN_SPRING, toValue: 0, useNativeDriver: true }),
      Animated.timing(fade, { toValue: 1, duration: SWIPE_RETURN_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start(({ finished }) => { if (finished) resting.current = true; });
  };

  // Made once, so a swipe in progress survives the sheet re-rendering. Everything it reaches is stable: refs, the gate, the animated values,
  // and `leave` and `letGo`, which read the rest through refs.
  const [swipe] = useState(() => PanResponder.create({
    // Only a clear swipe down, and only while the sheet sits in place (not mid-slide, not leaving): a tap on the top, or on a button in
    // the header, still goes to it.
    onMoveShouldSetPanResponder: (_event, { dx, dy }) => resting.current && !gate.closing && claimsSwipe(dx, dy),
    onPanResponderGrant: () => { resting.current = false; },
    // The finger moves the sheet and lightens the page in step, set straight onto the native-driven values.
    onPanResponderMove: (_event, { dy }) => {
      if (gate.closing) return;
      translateY.setValue(dragOffset(dy));
      fade.setValue(dragScrim(dy, sheetHeight.current));
    },
    // Once held, the swipe keeps the finger (nothing under it, a day or an area, takes it over halfway).
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_event, { dy, vy }) => letGo(dy, vy),
    onPanResponderTerminate: () => letGo(0, 0),
  }));

  const sheet = (
    <Animated.View
      accessibilityViewIsModal
      onAccessibilityEscape={close}
      onLayout={onSheetLayout}
      style={[styles.sheet, { backgroundColor: t.surface, paddingBottom: Math.max(16, insets.bottom + 8) }, style, { transform: [{ translateY }] }]}
    >
      {/*
        The top of the sheet, edge to edge, is what a swipe down takes hold of; the content below keeps its own taps and scrolling. A real
        view (collapsable={false}): flattened away, a touch on its empty part would land on the sheet behind it and never reach the swipe.
      */}
      <View collapsable={false} style={styles.handle} {...swipe.panHandlers}>
        <View style={[styles.grabber, { backgroundColor: t.separator }]} />
        {title ? <Text style={[type.sub, styles.title, { color: t.secondary }]}>{title}</Text> : null}
        {header}
      </View>
      {typeof children === 'function' ? children(dismiss) : children}
      {/* Below the sheet's bottom edge, in its colour: pulled up the little it gives, the sheet never shows a gap under it. */}
      <View pointerEvents="none" style={[styles.skirt, { backgroundColor: t.surface }]} />
    </Animated.View>
  );

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      {/*
        While it slides away nothing in it takes a tap, so a value can never be picked twice. collapsable={false}: under Fabric a plain
        layout view is flattened away, but pointerEvents 'none' needs a real one, so switching it on as the sheet starts leaving rebuilt
        the native views under it mid-slide (the native-driven slide and fade lost hold of them). It stays one real view from the start.
      */}
      <View collapsable={false} style={styles.fill} pointerEvents={closing ? 'none' : 'auto'}>
        {/* The page behind dims in place: the backdrop never moves, only its opacity changes. */}
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.scrim, opacity: fade }]}>
          <Pressable style={styles.fill} onPress={close} accessibilityRole="button" accessibilityLabel={closeLabel} />
        </Animated.View>
        {avoidKeyboard ? (
          <KeyboardAvoidingView behavior={keyboardBehavior('modal')} style={styles.dock} pointerEvents="box-none">{sheet}</KeyboardAvoidingView>
        ) : (
          <View style={styles.dock} pointerEvents="box-none">{sheet}</View>
        )}
      </View>
    </Modal>
  );
}

/** The sheet's side padding; its top (the swipe handle) reaches past it to both edges. */
const SIDE = 16;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // Holds the sheet at the bottom; taps beside the sheet fall through to the backdrop.
  dock: { flex: 1, justifyContent: 'flex-end' },
  // The same sheet as the customer app's: rounded top corners and a grabber.
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: SIDE },
  // The grabber, the title and any header, from the sheet's very top and across its whole width: the part a swipe down takes hold of.
  handle: { marginHorizontal: -SIDE, paddingHorizontal: SIDE, paddingTop: 8 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: 10 },
  skirt: { position: 'absolute', left: 0, right: 0, bottom: -SWIPE_OVERPULL_PX, height: SWIPE_OVERPULL_PX },
  title: { textAlign: 'center', fontWeight: '600', marginBottom: 4 },
});
