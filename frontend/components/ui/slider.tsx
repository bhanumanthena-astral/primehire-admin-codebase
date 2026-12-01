import { Slider as SliderPrimitive } from '@base-ui/react/slider';
import { useRef } from 'react';
import { motion, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { cn } from '@/lib/utils';

type SliderProps = SliderPrimitive.Root.Props<number[]> & Pick<SliderPrimitive.Thumb.Props, 'getAriaLabel' | 'getAriaValueText'>;

export function Slider({className, value, defaultValue = [0], getAriaLabel, getAriaValueText, ...props}: SliderProps) {
  const values = value ?? defaultValue;
  // React Bits Elastic Slider interaction, adapted for multiple Base UI thumbs.
  const pointer = useRef<number | null>(null);
  const reducedMotion = useReducedMotion();
  const stretch = useSpring(0, {stiffness: 360, damping: 22});
  const scaleX = useTransform(stretch, amount => 1 + Math.abs(amount));
  const originX = useTransform(stretch, amount => amount < 0 ? 1 : 0);
  function release() {
    pointer.current = null;
    stretch.set(0);
  }
  return <SliderPrimitive.Root data-slot="slider" value={value} defaultValue={defaultValue}
    className={cn('relative flex w-full touch-none select-none items-center data-[disabled]:opacity-50', className)} {...props}>
    <SliderPrimitive.Control className="group relative flex w-full items-center py-3"
      onPointerDownCapture={event => {
        if (!props.disabled && event.isPrimary && event.button === 0) pointer.current = event.pointerId;
      }}
      onPointerMove={event => {
        if (pointer.current !== event.pointerId || reducedMotion || props.disabled) return;
        const {left, right, width} = event.currentTarget.getBoundingClientRect();
        const overflow = event.clientX - Math.min(right, Math.max(left, event.clientX));
        stretch.set(24 * Math.tanh(overflow / 48) / Math.max(width, 1));
      }}
      onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}>
      <SliderPrimitive.Track render={<motion.div style={{scaleX: reducedMotion ? 1 : scaleX, originX}} />} data-slot="slider-track" className="relative h-1.5 w-full overflow-hidden rounded-full bg-muted transition-[height] duration-200 group-hover:h-3 group-focus-within:h-3 motion-reduce:transition-none">
        <SliderPrimitive.Indicator data-slot="slider-range" className="absolute h-full rounded-full bg-primary"/>
      </SliderPrimitive.Track>
      {values.map((_, index) => <SliderPrimitive.Thumb key={index} index={index} getAriaLabel={getAriaLabel} getAriaValueText={getAriaValueText} data-slot="slider-thumb"
        className="block size-5 shrink-0 rounded-full border-2 border-primary bg-card shadow-sm outline-none transition-shadow hover:ring-4 hover:ring-primary/15 focus-visible:ring-4 focus-visible:ring-ring/40"/>)}
    </SliderPrimitive.Control>
  </SliderPrimitive.Root>;
}
