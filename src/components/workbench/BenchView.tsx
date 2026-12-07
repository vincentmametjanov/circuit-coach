import { useEffect, useRef, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BB_SCALE, BREADBOARD, fitCanvas, type Point } from '../../lab/geometry';
import { colors, fonts } from '../../theme';
import { Workbench, type WorkbenchProps } from './Workbench';

/** The zoom levels the + and - buttons step through. */
const STEPS = [1, 1.25, 1.5, 2, 2.5];
/** How close a drag gets to an edge before the view pans to follow it. */
const EDGE = 70;
/** Pixels panned per tick, and how often, while a drag is held at an edge. */
const SPEED = 14;
const TICK = 24;
/** Shared zero so a bench that has not panned never looks like a change. */
const NO_PAN: Point = { x: 0, y: 0 };

type Props = Omit<WorkbenchProps, 'layout' | 'scale'> & {
  /** Width the bench may use. */
  width: number;
  /** Height it may use, or null when the page scrolls instead of the bench. */
  height: number | null;
  binRows: 1 | 2 | 3;
};

/**
 * The bench plus its zoom control. Zooming multiplies the canvas scale, which
 * the bench already uses to convert drags back into board coordinates, so
 * parts stay draggable at every level. Above 100% the bench no longer fits its
 * space, so it gains scrollbars to pan around the board.
 */
export function BenchView({ width, height, binRows, onDraggingChange, ...bench }: Props) {
  const [step, setStep] = useState(0);
  // Panning is disabled mid-drag so moving a part never scrolls the view.
  const [dragging, setDragging] = useState(false);
  const across = useRef<ScrollView>(null);
  const down = useRef<ScrollView>(null);
  // Where each scroller currently sits, so panning can be worked out without re-rendering.
  const offset = useRef({ x: 0, y: 0 });
  const { layout, scale } = fitCanvas(width, height, binRows);
  const zoom = STEPS[step];
  const k = scale * zoom;

  // How far this drag has pushed the view, handed to the bench so the dragged
  // part travels along with it instead of being left behind.
  const [panned, setPanned] = useState(NO_PAN);
  const held = useRef<Point | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const furthest = {
    x: Math.max(0, layout.width * k - width),
    y: height === null ? 0 : Math.max(0, layout.height * k - height),
  };

  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);

  /**
   * One step of edge panning. This runs on a timer rather than only on pointer
   * moves, so holding a part against an edge keeps the view travelling. That
   * matters most on the right, where the bench edge is the window edge and
   * there is nowhere further to push.
   */
  const pan = () => {
    const at = held.current;
    if (!at) return stop();
    const seen = { x: at.x * k - offset.current.x, y: at.y * k - offset.current.y };
    const by = { x: 0, y: 0 };
    if (seen.x > width - EDGE) by.x = SPEED;
    else if (seen.x < EDGE) by.x = -SPEED;
    if (height !== null) {
      if (seen.y > height - EDGE) by.y = SPEED;
      else if (seen.y < EDGE) by.y = -SPEED;
    }
    const to = {
      x: Math.min(furthest.x, Math.max(0, offset.current.x + by.x)),
      y: Math.min(furthest.y, Math.max(0, offset.current.y + by.y)),
    };
    const moved = { x: to.x - offset.current.x, y: to.y - offset.current.y };
    if (!moved.x && !moved.y) return;
    offset.current = to;
    if (moved.x) across.current?.scrollTo({ x: to.x, animated: false });
    if (moved.y) down.current?.scrollTo({ y: to.y, animated: false });
    setPanned((was) => ({ x: was.x + moved.x / k, y: was.y + moved.y / k }));
  };

  /** The bench reports where the drag is, and null once it ends. */
  const follow = (at: Point | null) => {
    held.current = at;
    if (at === null) {
      stop();
      setPanned(NO_PAN);
      return;
    }
    if (zoom > 1 && !timer.current) timer.current = setInterval(pan, TICK);
  };

  const trackX = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current.x = event.nativeEvent.contentOffset.x;
  };
  const trackY = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current.y = event.nativeEvent.contentOffset.y;
  };

  // Zooming in should land on the breadboard, which is what there is to look
  // at closely. Without this the view stays pinned to the top left corner.
  useEffect(() => {
    const middle = {
      x: (layout.breadboard.x + (BREADBOARD.width * BB_SCALE) / 2) * k,
      y: (layout.breadboard.y + (BREADBOARD.height * BB_SCALE) / 2) * k,
    };
    const to = { x: Math.max(0, middle.x - width / 2), y: Math.max(0, middle.y - (height ?? 0) / 2) };
    offset.current = to;
    across.current?.scrollTo({ x: to.x, animated: true });
    down.current?.scrollTo({ y: to.y, animated: true });
  }, [k, layout.breadboard.x, layout.breadboard.y, width, height]);

  const canvas = (
    <Workbench
      layout={layout}
      scale={scale * zoom}
      onDraggingChange={(value) => {
        setDragging(value);
        onDraggingChange?.(value);
      }}
      onDragPoint={follow}
      panned={panned}
      {...bench}
    />
  );

  return (
    <View style={{ width }}>
      <View style={styles.bar}>
        <Step label="Zoom out" glyph="−" disabled={step === 0} onPress={() => setStep((s) => s - 1)} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Zoom ${Math.round(zoom * 100)} percent. Tap to fit the board to the screen.`}
          onPress={() => setStep(0)}
          style={({ hovered }) => [styles.readout, hovered && styles.active]}
        >
          <Text style={styles.readoutText}>{Math.round(zoom * 100)}%</Text>
        </Pressable>
        <Step
          label="Zoom in"
          glyph="+"
          disabled={step === STEPS.length - 1}
          onPress={() => setStep((s) => s + 1)}
        />
      </View>
      {zoom === 1 ? (
        canvas
      ) : height === null ? (
        // Phone layout: the page itself scrolls down, so only panning sideways is needed.
        <ScrollView ref={across} horizontal scrollEnabled={!dragging} scrollEventThrottle={16} onScroll={trackX}>
          {canvas}
        </ScrollView>
      ) : (
        <ScrollView ref={down} style={{ height }} scrollEnabled={!dragging} scrollEventThrottle={16} onScroll={trackY}>
          <ScrollView ref={across} horizontal scrollEnabled={!dragging} scrollEventThrottle={16} onScroll={trackX}>
            {canvas}
          </ScrollView>
        </ScrollView>
      )}
    </View>
  );
}

function Step({ label, glyph, disabled, onPress }: { label: string; glyph: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ hovered }) => [styles.step, hovered && !disabled && styles.active, disabled && styles.off]}
    >
      <Text style={[styles.glyph, disabled && styles.glyphOff]}>{glyph}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignSelf: 'flex-end',
    alignItems: 'center',
    gap: 2,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: colors.panelBorder,
    borderRadius: 7,
    padding: 2,
  },
  step: {
    width: 30,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 5,
  },
  active: {
    backgroundColor: colors.panelBorder,
  },
  off: {
    opacity: 0.35,
  },
  glyph: {
    color: colors.teal,
    fontFamily: fonts.ui,
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 20,
  },
  glyphOff: {
    color: colors.text,
  },
  readout: {
    minWidth: 48,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 5,
  },
  readoutText: {
    color: colors.text,
    fontFamily: fonts.ui,
    fontSize: 12,
    fontWeight: '600',
  },
});
